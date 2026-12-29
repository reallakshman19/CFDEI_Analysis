import {prepareExactLinearSystem,type ExactConstraintRow,type ExactLinearResult} from "./pipeStressExactConstraint";
import {solveCoupledIdealDisk,type CoupledDiskRow} from "./pipeStressCoupledDisk";
export interface IdealFrictionState {mu:number;tangents:[ExactConstraintRow["terms"],ExactConstraintRow["terms"]];referenceM:[number,number];initialForceN:[number,number];}
export interface IdealNormalContact {id:string;terms:ExactConstraintRow["terms"];gapM:number;bilateral:boolean;stiffnessNm?:number;friction?:IdealFrictionState;}
interface NormalRecord{id:string;active:boolean;normalForceN:number;clearanceM:number;reaction:Array<[number,number]>;stiffnessNm?:number;frictionN:[number,number];relativeTangentM:[number,number];referenceM:[number,number];mode:"OPEN"|"NORMAL"|"STICK"|"SLIP";}
export interface NormalContactTrial{linear:ExactLinearResult;contacts:NormalRecord[];physicalReaction:number[];freeResidual:number;iterations:number;converged:boolean;}
/** First exact normal-only branch; ideal contacts are affine equalities active only when bearing. */
export function solveExactNormalContacts(n:number,k:Float64Array,f:Float64Array,base:ExactConstraintRow[],contacts:IdealNormalContact[],seed?:readonly boolean[]):NormalContactTrial{
 if(k.length!==n*n||f.length!==n)throw Error("Exact normal HOLD: invalid stiffness/force size");
 const ids=new Set(base.map(c=>c.id));for(const c of contacts){if(!c.id||ids.has(c.id)||!c.terms.length||c.terms.some(([i,v])=>!Number.isInteger(i)||i<0||i>=n||!Number.isFinite(v))||!Number.isFinite(c.gapM)||c.gapM<0||c.stiffnessNm!==undefined&&(!Number.isFinite(c.stiffnessNm)||c.stiffnessNm<=0)||c.bilateral&&c.gapM!==0)throw Error("Exact normal HOLD: invalid contact identity/gap/stiffness");if(c.friction&&(!Number.isFinite(c.friction.mu)||c.friction.mu<=0||c.stiffnessNm!==undefined||!c.friction.referenceM.every(Number.isFinite)||!c.friction.initialForceN.every(Number.isFinite)||c.friction.tangents.some(t=>!t.length||t.some(([i,v])=>i<0||i>=n||!Number.isInteger(i)||!Number.isFinite(v)))))throw Error("Ideal Coulomb HOLD: invalid reviewed friction");ids.add(c.id);}
 const rowDot=(terms:ExactConstraintRow["terms"],u:ArrayLike<number>)=>terms.reduce((sum,[i,v])=>sum+v*u[i],0);
 const active=contacts.map((c,i)=>c.bilateral||(seed?.[i]??c.gapM===0)),visited=new Set<string>(),attempted=new Set<number>();
 const tolN=1e-6,tolU=1e-10;
 for(let iter=0;iter<100;iter++){
  const key=active.map(Number).join("");if(visited.has(key))throw Error("Exact normal HOLD: repeated incompatible contact active set");visited.add(key);
  const K=new Float64Array(k),F=new Float64Array(f),rows=[...base],rowIndex=new Map<number,number>();
  for(const [i,c] of contacts.entries())if(active[i]){
   const plane=-c.gapM;
   if(c.stiffnessNm===undefined){rowIndex.set(i,rows.length);rows.push({id:c.id,terms:c.terms,value:plane});}
   else for(const [a,x] of c.terms){F[a]+=c.stiffnessNm*plane*x;for(const [b,y] of c.terms)K[a*n+b]+=c.stiffnessNm*x*y;}
  }
  let linear:ExactLinearResult,solve:ReturnType<typeof prepareExactLinearSystem>;try{solve=prepareExactLinearSystem(n,K,rows);linear=solve(F);}
  catch(e){
    const candidate=contacts.map((c,i)=>({i,projection:c.terms.reduce((sum,[d,v])=>sum+f[d]*v,0)})).filter(q=>!active[q.i]&&!attempted.has(q.i)).sort((a,b)=>a.projection-b.projection||a.i-b.i)[0];
    if(candidate&&/singular|invalid reduced stiffness diagonal/i.test(String(e))){active[candidate.i]=true;attempted.add(candidate.i);continue;}throw e;
  }
  if(linear.redundant.length)throw Error("Exact normal HOLD: indeterminate overlapping constraint reaction ownership");
  const bearing=contacts.flatMap((c,i)=>active[i]&&c.friction?[{c,i,fr:c.friction}]:[]),frictionByContact=new Map<number,[number,number]>();
  if(bearing.length){
   const tangents=bearing.flatMap(b=>b.fr.tangents),cols=tangents.map(t=>{const rhs=new Float64Array(n);for(const [j,v] of t)rhs[j]+=1000*v;const inc=solve(rhs,true);return{tangent:tangents.map(t=>rowDot(t,inc.displacements)/1000),normal:bearing.map(b=>inc.constraintReactions[rowIndex.get(b.i)!]/1000)};});
   const disk:CoupledDiskRow[]=bearing.map((b,i)=>({mu:b.fr.mu,bilateral:b.c.bilateral,normalAtZero:linear.constraintReactions[rowIndex.get(b.i)!],normalSensitivity:cols.map(c=>c.normal[i]),tangentialAtZero:b.fr.tangents.map((t,j)=>rowDot(t,linear.displacements)-b.fr.referenceM[j]) as [number,number],tangentX:cols.map(c=>c.tangent[2*i]),tangentY:cols.map(c=>c.tangent[2*i+1])}));
   const solution=solveCoupledIdealDisk(disk,Float64Array.from(bearing.flatMap(b=>b.fr.initialForceN)));
   const delta=new Float64Array(n);bearing.forEach((b,i)=>{const force:[number,number]=[solution.force[2*i],solution.force[2*i+1]];frictionByContact.set(b.i,force);b.fr.tangents.forEach((t,j)=>{for(const [d,v] of t)delta[d]+=v*force[j];});});
   const increment=solve(delta,true),add=(a:number[],b:number[])=>a.map((v,i)=>v+b[i]);linear={...linear,displacements:add(linear.displacements,increment.displacements),constraintReactions:add(linear.constraintReactions,increment.constraintReactions)};
  }
  const records:NormalRecord[]=contacts.map((c,i)=>{const closure=c.gapM+rowDot(c.terms,linear.displacements);const force=!active[i]?0:c.stiffnessNm===undefined?linear.constraintReactions[rowIndex.get(i)!]:-c.stiffnessNm*closure;
   const frictionN=frictionByContact.get(i)??[0,0],tangent=c.friction?.tangents.map(t=>rowDot(t,linear.displacements)) as [number,number]|undefined,relative=tangent&&c.friction?tangent.map((v,j)=>v-c.friction!.referenceM[j]) as [number,number]:[0,0] as [number,number];
   const mode=!active[i]?"OPEN":!c.friction?"NORMAL":Math.hypot(...relative)<=tolU?"STICK":"SLIP";
   const reaction=c.terms.map(([d,v])=>[d,v*force] as [number,number]);if(c.friction)for(const [j,t] of c.friction.tangents.entries())for(const [d,v] of t)reaction.push([d,v*frictionN[j]]);
   return{id:c.id,active:active[i],normalForceN:force,clearanceM:closure,reaction,stiffnessNm:c.stiffnessNm,frictionN,relativeTangentM:relative,referenceM:mode==="STICK"?c.friction!.referenceM:tangent??[0,0],mode};});
  const open=records.map((v,i)=>({v,i})).filter(({v,i})=>active[i]&&!contacts[i].bilateral&&v.normalForceN< -tolN).sort((a,b)=>a.v.normalForceN-b.v.normalForceN||a.i-b.i)[0];
  if(open){active[open.i]=false;continue;}
  const close=records.map((v,i)=>({v,i})).filter(({v,i})=>!active[i]&&v.clearanceM< -tolU).sort((a,b)=>a.v.clearanceM-b.v.clearanceM||a.i-b.i)[0];if(close){active[close.i]=true;continue;}
  for(const [i,c] of records.entries()){if(active[i]&&Math.abs(c.clearanceM+(c.stiffnessNm===undefined?0:c.normalForceN/c.stiffnessNm))>tolU)throw Error("Exact normal HOLD: original contact closure mismatch");}
  for(const [i,r] of records.entries()){const c=contacts[i];if(!c.friction||!r.active)continue;const cap=c.friction.mu*(c.bilateral?Math.abs(r.normalForceN):Math.max(0,r.normalForceN)),mag=Math.hypot(...r.frictionN),slip=Math.hypot(...r.relativeTangentM);if(mag>cap+tolN||slip>tolU&&Math.hypot(...r.frictionN.map((v,j)=>v+cap*r.relativeTangentM[j]/slip))>tolN)throw Error("Ideal Coulomb HOLD: current-normal disk or signed slip residual failed");}
  const physicalReaction=new Float64Array(n);
  base.forEach((r,i)=>r.terms.forEach(([j,v])=>physicalReaction[j]+=v*linear.constraintReactions[i]));records.forEach(c=>c.reaction.forEach(([j,v])=>physicalReaction[j]+=v));
  const residual=Float64Array.from({length:n},(_,i)=>linear.displacements.reduce((s,x,j)=>s+k[i*n+j]*x,0)-f[i]-physicalReaction[i]);
  const freeResidual=Math.hypot(...residual)/Math.max(1,Math.hypot(...f),Math.hypot(...physicalReaction));if(!Number.isFinite(freeResidual)||freeResidual>1e-6)throw Error("Exact normal HOLD: original physical equilibrium mismatch");
  return{linear,contacts:records,physicalReaction:Array.from(physicalReaction),freeResidual,iterations:iter+1,converged:true};
 }
 throw Error("Exact normal HOLD: iteration limit");
}
