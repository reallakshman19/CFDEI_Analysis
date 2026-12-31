import type {PulseBeamReceipt} from "@g3d/core-contracts";
import {createPulseTransferControl} from "./pulseTransferControl";
import {auditTractionImpulse} from "./tractionImpulse";
const matrix=(n:number)=>Array.from({length:n},()=>new Float64Array(n));
const mul=(A:Float64Array[],x:Float64Array)=>Float64Array.from(A,row=>row.reduce((s,v,i)=>s+v*x[i],0));
function factor(A:Float64Array[]){
 const n=A.length,L=matrix(n);
 for(let i=0;i<n;i++)for(let j=0;j<=i;j++){let a=A[i][j];for(let k=0;k<j;k++)a-=L[i][k]*L[j][k];
 if(i===j){if(a<=0||!Number.isFinite(a))throw Error("Unstable beam control");L[i][j]=Math.sqrt(a);}else L[i][j]=a/L[j][j];}
 return (b:Float64Array)=>{const x=b.slice();for(let i=0;i<n;i++){for(let j=0;j<i;j++)x[i]-=L[i][j]*x[j];x[i]/=L[i][i];}
 for(let i=n-1;i>=0;i--){for(let j=i+1;j<n;j++)x[i]-=L[j][i]*x[j];x[i]/=L[i][i];}return x};
}
/** Bounded beam idealization of the same pressure-loaded coupon. Hermite Euler-Bernoulli
 * element bending and consistent mass; exact distributed transverse equivalent nodal loads.
 * No use of modal-fit or shell result, no arbitrary industrial 3D beam mapping claim. */
export function solvePulseBeamControl(orientation:1|-1=1,steps=32):PulseBeamReceipt{
 if(![1,-1].includes(orientation)||![16,32,64,128,256,512,1024].includes(steps))throw Error("Bounded signed beam control required.");
 // Source shape is exact piecewise linear; FE step can be finer than the audited 16 source intervals.
 const source=auditTractionImpulse(createPulseTransferControl(orientation,0,16).history).samples;
 const peakForceN=source[8].targetForceN[1],rootMomentNm=source[8].targetMomentNm[2]-.05*peakForceN;
 const L=.25,b=.1,t=.01,E=2e11,rho=7850,A=b*t,I=b*t**3/12,ne=10,h=L/ne,n=2*ne,K=matrix(n),M=matrix(n),F=new Float64Array(n);
 const k=E*I/h**3,m=rho*A*h/420;
 const ke=[[12,6*h,-12,6*h],[6*h,4*h*h,-6*h,2*h*h],[-12,-6*h,12,-6*h],[6*h,2*h*h,-6*h,4*h*h]];
 const me=[[156,22*h,54,-13*h],[22*h,4*h*h,13*h,-3*h*h],[54,13*h,156,-22*h],[-13*h,-3*h*h,-22*h,4*h*h]];
 for(let e=0;e<ne;e++){
  const dof=[2*e-2,2*e-1,2*e,2*e+1],q=e>=6?peakForceN/.1:0,fe=[q*h/2,q*h*h/12,q*h/2,-q*h*h/12];
  for(let i=0;i<4;i++)if(dof[i]>=0){F[dof[i]]+=fe[i];for(let j=0;j<4;j++)if(dof[j]>=0){K[dof[i]][dof[j]]+=ke[i][j]*k;M[dof[i]][dof[j]]+=me[i][j]*m;}}
 }
 const staticTipAtPeakM=factor(K)(F)[n-2],dt=.004/steps,a0=4/dt**2,a1=4/dt,solve=factor(K.map((row,i)=>Float64Array.from(row,(v,j)=>v+a0*M[i][j])));
 let u=new Float64Array(n),v=new Float64Array(n),acc=new Float64Array(n);
 const points=[{timeS:0,tipYDisplacementM:0,relativeResidual:0}];
 for(let i=1;i<=steps;i++){
  const interval=Math.min(15,Math.floor(16*i/steps)),fraction=16*i/steps-interval,force=source[interval].targetForceN[1]*(1-fraction)+source[interval+1].targetForceN[1]*fraction,gain=force/peakForceN,p=Float64Array.from(F,x=>x*gain),rhs=mul(M,Float64Array.from(u,(x,j)=>a0*x+a1*v[j]+acc[j]));
  const next=solve(Float64Array.from(rhs,(x,j)=>x+p[j])),nextAcc=Float64Array.from(next,(x,j)=>a0*(x-u[j])-a1*v[j]-acc[j]),nextV=Float64Array.from(v,(x,j)=>x+dt*(acc[j]+nextAcc[j])/2);
  const ku=mul(K,next),ma=mul(M,nextAcc),res=Math.hypot(...ku.map((x,j)=>x+ma[j]-p[j]))/Math.max(1,Math.hypot(...ku)+Math.hypot(...ma)+Math.hypot(...p));
  if(!Number.isFinite(res)||res>1e-6)throw Error("Beam transient equation residual above bound.");
  u=next;v=nextV;acc=nextAcc;points.push({timeS:i*dt,tipYDisplacementM:u[n-2],relativeResidual:res});
 }
 return {method:"LINEAR_EULER_BERNOULLI_BEAM_FE_NEWMARK",status:"HOLD_3D_SOURCE_AND_FATIGUE",points,staticTipAtPeakM,peakForceN,peakRootMomentNm:rootMomentNm};
}
