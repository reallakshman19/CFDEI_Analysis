import {dot3,plus,minus,times,type Vec3 as V,type NonlinearPipeStressSpec as Deck} from "@g3d/core-contracts";

type Support=Deck["supports"][number];
export type Contact={index:number;node:number;axis:V;guide:boolean;gap:number;k:number;mu:number;kt:number};
const zero=():V=>[0,0,0];
export const vector=(a:number[],i:number)=>a.slice(3*i,3*i+3) as V;

export function contact(s:Support,index:number,mu:number,kt:number):Contact{
 if(s.kind!=="guide_gap"&&s.kind!=="rest_y"&&s.kind!=="limit_stop")throw Error("Review support type.");
 const axis:V=s.kind==="rest_y"?[0,-1,0]:s.direction;
 const gap=s.kind==="limit_stop"?s.posGapM:s.gapM;
 if(!(s.stiffnessNm!>0&&Math.abs(Math.hypot(...axis)-1)<1e-9&&gap>=0&&mu>=0&&kt>0))
   throw Error("Check stiffness, orientation, friction and gap.");
 return {index,node:s.nodeIndex,axis,gap,k:s.stiffnessNm!,guide:s.kind==="guide_gap",mu:s.kind==="guide_gap"?0:mu,kt};
}

// Outward travel closes the clearance. Slip is carried in global metres
// on the tangent plane. Trial evaluations never mutate committed state.
export function evaluate(c:Contact,u:V,prior?:V){
 const {axis:n,k,kt,gap,mu,guide}=c;
 const travel=dot3(n,u),extension=Math.max(0,travel-gap)-(guide?Math.max(0,-travel-gap):0);
 const normalN=k*Math.abs(extension),limit=mu*normalN;
 const t=minus(u,times(n,travel)),reference=prior??zero();
 const rel=minus(t,reference),distance=Math.hypot(...rel);
 const direction=distance?times(rel,1/distance):zero();
 const slide=limit>0&&kt*distance>limit;
 const friction=times(direction,-Math.min(limit,kt*distance));
 const slip=limit===0?t:slide?plus(t,times(friction,1/kt)):reference;
 const forceN=plus(times(n,-k*extension),friction);
 const status=!extension?"OPEN":guide?(extension>0?"GUIDE +":"GUIDE −"):!mu?"REST":slide?"SLIDING":"STICK";
 function derivative(du:V){
   if(!extension)return zero();
   const dz=dot3(n,du),dt=minus(du,times(n,dz)),dn=times(n,-k*dz);
   if(!mu)return dn;
   if(!slide)return minus(dn,times(dt,kt));
   return minus(minus(dn,times(direction,mu*k*dz)),times(minus(dt,times(direction,dot3(direction,dt))),limit/distance));
 }
 return {status,travel,extension,normalN,friction,limit,forceN,reference,slip,derivative};
}

function solve(a:number[][],rhs:number[]){
 const m=a.map((row,i)=>[...row,rhs[i]]);
 for(let i=0;i<m.length;i++){
   let p=i;
   for(let j=i+1;j<m.length;j++)if(Math.abs(m[j][i])>Math.abs(m[p][i]))p=j;
   [m[i],m[p]]=[m[p],m[i]];
   const d=m[i][i];if(!Number.isFinite(d)||Math.abs(d)<1e-14)throw Error("Singular contact tangent.");
   for(let j=i;j<=m.length;j++)m[i][j]/=d;
   for(let j=0;j<m.length;j++)if(i!==j){
     const f=m[j][i];for(let l=i;l<=m.length;l++)m[j][l]-=f*m[i][l];
   }
 }
 return m.map(row=>row[m.length]);
}

// Solve u = u_free + C R(u). Columns of C come from the actual anchored
// assembly, so oblique restraints and multiple ports remain coupled.
export function equilibrate(laws:Contact[],ports:number[],columns:number[][],free:number[],prior:V[],seed?:number[]){
 const indices=laws.map(c=>ports.indexOf(c.node));
 const trial=(u:number[])=>{
   const contacts=laws.map((c,i)=>evaluate(c,vector(u,indices[i]),prior[i]));
   const residual=u.map((x,j)=>x-free[j]);
   const jac=u.map((_,i)=>u.map((_,j):number=>+(i===j)));
   contacts.forEach((c,i)=>{
     const start=3*indices[i];
     for(let k=0;k<3;k++){
       const du=zero();du[k]=1;
       const df=c.derivative(du);
       for(let j=0;j<u.length;j++){
         residual[j]-=columns[start+k][j]*c.forceN[k];
         for(let b=0;b<3;b++)jac[j][start+k]-=columns[start+b][j]*df[b];
       }
     }
   });
   return {contacts,jac,residual,error:Math.hypot(...residual),u};
 };
 let state=trial(seed??free);
 for(let it=0;it<60;it++){
   if(state.error<1e-12)return {motion:state.u,errorM:state.error,iterations:it,
    contacts:state.contacts.map(({derivative,...record})=>record)};
   const d=solve(state.jac,state.residual);
   let next=trial(state.u.map((x,j)=>x-d[j]));
   for(let scale=.5;next.error>=state.error&&scale>1e-8;scale*=.5)
     next=trial(state.u.map((x,j)=>x-scale*d[j]));
   state=next;
 }
 throw Error("Contact equilibrium unresolved. Reduce force increments. Slip was not committed.");
}

