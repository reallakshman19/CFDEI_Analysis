import {cross3,plus,minus,type StripJob,type Vec3} from "@g3d/core-contracts";
import {periodic,type Section} from "./stripSection";

type Point={a:number;c:number;u:Vec3;rot:Vec3};
export const read3=(a:Float64Array,i:number):Vec3=>[a[3*i],a[3*i+1],a[3*i+2]];

// Interpolate the constant term of a weighted quadratic in developed
// coordinates. Normalize lengths before solving for the six shape weights.
function interpolate(points:Point[],a:number,c:number,period:number,count:number,arm:Vec3){
 const cloud=points.map(({a:aa,c:cc},idx)=>{
   let x=aa-a;
   if(period)x-=period*Math.round(x/period);
   const y=cc-c;
   return {idx,x,y,dist:x*x+y*y};
 });
 if(cloud.length<count)throw Error("Too few shell nodes for boundary interpolation.");
 cloud.sort((a,b)=>a.dist-b.dist);
 const at=(i:number)=>plus(points[i].u,cross3(points[i].rot,arm));
 const d0=cloud[0].dist,L=Math.sqrt(cloud[count-1].dist);
 if(d0<=Number.EPSILON*L*L)return at(cloud[0].idx);
 // Retain the entire last distance shell, including ties under reflection.
 const eps=128*Number.EPSILON*Math.max(period,Math.abs(a),Math.abs(c),L);
 const near=cloud.filter(p=>p.dist<=(L+eps)**2);
 for(const key of ["x","y"] as const)for(const sign of [-1,1]){
   if(near.some(p=>p[key]*sign>=-eps))continue;
   const other=cloud.find(p=>p[key]*sign>0);
   if(!other)throw Error("Strip cut lies beyond the shell samples.");
   for(const p of cloud)if(p[key]*sign>0&&p.dist<=(Math.sqrt(other.dist)+eps)**2&&!near.includes(p))near.push(p);
 }
 const rows=near.map(({x,y,dist,idx})=>{
   x/=L;y/=L;
   return {f:[1,x,y,x*x,y*y,x*y],weight:((d0+L*L)/(dist+d0))**2,v:at(idx)};
 });
 const mat=Array.from({length:6},(_,i)=>Array.from({length:7},(_,j)=>
   j===6?+(i===0):rows.reduce((v,{f,weight})=>v+weight*f[i]*f[j],0)));
 for(let k=0;k<6;k++){
   let p=k;
   for(let i=k+1;i<6;i++)if(Math.abs(mat[i][k])>Math.abs(mat[p][k]))p=i;
   [mat[p],mat[k]]=[mat[k],mat[p]];
   const diag=mat[k][k];
   if(!(Math.abs(diag)>Number.EPSILON))throw Error("Rank deficient shell cut. Increase neighbours.");
   for(let j=k;j<=6;j++)mat[k][j]/=diag;
   for(let i=0;i<6;i++)if(i!==k){
     const z=mat[i][k];
     for(let j=k;j<=6;j++)mat[i][j]-=z*mat[k][j];
   }
 }
 const result:Vec3=[0,0,0];
 for(const {f,weight,v} of rows){
   const coeff=weight*f.reduce((s,h,i)=>s+h*mat[i][6],0);
   for(let j=0;j<3;j++)result[j]+=coeff*v[j];
 }
 return result;
}

export function boundary(job:StripJob,s:Section){
 const {motion:{p,u,rotation},regions,quads,options}=job;
 const {angles,nodes,r,R,n}=s;
 // Remove one common rigid motion before interpolation, including the
 // director arm. An imposed translation or rotation cannot generate strain.
 const ref=quads[0],x0=read3(p,ref),u0=read3(u,ref),omega=read3(rotation,ref);
 const sets=[new Set<number>(),new Set<number>()];
 for(let i=0;i<regions.length;i++){
   const ids=sets[regions[i]===2?1:0];
   for(let k=0;k<4;k++)ids.add(quads[4*i+k]);
 }
 const fields=sets.map((ids,branch)=>Array.from(ids,i=>{
   const pos=read3(p,i),[x,y,z]=pos;
   const a=branch?r*Math.atan2(z,x):x,c=branch?y:R*Math.atan2(z,y);
   const disp=minus(minus(read3(u,i),u0),cross3(omega,minus(pos,x0)));
   return {a,c,u:disp,rot:minus(read3(rotation,i),omega)};
 }));
 const out=new Float64Array(3*n*nodes.length);
 // Project from a full set of octants to avoid one-sided angular aliasing.
 const count=8*Math.ceil(n/8);
 for(const [i,{b,h,branch,fixed}] of nodes.entries())if(fixed){
   for(let k=0;k<count;k++){
     const angle=k*2*Math.PI/count,cs=Math.cos(angle),sn=Math.sin(angle);
     const z=b*sn,y=Math.sqrt(h*h-z*z);
     const arm:Vec3=branch?[(b-r)*cs,0,(b-r)*sn]:[0,(h-R)*y/h,(h-R)*z/h];
     const v=interpolate(fields[+branch],branch?r*angle:b*cs,branch?y:R*Math.atan2(z,y),
       branch?2*Math.PI*r:0,options.neighbours,arm);
     for(let j=0;j<n;j++){
       const w=periodic(angles[j]-angle,n).f*n/count;
       for(let l=0;l<3;l++)out[3*(j*nodes.length+i)+l]+=w*v[l];
     }
   }
 }
 return out;
}
