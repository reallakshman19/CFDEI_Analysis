import {solveDenseSymmetricLinear,solveDenseEquilibrated} from "./pipeStressMath";
export interface CoupledDiskRow{mu:number;bilateral:boolean;normalAtZero:number;normalSensitivity:number[];tangentialAtZero:[number,number];tangentX:number[];tangentY:number[];}
const dot=(a:ArrayLike<number>,b:ArrayLike<number>)=>{let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i];return s;};
function evaluate(rows:CoupledDiskRow[],force:Float64Array,derivative:boolean){
 const m=force.length,res=new Float64Array(m),J=new Float64Array(m*m);
 for(let i=0;i<rows.length;i++){
  const r=rows[i],j=2*i,N=r.normalAtZero+dot(r.normalSensitivity,force),cap=r.mu*(r.bilateral?Math.abs(N):Math.max(0,N)),vx=r.tangentialAtZero[0]+dot(r.tangentX,force),vy=r.tangentialAtZero[1]+dot(r.tangentY,force);
  const scale=1/Math.max(1e-11,Math.abs(r.tangentX[j])+Math.abs(r.tangentY[j+1])),y=[force[j]-scale*vx,force[j+1]-scale*vy],length=Math.hypot(...y);
  if(length<=cap&&cap>0){res[j]=scale*vx;res[j+1]=scale*vy;if(derivative)for(let k=0;k<m;k++){J[j*m+k]=scale*r.tangentX[k];J[(j+1)*m+k]=scale*r.tangentY[k];}continue;}
  const u=length>0?y.map(x=>x/length):[0,0],blend=length>0?cap/length:0;res[j]=force[j]-cap*u[0];res[j+1]=force[j+1]-cap*u[1];if(!derivative)continue;
  const sign=r.bilateral?Math.sign(N):Number(N>0);
  for(let k=0;k<m;k++){const a=Number(k===j),b=Number(k===j+1),dx=a-scale*r.tangentX[k],dy=b-scale*r.tangentY[k],radial=u[0]*dx+u[1]*dy,dr=sign*r.mu*r.normalSensitivity[k];J[j*m+k]=a-dr*u[0]-blend*(dx-radial*u[0]);J[(j+1)*m+k]=b-dr*u[1]-blend*(dy-radial*u[1]);}
 }
 return{res,J,score:Math.hypot(...res)};
}
/** Same-current-normal Coulomb disk complementarity on an exact ideal constrained frame response. */
export function solveCoupledIdealDisk(rows:CoupledDiskRow[],initial:Float64Array,maxIterations=100){
 const n=2*rows.length;if(initial.length!==n||rows.some(r=>!Number.isFinite(r.mu)||r.mu<=0||![r.normalAtZero,...r.tangentialAtZero,...r.normalSensitivity,...r.tangentX,...r.tangentY].every(Number.isFinite)||[r.normalSensitivity.length,r.tangentX.length,r.tangentY.length].some(v=>v!==n)))throw Error("Ideal Coulomb HOLD: malformed source response");
 let force=new Float64Array(initial);
 for(let it=0;it<maxIterations;it++){
  const p=evaluate(rows,force,true);if(p.score<=1e-10)return{force,iterations:it,projectionResidualN:p.score};
  if(!Number.isFinite(p.score))break;
  let improved=false;
  for(const damping of [0,1e-12,1e-10,1e-8,1e-6,1e-4,1e-2,.1,1,10]){
   let step:Float64Array;try{if(damping===0)step=solveDenseSymmetricLinear(n,p.J,p.res.map(v=>-v));else{const K=new Float64Array(n*n),rhs=new Float64Array(n);for(let i=0;i<n;i++){for(let k=0;k<n;k++)rhs[i]-=p.J[k*n+i]*p.res[k];for(let j=0;j<n;j++){let v=i===j?damping:0;for(let k=0;k<n;k++)v+=p.J[k*n+i]*p.J[k*n+j];K[i*n+j]=v;}}step=solveDenseEquilibrated(n,K,rhs);}}catch{continue;}
   for(let fraction=1;fraction>=1/4096;fraction/=2){const trial=force.map((v,i)=>v+step[i]*fraction);if(evaluate(rows,trial,false).score<p.score){force=trial;improved=true;break;}}if(improved)break;
  }
  if(!improved)break;
 }
 throw Error("Ideal Coulomb HOLD: coupled disk residual did not converge");
}