// Locate first touch on a linear increment in free motion. While the rest
// is open its tangent plane cannot accumulate elastic slip. Other guides
// remain active during the search. Intermediate trials are never committed.
export function advanceContacts(laws:Contact[],ports:number[],columns:number[][],free:number[],
 prior?:{motion:number[];slip:V[];free:number[]}){
 const start=prior?.free??free.map(()=>0);
 const references=laws.map((_,i)=>prior?.slip[i]??zero());
 if(laws.filter(c=>!c.guide&&c.mu).length>1)return coupledEvents(laws,ports,columns,start,free,references,prior?.motion);
 const events:{index:number;fraction:number;reference:V}[]=[];
 for(const [i,c] of laws.entries()){
   if(c.guide||!c.mu)continue;
   const j=ports.indexOf(c.node);
   const distance=(u:number[])=>dot3(c.axis,vector(u,j))-c.gap;
   if(prior&&distance(prior.motion)>0)continue;
   const remaining=laws.filter((_,k)=>k!==i),refs=references.filter((_,k)=>k!==i);
   const at=(f:number)=>equilibrate(remaining,ports,columns,free.map((v,j)=>start[j]+f*(v-start[j])),refs).motion;
   if(distance(at(1))<=0)continue;
   let lo=0,hi=1;
   for(let k=0;k<40;k++){
     const m=(lo+hi)/2;
     if(distance(at(m))>0)hi=m;else lo=m;
   }
   const u=vector(at(hi),j);
   references[i]=minus(u,times(c.axis,dot3(c.axis,u)));
   events.push({index:c.index,fraction:hi,reference:references[i]});
 }
 return {...equilibrate(laws,ports,columns,free,references,prior?.motion),events};
}

// When several rests can touch within one increment, an open rest must
// exert no fictitious friction during another rest's first-touch search.
// Follow the current active set up to the earliest boundary. Re-evaluate
// all remaining candidates after committing that boundary's slip.
function coupledEvents(laws:Contact[],ports:number[],columns:number[][],start:number[],free:number[],
 initial:V[],motion?:number[]){
 const rests=laws.flatMap((c,i)=>!c.guide&&c.mu?[i]:[]);
 const distance=(i:number,u:number[])=>{
   const c=laws[i];
   return dot3(c.axis,vector(u,ports.indexOf(c.node)))-c.gap;
 };
 const active=new Set(rests.filter(i=>motion&&distance(i,motion)>0));
 const events:{index:number;fraction:number;reference:V;kind:"touch"|"release"}[]=[];
 let refs=initial,from=0;
 for(let count=0;count<=4*rests.length;count++){
   const keep=laws.flatMap((c,i)=>c.guide||!c.mu||active.has(i)?[i]:[]);
   const at=(f:number)=>equilibrate(keep.map(i=>laws[i]),ports,columns,
     free.map((v,j)=>start[j]+f*(v-start[j])),keep.map(i=>refs[i]));
   const end=at(1);
   const candidates=[];
   for(const i of rests){
     const sign=active.has(i)?-1:1;
     if(sign*distance(i,end.motion)<=1e-13)continue;
     let lo=from,hi=1;
     for(let k=0;k<40;k++){
       const mid=(lo+hi)/2;
       if(sign*distance(i,at(mid).motion)>0)hi=mid;else lo=mid;
     }
     candidates.push({i,f:hi});
   }
   if(!candidates.length)return {...equilibrate(laws,ports,columns,free,refs,end.motion),events};
   from=Math.min(...candidates.map(c=>c.f));
   const state=at(from);
   refs=refs.slice();
   keep.forEach((i,k)=>{refs[i]=state.contacts[k].slip;});
   for(const {i,f} of candidates){
     if(f-from>1e-10)continue;
     const c=laws[i],u=vector(state.motion,ports.indexOf(c.node));
     refs[i]=minus(u,times(c.axis,dot3(c.axis,u)));
     const kind=active.delete(i)?"release":"touch";
     if(kind==="touch")active.add(i);
     events.push({index:c.index,fraction:from,reference:refs[i],kind});
   }
 }
 throw Error("Unresolved repeated contact changes. Subdivide this load increment.");
}
