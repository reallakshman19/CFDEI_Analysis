import type {StripJob} from "@g3d/core-contracts";
import {periodic,type Section} from "./stripSection";
import {boundary} from "./stripBoundary";

type Field=Float64Array;
function dot(a:Field,b:Field){
 let sum=0;
 for(let i=0;i<a.length;i++)sum+=a[i]*b[i];
 return sum;
}

// Scalar cross-section Laplacian. Its Cholesky factors precondition all
// three displacement components at each angle, never the global shell.
function factor({nodes,samples,r,n}:Section){
 const m=nodes.length,L=new Float64Array(m*m);
 for(const q of samples)for(const {ids,d} of [q.db,q.dh]){
   for(let i=0;i<ids.length;i++)for(let j=0;j<ids.length;j++)
     if(!nodes[ids[i]].fixed&&!nodes[ids[j]].fixed)
       L[ids[i]*m+ids[j]]+=d[i]*d[j]*r*q.weight;
 }
 const lower:number[][]=nodes.map(()=>[]);
 for(let i=0;i<m;i++){
   if(nodes[i].fixed){L[i*m+i]=1;continue;}
   for(let j=0;j<=i;j++){
     let v=L[i*m+j];
     for(let k=0;k<j;k++)v-=L[i*m+k]*L[j*m+k];
     if(i===j&&!(v>0))throw Error("Singular strip preconditioner.");
     L[i*m+j]=i===j?Math.sqrt(v):v/L[j*m+j];
     if(j<i&&v)lower[i].push(j);
   }
 }
 return (x:Field,z:Field)=>{
   z.set(x);
   for(let a=0;a<n;a++){
     const off=3*m*a;
     for(let i=0;i<m;i++){
       const row=off+3*i;
       for(const j of lower[i]){
         const col=off+3*j,h=L[i*m+j];
         for(let c=0;c<3;c++)z[row+c]-=h*z[col+c];
       }
       for(let c=0;c<3;c++)z[row+c]/=L[i*m+i];
     }
     for(let i=m-1;i>=0;i--){
       const row=off+3*i;
       for(let c=0;c<3;c++)z[row+c]/=L[i*m+i];
       for(const j of lower[i]){
         const col=off+3*j,h=L[i*m+j];
         for(let c=0;c<3;c++)z[col+c]-=h*z[row+c];
       }
     }
   }
 };
}

// Matrix-free weak form. Coordinates (b,h,theta) map to
// (b cos theta, sqrt(h² - b² sin² theta), b sin theta).
// Stress and external tractions are normalized by G.
function operator({nodes,samples,angles,n}:Section,nu:number,pressureOverG:number){
 const width=3*nodes.length,load=new Float64Array(width*n);
 const D=angles.map((a,i)=>angles.map((b,j)=>i===j?0:periodic(a-b,n).d));
 const gauss=angles.map((a,i)=>{
   const cs=Math.cos(a),sn=Math.sin(a);
   return samples.map(({node,weight,pb,ph,db,dh})=>{
     const {b,h}=nodes[node],z=b*sn/h,y=Math.sqrt(1-z*z);
     const pos=i*width+3*node,jac=b/y;
     if(!nodes[node].fixed){
       // Bore traction acts on b=ri and h=Ri. Outer faces are free.
       load[pos]+=jac*pressureOverG*pb*cs;
       load[pos+1]+=jac*pressureOverG*ph*y;
       load[pos+2]+=jac*pressureOverG*(pb*sn+ph*z);
     }
     return {pos,db,dh,cs,sn,y,z,tx:-sn/b,tz:cs/b,wt:weight*jac};
   });
 });
 const grad=new Float64Array(9),stress=grad.slice(),da=load.slice(),flux=load.slice();
 function angular(x:Field,y:Field,transpose:boolean){
   for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(i!==j){
     const w=transpose?D[j][i]:D[i][j],out=i*width,src=j*width;
     for(let k=0;k<width;k++)y[out+k]+=w*x[src+k];
   }
 }
 function apply(x:Field,out:Field){
   out.fill(0);flux.fill(0);da.fill(0);angular(x,da,false);
   for(let i=0;i<n;i++){
     const off=i*width;
     for(const {pos,db,dh,cs,sn,y,z,tx,tz,wt} of gauss[i]){
       for(let c=0;c<3;c++){
         let b=0,h=0;
         for(let k=0;k<db.ids.length;k++)b+=db.d[k]*x[off+3*db.ids[k]+c];
         for(let k=0;k<dh.ids.length;k++)h+=dh.d[k]*x[off+3*dh.ids[k]+c];
         grad[3*c]=cs*b+tx*da[pos+c];
         grad[3*c+1]=y*h;
         grad[3*c+2]=sn*b+z*h+tz*da[pos+c];
       }
       const volume=2*nu/(1-2*nu)*(grad[0]+grad[4]+grad[8]);
       for(let c=0;c<3;c++)for(let j=0;j<3;j++)
         stress[3*c+j]=wt*(grad[3*c+j]+grad[3*j+c]+(j===c?volume:0));
       for(let c=0;c<3;c++){
         const sx=stress[3*c],sy=stress[3*c+1],sz=stress[3*c+2];
         const b=cs*sx+sn*sz,h=y*sy+z*sz;
         for(let k=0;k<db.ids.length;k++)out[off+3*db.ids[k]+c]+=db.d[k]*b;
         for(let k=0;k<dh.ids.length;k++)out[off+3*dh.ids[k]+c]+=dh.d[k]*h;
         flux[pos+c]+=tx*sx+tz*sz;
       }
     }
   }
   angular(flux,out,true);
   for(let j=0;j<nodes.length;j++)if(nodes[j].fixed)
     for(let i=0;i<n;i++)out.fill(0,i*width+3*j,i*width+3*j+3);
 }
 return {apply,load};
}

export function equilibrate(job:StripJob,s:Section,G:number){
 const {deck,options:{maxSteps,tolerance}}=job;
 const x=boundary(job,s),precondition=factor(s);
 const {apply,load}=operator(s,deck.poissonsRatio,deck.internalPressurePa*1e-6/G);
 const r=load.slice(),q=r.slice(),z=r.slice(),p=new Float64Array(x.length);
 function recompute(){
   apply(x,q);
   for(let i=0;i<x.length;i++)r[i]=load[i]-q[i];
   return dot(r,r);
 }
 const initial=recompute();
 let previous=1,iterations=0,residual=initial?1:0;
 while(residual>tolerance&&iterations<maxSteps){
   precondition(r,z);
   const next=dot(r,z),beta=next/previous;
   for(let i=0;i<x.length;i++)p[i]=z[i]+beta*p[i];
   apply(p,q);
   const alpha=next/dot(p,q);
   if(!(alpha>0&&Number.isFinite(alpha)))throw Error("Invalid strip curvature.");
   for(let i=0;i<x.length;i++){x[i]+=alpha*p[i];r[i]-=alpha*q[i];}
   previous=next;iterations++;residual=Math.sqrt(dot(r,r)/initial);
 }
 // Report equilibrium at returned displacements, even if the step limit was reached.
 residual=initial===0?0:Math.sqrt(recompute()/initial);
 if(!Number.isFinite(initial+residual)||!x.every(Number.isFinite))throw Error("Nonfinite strip solution.");
 return {x,iterations,residual,converged:residual<=tolerance};
}
