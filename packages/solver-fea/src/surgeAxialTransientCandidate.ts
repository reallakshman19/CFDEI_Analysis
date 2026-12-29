import type {NonlinearPipeStressSpec,Vec3} from "@g3d/core-contracts";
import type {deriveClosedCapSurgeHistory} from "./surgeClosedCapCandidate";
export interface SurgeAxialTransientSettings {meshElements:number;substepsPerHydraulicStep:number;massModel:"AXIAL_METAL_ONLY_NO_FSI";}
type CapHistory=ReturnType<typeof deriveClosedCapSurgeHistory>;
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function triApply(diag:Float64Array,off:Float64Array,x:Float64Array){return Float64Array.from(diag,(d,i)=>d*x[i]+(i>0?off[i-1]*x[i-1]:0)+(i+1<diag.length?off[i]*x[i+1]:0));}
function triFactor(diag:Float64Array,off:Float64Array){const d=diag.slice(),l=off.slice();for(let i=1;i<d.length;i++){if(d[i-1]<=0)throw Error("Nonpositive transient system pivot");l[i-1]/=d[i-1];d[i]-=l[i-1]*off[i-1];}if(d[d.length-1]<=0)throw Error("Nonpositive transient system pivot");return (b:Float64Array)=>{const x=b.slice();for(let i=1;i<d.length;i++)x[i]-=l[i-1]*x[i-1];for(let i=0;i<d.length;i++)x[i]/=d[i];for(let i=d.length-2;i>=0;i--)x[i]-=l[i]*x[i+1];return x;};}
/** Direct axial bar FE + average-acceleration Newmark. Same reviewed straight member and full
 * simultaneous pressure-increment history; no bending, mean-pressure prestress, FSI or fatigue.
 * Piecewise-linear interpolation between actual hydraulic samples, explicit substeps. */
