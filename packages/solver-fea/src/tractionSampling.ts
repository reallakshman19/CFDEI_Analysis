import type {SurfaceTractionHistory,TractionSamplingComparison} from "@g3d/core-contracts";
import {transferSurfaceTraction} from "./surfaceTractionTransfer";
/** On common source times, reconstruct from exact retained frames only. Never claim bandwidth beyond finest sampled record. */
export function compareTractionSampling(h:SurfaceTractionHistory):TractionSamplingComparison{
 if(!h.historyEvidenceRef?.trim()||!h.base.fullPatchReviewed||h.frames.length<5||h.frames.length>129||(h.frames.length-1)%4!==0||
 new Set(h.frames.map(f=>f.sourceId)).size!==h.frames.length)throw Error("A reviewed 4k+1 synchronized source history with unique exact time identities is required.");
 const dt=h.frames[1].timeS-h.frames[0].timeS;if(!Number.isFinite(dt)||dt<=0)throw Error("Positive source interval required.");
 for(let i=0;i<h.frames.length;i++){const f=h.frames[i];if(!Number.isFinite(f.timeS)||Math.abs(f.timeS-h.frames[0].timeS-i*dt)>Math.max(1e-12,dt*1e-7)||f.faceForcesN.length!==h.base.expectedFaceCount)throw Error("Incomplete or nonuniform field history.");
  transferSurfaceTraction({...h.base,sourceId:f.sourceId,timeS:f.timeS,sourceFaces:h.base.sourceFaces.map((face,j)=>({...face,forceN:f.faceForcesN[j]})),referenceForceN:f.referenceForceN,referenceMomentNm:f.referenceMomentNm});
 }
 const vectors=(f:SurfaceTractionHistory["frames"][number])=>[f.faceForcesN.flat(),f.referenceForceN,f.referenceMomentNm];
 const comparisons=[1,2,4].map(stride=>{
  const num=[0,0,0],den=[0,0,0];
  for(let i=0;i<h.frames.length;i++){const j=Math.floor(i/stride)*stride,l=Math.min(j+stride,h.frames.length-1),t=(i-j)/stride,a=vectors(h.frames[j]),b=vectors(h.frames[l]),v=vectors(h.frames[i]);
   for(let k=0;k<3;k++)for(let d=0;d<v[k].length;d++){num[k]+=(a[k][d]*(1-t)+b[k][d]*t-v[k][d])**2;den[k]+=v[k][d]**2;}
  }
  const e=num.map((v,i)=>100*Math.sqrt(v/Math.max(den[i],1e-60)));
  return {stride,samples:(h.frames.length-1)/stride+1,sampleRateHz:1/(dt*stride),faceVectorRmsDifferencePct:e[0],forceVectorRmsDifferencePct:e[1],momentVectorRmsDifferencePct:e[2]};
 });
 return {method:"COHERENT_RETAINED_VECTOR_SAMPLING",status:"HOLD_SOURCE_BANDWIDTH",finestRateHz:1/dt,finestNyquistHz:.5/dt,durationS:(h.frames.length-1)*dt,frameCount:h.frames.length,comparisons};
}
