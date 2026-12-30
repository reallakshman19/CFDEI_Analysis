import type {SurfaceTractionHistory,TractionImpulseReceipt,Vec3} from "@g3d/core-contracts";
import {transferSurfaceTraction} from "./surfaceTractionTransfer";
const zero=():Vec3=>[0,0,0];
const norm=(p:Vec3)=>Math.hypot(...p);
const accum=(a:Vec3,b:Vec3,c:Vec3,dt:number)=>{for(let j=0;j<3;j++)a[j]+=(b[j]+c[j])*dt/2;};
/** Integrate signed synchronous resultants, not force magnitudes. Nonuniform verified times
 * are supported; no interpolation other than linear between source observations. */
export function auditTractionImpulse(h:SurfaceTractionHistory):TractionImpulseReceipt{
 if(!h||!h.base?.fullPatchReviewed||!h.historyEvidenceRef?.trim()||!Array.isArray(h.frames)||h.frames.length<2||h.frames.length>257||h.base.expectedFaceCount*h.frames.length>300000||new Set(h.frames.map(f=>f.sourceId)).size!==h.frames.length)
  throw Error("Reviewed complete bounded history with unique source samples required.");
 const result:TractionImpulseReceipt={method:"SIGNED_CONFORMING_TRACTION_IMPULSE",status:"HOLD_MULTIPHASE_SOURCE_AND_FATIGUE",historyEvidenceRef:h.historyEvidenceRef,sourceMeshId:h.base.sourceMeshId,targetMeshId:h.base.targetMeshId,momentOriginM:[...h.base.momentOriginM],samples:[],sourceImpulseNs:zero(),sourceMomentImpulseNms:zero(),targetImpulseNs:zero(),targetMomentImpulseNms:zero(),maxForceResidualRelative:0,maxMomentResidualRelative:0,maxVirtualWorkResidualRelative:0};
 let sF=0,sM=0;
 for(const f of h.frames){
  const prev=result.samples.at(-1);
  if(!Number.isFinite(f.timeS)||(prev&&f.timeS<=prev.timeS)||!Array.isArray(f.faceForcesN)||f.faceForcesN.length!==h.base.expectedFaceCount)throw Error("Missing simultaneous face load or non-increasing time.");
  const r=transferSurfaceTraction({...h.base,sourceId:f.sourceId,timeS:f.timeS,referenceForceN:f.referenceForceN,referenceMomentNm:f.referenceMomentNm,sourceFaces:h.base.sourceFaces.map((face,i)=>({...face,forceN:f.faceForcesN[i]}))});
  const current={timeS:f.timeS,sourceForceN:r.sourceForceN,sourceMomentNm:r.sourceMomentNm,targetForceN:r.targetForceN,targetMomentNm:r.targetMomentNm};
  if(prev){
   const dt=f.timeS-prev.timeS;
   accum(result.sourceImpulseNs,prev.sourceForceN,current.sourceForceN,dt);
   accum(result.sourceMomentImpulseNms,prev.sourceMomentNm,current.sourceMomentNm,dt);
   accum(result.targetImpulseNs,prev.targetForceN,current.targetForceN,dt);
   accum(result.targetMomentImpulseNms,prev.targetMomentNm,current.targetMomentNm,dt);
   sF+=dt*(norm(prev.sourceForceN)+norm(current.sourceForceN))/2;sM+=dt*(norm(prev.sourceMomentNm)+norm(current.sourceMomentNm))/2;
  }
  result.samples.push(current);result.maxForceResidualRelative=Math.max(result.maxForceResidualRelative,r.forceResidualRelative);
  result.maxMomentResidualRelative=Math.max(result.maxMomentResidualRelative,r.momentResidualRelative);
  result.maxVirtualWorkResidualRelative=Math.max(result.maxVirtualWorkResidualRelative,r.virtualWorkResidualRelative);
 }
 const err=(a:Vec3,b:Vec3,scale:number)=>Math.hypot(...a.map((v,j)=>v-b[j]))/Math.max(scale,1e-18);
 if(err(result.sourceImpulseNs,result.targetImpulseNs,sF)>1e-10||err(result.sourceMomentImpulseNms,result.targetMomentImpulseNms,sM)>1e-10)
  throw Error("Signed integrated impulse conservation failed.");
 return result;
}
