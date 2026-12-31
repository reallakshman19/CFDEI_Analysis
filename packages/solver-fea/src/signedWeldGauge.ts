import type {SignedWeldGaugeSource,SignedWeldGaugeResult,Vec3} from "@g3d/core-contracts";
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],valid=(a:Vec3)=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
export function extrapolateSignedWeldGauge(s:SignedWeldGaugeSource):SignedWeldGaugeResult {
 const {onSurfacePathDirection:d,surfaceNormal:n,toePositionM:p,wallThicknessM:t}=s;
 if(!s.reviewConfirmed||![s.sourceId,s.meshId,s.loadCaseId,s.frameId,s.weldLineId,s.evidenceRef,s.methodBasis].every(x=>typeof x==="string"&&x.trim())||
  !valid(d)||!valid(n)||!valid(p)||Math.abs(Math.hypot(...d)-1)>1e-9||Math.abs(Math.hypot(...n)-1)>1e-9||Math.abs(dot(d,n))>1e-9||!Number.isFinite(t)||t<=0||
  !["TOP","BOTTOM"].includes(s.surface)||!Array.isArray(s.gauges)||s.gauges.length!==2)throw Error("Complete reviewed weld path, physical thickness, surface and common orthonormal frame required.");
 const distance=s.gauges.map(g=>{
  if(!valid(g.positionM)||!Array.isArray(g.stressPa)||g.stressPa.length!==6||!g.stressPa.every(Number.isFinite))throw Error("Exactly two finite global signed tensors required: XX,YY,ZZ,XY,XZ,YZ.");
  const r=g.positionM.map((x,i)=>x-p[i]) as Vec3,l=dot(r,d);if(l<=0||Math.hypot(...r.map((x,i)=>x-l*d[i]))>Math.max(1e-10,t*1e-6))throw Error("Gauge is not on the reviewed positive physical weld path.");return l;
 }) as [number,number];
 if(distance[1]<=distance[0]||distance[1]-distance[0]<.05*t||distance[1]>5*t)throw Error("Ordered, separated local gauge distances required.");
 const stress=s.gauges.map(g=>{const [xx,yy,zz,xy,xz,yz]=g.stressPa;return d[0]**2*xx+d[1]**2*yy+d[2]**2*zz+2*(d[0]*d[1]*xy+d[0]*d[2]*xz+d[1]*d[2]*yz);}) as [number,number];
 const signedToePa=(distance[1]*stress[0]-distance[0]*stress[1])/(distance[1]-distance[0]);
 if(!Number.isFinite(signedToePa))throw Error("Nonfinite signed extrapolation.");
 return {method:"SIGNED_SURFACE_NORMAL_TO_WELD_LINEAR_EXTRAPOLATION",status:"HOLD_WELD_FATIGUE_QUALIFICATION",source:structuredClone(s),distancesM:distance,distancesOverThickness:[distance[0]/t,distance[1]/t],signedGaugePa:stress,signedToePa};
}
