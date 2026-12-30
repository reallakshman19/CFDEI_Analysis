import type {WetModalFamilyControl} from "@g3d/core-contracts";
export const FIRST_BENDING_ROOT=1.875104068711961;
export const SECOND_BENDING_ROOT=4.694091132974174;
export const bendingFrequencyRatio=(family:1|2)=>family===1?1:(SECOND_BENDING_ROOT/FIRST_BENDING_ROOT)**2;
const dot=(a:Float64Array,b:Float64Array)=>a.reduce((v,x,i)=>v+x*b[i],0);
function orthogonal(a:Float64Array,b:Float64Array):[Float64Array,Float64Array]|null{
 const na=Math.sqrt(dot(a,a)),nb=Math.sqrt(dot(b,b));if(!Number.isFinite(na+nb)||na<=1e-30||nb<=1e-30)return null;
 const u=a.map(x=>x/na),proj=dot(u,b),z=b.map((x,i)=>x-proj*u[i]),nz=Math.sqrt(dot(z,z));
 if(nz<=1e-7*nb)return null;return [u,z.map(x=>x/nz)];
}
export function analyticBendingShape(x:number,family:1|2){
 const b=family===1?FIRST_BENDING_ROOT:SECOND_BENDING_ROOT,k=(Math.cosh(b)+Math.cos(b))/(Math.sinh(b)+Math.sin(b));
 return Math.cosh(b*x)-Math.cos(b*x)-k*(Math.sinh(b*x)-Math.sin(b*x));
}
/** Actual mode-major total-node six-DOF output. Translation-only centroid subspace,
 * invariant to sign, rank-preserving rotation and exchange of a repeated bending pair.
 * Not full FE mass MAC or complete eigenvalue counting. */
export function evaluateWetModalPair(shapes:Float32Array|undefined,n:number,m:number,family:1|2,frequencies:number[],referenceHz:number,residuals:number[],converged:boolean):WetModalFamilyControl{
 const pair=2*(family-1),f=frequencies.slice(pair,pair+2),res=residuals.slice(pair,pair+2);
 const frequencyErrorPct=f.length===2&&f.every(v=>Number.isFinite(v)&&v>0)&&Number.isFinite(referenceHz)&&referenceHz>0?Math.max(...f.map(v=>100*Math.abs(v/referenceHz-1))):1e99;
 const maxResidual=res.length===2&&res.every(v=>Number.isFinite(v)&&v>=0)?Math.max(...res):1e99;
 const held:WetModalFamilyControl={family,status:"HOLD_CENTERLINE_PAIR",principalCosSquared:null,centroidTransverseTranslationFraction:null,fixedRelativeTranslation:null,frequencyErrorPct,maxResidual};
 if(!shapes||!Number.isInteger(n)||!Number.isInteger(m)||n<1||m<4)return held;
 const dofs=(n+1)*m*6;
 if(shapes.length!==dofs*frequencies.length||shapes.length<dofs*(pair+2))return held;
 const a=new Float64Array(2*(n+1)),b=new Float64Array(a.length),ra=new Float64Array(a.length),rb=new Float64Array(a.length);
 let total=0,centroid=0,clamp=0,max=0;
 for(let i=0;i<=n;i++){
  const w=(i===0||i===n)?.5:1,sw=Math.sqrt(w),h=analyticBendingShape(i/n,family)*sw;
  ra[2*i]=h;rb[2*i+1]=h;
  for(let k=0;k<2;k++){
   let cy=0,cz=0;
   for(let j=0;j<m;j++){
    const p=(pair+k)*dofs+6*(i*m+j),x=shapes[p],y=shapes[p+1],z=shapes[p+2];
    if(![x,y,z].every(Number.isFinite))return held;
    const norm=Math.hypot(x,y,z);max=Math.max(max,norm);if(i===0)clamp=Math.max(clamp,norm);
    total+=w*(x*x+y*y+z*z);cy+=y/m;cz+=z/m;
   }
   const v=k===0?a:b;v[2*i]=sw*cy;v[2*i+1]=sw*cz;centroid+=w*m*(cy*cy+cz*cz);
  }
 }
 if(total<=1e-30||max<=1e-30)return held;
 const Q=orthogonal(a,b),R=orthogonal(ra,rb);if(!Q||!R)return held;
 const c00=dot(Q[0],R[0]),c01=dot(Q[0],R[1]),c10=dot(Q[1],R[0]),c11=dot(Q[1],R[1]);
 const s00=c00*c00+c10*c10,s11=c01*c01+c11*c11,s01=c00*c01+c10*c11;
 const d=Math.hypot(s00-s11,2*s01),clampCos=(v:number)=>Math.max(0,Math.min(1,v));
 const principalCosSquared:[number,number]=[clampCos((s00+s11+d)/2),clampCos((s00+s11-d)/2)];
 const centroidTransverseTranslationFraction=centroid/total,fixedRelativeTranslation=clamp/max;
 return {...held,principalCosSquared,centroidTransverseTranslationFraction,fixedRelativeTranslation,status:converged&&frequencyErrorPct<=5&&maxResidual<=1e-6&&principalCosSquared[1]>=.99&&centroidTransverseTranslationFraction>=.95&&fixedRelativeTranslation<=1e-7?"WITHIN_CENTERLINE_PAIR_CONTROL":"HOLD_CENTERLINE_PAIR"};
}
