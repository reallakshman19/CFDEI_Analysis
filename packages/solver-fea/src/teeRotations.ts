/** Recover unloaded rotations from Krr theta = -Kru u. The original WASM
 * interface returns translational displacement only. Use block Jacobi CG
 * in a worker, with the six-DOF cut restraints imposed on the rotations. */
type Block=Float64Array;
const dot=(x:Block,y:Block)=>{
 let s=0;
 for(let i=0;i<x.length;i++)s+=x[i]*y[i];
 return s;
};
function inverse(a:Block){
 const [x,y,z,,b,c,,,d]=a;
 const cof=[b*d-c*c,z*c-y*d,y*c-z*b,x*d-z*z,y*z-x*c,x*b-y*y];
 const det=x*cof[0]+y*cof[1]+z*cof[2];
 if(!(det>0))throw Error("Singular joint rotation block.");
 const [p,q,r,s,t,u]=cof.map(k=>k/det);
 return new Float64Array([p,q,r,q,s,t,r,t,u]);
}
function mul(a:Block,x:Block,i:number,y:Block,j:number){
 for(let k=0;k<3;k++)y[j+k]+=a[k*3]*x[i]+a[k*3+1]*x[i+1]+a[k*3+2]*x[i+2];
}
export function rotationSystem(nodes:number,fixed:Set<number>){
 const rows=Array.from({length:nodes},()=>new Map<number,Block>()),rhs=new Float64Array(3*nodes);
 function add(ids:number[],k:Block,f:Block){
  for(let i=0;i<4;i++){
   const n=ids[i];
   if(fixed.has(n))continue;
   for(let a=0;a<3;a++)rhs[n*3+a]+=f[i*3+a];
   for(let j=0;j<4;j++){
    const m=ids[j];
    if(fixed.has(m))continue;
    let block=rows[n].get(m);
    if(!block){block=new Float64Array(9);rows[n].set(m,block);}
    for(let a=0;a<3;a++)for(let b=0;b<3;b++)block[3*a+b]+=k[(3*i+a)*12+3*j+b];
   }
  }
 }
 function solve(){
  const diag=rows.map((r,i)=>fixed.has(i)?null:inverse(r.get(i)!));
  const r=rhs.slice(),z=new Float64Array(r.length),x=z.slice(),p=z.slice(),q=z.slice();
  const base=dot(r,r);
  let prior=1,relative=base?1:0,it=0;
  while(relative>1e-10&&it<Math.min(r.length,2500)){
   z.fill(0);
   for(let j=0;j<nodes;j++)if(diag[j])mul(diag[j]!,r,3*j,z,3*j);
   const rz=dot(r,z);
   for(let i=0;i<r.length;i++)p[i]=z[i]+rz/prior*p[i];
   q.fill(0);
   for(let j=0;j<nodes;j++)for(const [m,a] of rows[j])mul(a,p,3*m,q,3*j);
   const alpha=rz/dot(p,q);
   for(let i=0;i<r.length;i++){x[i]+=alpha*p[i];r[i]-=alpha*q[i];}
   prior=rz;relative=Math.sqrt(dot(r,r)/base);it++;
  }
  if(!(relative<=1e-10)||!x.every(Number.isFinite))throw Error("Joint rotation recovery did not converge.");
  return {x,relative,it};
 }
 return {add,solve};
}