export function solveSurgeAxialTransientCandidate(spec:NonlinearPipeStressSpec,cap:CapHistory,settings:SurgeAxialTransientSettings){
 const n=settings.meshElements,sub=settings.substepsPerHydraulicStep;
 if(!Number.isInteger(n)||n<2||n>64||!Number.isInteger(sub)||sub<1||sub>32||settings.massModel!=="AXIAL_METAL_ONLY_NO_FSI"||cap.disposition!=="PRESSURE_ONLY_TRANSIENT_CAP_CANDIDATE")throw Error("Bounded explicit axial transient settings required");
 if(!spec.reviewedSource||spec.reviewedSource.networkId!==cap.structuralNetworkId||spec.nodesM.length!==2||spec.elements.length!==1||spec.supports.length!==1||spec.supports[0].kind!=="anchor"||spec.referenceCase||spec.junctions?.length||spec.rigidBodies?.length||spec.kinematicLinks?.length)throw Error("Reviewed straight fixed-free structural model required");
 const anchor=spec.supports[0].nodeIndex,tip=1-anchor,e=spec.elements[0];
 if(![0,1].includes(anchor)||spec.reviewedSource.nodeIds[tip]!==cap.nodeId||tip!==cap.nodeIndex||e.id!==cap.memberId||e.startNode===e.endNode||![e.startNode,e.endNode].includes(anchor)||![e.startNode,e.endNode].includes(tip)||e.fittingKind!=="straight"||e.physicalArc||e.physicalTaper||e.sourceChord||e.pressurePa!==0||e.deltaTempC!==0||e.corrosionAllowanceMm&&e.corrosionAllowanceMm!==0)throw Error("Exact unprestressed cap-to-member mapping required");
 const d=spec.nodesM[tip].map((x,i)=>x-spec.nodesM[anchor][i]) as Vec3,L=Math.hypot(...d),axis=d.map(x=>x/L) as Vec3;
 if(!Number.isFinite(L)||L<=0||Math.abs(dot(axis,cap.axis)-1)>1e-8)throw Error("Cap and structural axes disagree");
 const r=e.outerDiameterMm*.0005,ri=r-e.wallThicknessMm*.001,A=Math.PI*(r*r-ri*ri),material=spec.materialByElement?.[e.id]??spec,E=material.youngsModulusPa,rho=material.metalDensityKgM3;
 if(![E,rho,r,ri,A].every(Number.isFinite)||E<=0||rho<=0||ri<=0||r<=ri||Math.abs(Math.PI*ri*ri-cap.areaM2)>1e-10)throw Error("Invalid reviewed section or cap area");
 if(!Number.isFinite(cap.dtS)||cap.dtS<=0||cap.history.length<2||cap.history.length*sub>80000||cap.history.some((h,i)=>!Number.isFinite(h.timeS)||Math.abs(h.timeS-i*cap.dtS)>1e-9||!h.forceN.every(Number.isFinite)||Math.sqrt(Math.max(0,dot(h.forceN,h.forceN)-dot(h.forceN,axis)**2))>1e-5))throw Error("Full synchronized axial pressure history required");
 const dt=cap.dtS/sub,elementL=L/n,k0=E*A/elementL,m0=rho*A*elementL/6;
 const kd=Float64Array.from({length:n},(_,i)=>i===n-1?k0:2*k0),ko=new Float64Array(n-1).fill(-k0),md=Float64Array.from({length:n},(_,i)=>i===n-1?2*m0:4*m0),mo=new Float64Array(n-1).fill(m0);
 const a0=4/dt**2,a1=4/dt,solve=triFactor(Float64Array.from(kd,(k,i)=>k+a0*md[i]),Float64Array.from(ko,(k,i)=>k+a0*mo[i]));
 let u=new Float64Array(n),v=new Float64Array(n),a=new Float64Array(n);const F0=dot(cap.history[0].forceN,axis);if(Math.abs(F0)>1e-6)throw Error("Incremental history must start from zero load");
 let peak=0,residualMax=0;const history=[{timeS:0,forceN:F0,tipAxialM:0,tipDisplacementM:[0,0,0] as Vec3}];
 for(let j=1;j<cap.history.length;j++){
  let force=0;for(let k=1;k<=sub;k++){
   force=dot(cap.history[j-1].forceN,axis)+(dot(cap.history[j].forceN,axis)-dot(cap.history[j-1].forceN,axis))*k/sub;
   const rhs=triApply(md,mo,Float64Array.from(u,(x,i)=>a0*x+a1*v[i]+a[i]));rhs[n-1]+=force;
   const next=solve(rhs),acc=Float64Array.from(next,(x,i)=>a0*(x-u[i])-a1*v[i]-a[i]),vel=Float64Array.from(v,(x,i)=>x+dt/2*(a[i]+acc[i]));
   const ma=triApply(md,mo,acc),ku=triApply(kd,ko,next);const residual=Math.hypot(...Array.from(ma,(x,i)=>x+ku[i]-(i===n-1?force:0)))/Math.max(1,Math.hypot(...ma)+Math.hypot(...ku)+Math.abs(force));
   residualMax=Math.max(residualMax,residual);u=next;v=vel;a=acc;peak=Math.max(peak,Math.abs(u[n-1]));
  }
  history.push({timeS:cap.history[j].timeS,forceN:force,tipAxialM:u[n-1],tipDisplacementM:axis.map(x=>x*u[n-1]) as Vec3});
 }
 if(residualMax>1e-8||!Number.isFinite(peak))throw Error("Unresolved axial transient equation residual");
 return {method:"LINEAR_AXIAL_BAR_FE_NEWMARK_CANDIDATE" as const,disposition:"BOUNDED_AXIAL_TRANSIENT_ONLY" as const,sourceNetworkId:cap.structuralNetworkId,nodeId:cap.nodeId,memberId:cap.memberId,settings,axis,dtS:dt,hydraulicDtS:cap.dtS,peakTipAxialM:peak,maxRelativeResidual:residualMax,history,limitations:["unprestressed straight fixed-free axial-only bar","pressure increment only, linear interpolation of common hydraulic samples","no FSI or damping; axial metal-only mass","no stress/fatigue qualification"]};
}
