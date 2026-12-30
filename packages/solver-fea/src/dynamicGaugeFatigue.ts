import type {SurfaceTractionDynamicResult,DynamicGaugeFatigueSettings,DynamicGaugeFatigueReceipt} from "@g3d/core-contracts";
import {extrapolateSignedWeldGauge} from "./signedWeldGauge";
import {evaluateReviewableFatigue} from "./reviewableFatigue";
/** Bounded planar +Z signed t1 control only; no averaged axes from curved shells. */
export function evaluateDynamicGaugeFatigue(r:SurfaceTractionDynamicResult,s:DynamicGaugeFatigueSettings):DynamicGaugeFatigueReceipt{
 const h=r.history,sh=r.settings.shell,t=sh.thicknessM;
 if(r.method!=="DIRECT_MITC4_NEWMARK_RAYLEIGH"||!s.reviewConfirmed||!s.weldEvidenceRef?.trim()||!s.curveSourceId?.trim()||
 r.points.length!==(h.frames.length-1)*r.settings.substeps+1||r.points.length<2||
 !Array.isArray(s.gaugeNodeIds)||s.gaugeNodeIds.length!==2||s.gaugeNodeIds[0]===s.gaugeNodeIds[1]||
 s.pathDirection.some((v,i)=>Math.abs(v-[1,0,0][i])>1e-9)||!["TOP","BOTTOM"].includes(s.surface))throw Error("Reviewed distinct gauges, +X weld-normal path, explicit curve and coherent solver receipt required.");
 const map=new Map(h.base.targetNodes.map(n=>[n.id,n.positionM])),z=h.base.targetNodes[0].positionM[2];
 if(h.base.targetNodes.some(n=>Math.abs(n.positionM[2]-z)>1e-9*t)||Math.abs(s.toePositionM[2]-z)>1e-9*t)throw Error("Only an explicitly planar +Z shell midsurface is qualified for this gauge projection; curved shell requires its own local-frame validation.");
 for(const f of h.base.targetFaces){const p=f.nodes.map(id=>map.get(id)!);const area=p.reduce((a,q,i)=>a+q[0]*p[(i+1)%4][1]-q[1]*p[(i+1)%4][0],0);if(!(area>0))throw Error("Consistent +Z orientation required.");}
 const positions=s.gaugeNodeIds.map(id=>map.get(id)),ix=s.gaugeNodeIds.map(id=>r.settings.gaugeNodeIds.indexOf(id));
 if(positions.some(p=>!p)||ix.some(i=>i<0))throw Error("Gauge identities must be exact solved nodes.");
 let distances:[number,number]|undefined;
 const toeHistory=r.points.map((p,i)=>{
  if(!Number.isFinite(p.time_from_first_s)||Math.abs(p.time_from_first_s-i*r.sourceDtS/r.settings.substeps)>1e-9*Math.max(1,p.time_from_first_s)||!Number.isFinite(p.relative_equation_residual)||p.relative_equation_residual>1e-6)throw Error("Complete ordered converged response record required.");
  const tensors=s.surface==="TOP"?p.gauge_top_pa:p.gauge_bottom_pa;
  const g=extrapolateSignedWeldGauge({sourceId:h.frames[0].sourceId,meshId:h.base.targetMeshId,loadCaseId:"coherent-history",frameId:"Global XY plane +Z",weldLineId:s.weldEvidenceRef,evidenceRef:s.weldEvidenceRef,methodBasis:"Explicit planar signed t1, synthetic ideal weld-line control",reviewConfirmed:true,wallThicknessM:t,toePositionM:s.toePositionM,onSurfacePathDirection:s.pathDirection,surfaceNormal:[0,0,1],surface:s.surface,gauges:ix.map((j,k)=>{const a=tensors[j];if(!Array.isArray(a)||a.length!==3||!a.every(Number.isFinite))throw Error("Missing signed gauge tensor.");return {positionM:positions[k]!,stressPa:[a[0],a[1],0,a[2],0,0]}}) as Parameters<typeof extrapolateSignedWeldGauge>[0]["gauges"]});
  distances=g.distancesM;return {timeS:p.time_from_first_s+h.frames[0].timeS,stressMpa:g.signedToePa/1e6};
 });
 const fatigue=evaluateReviewableFatigue({hotspotId:s.weldEvidenceRef,signedStressDefinition:"Planar global +X signed structural gauge extrapolation",curveSourceId:s.curveSourceId,referenceRangeMpa:s.referenceRangeMpa,referenceCycles:s.referenceCycles,slope:s.slope,nonOverlappingEventsConfirmed:true,blocks:[{sourceId:h.historyEvidenceRef,repetitions:1,samples:toeHistory}]});
 return {method:"SIGNED_T1_LINEAR_GAUGE_TOE_RAINFLOW_MINER",status:"HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION",source:r,settings:s,gaugeDistancesM:distances!,toeHistory,fatigue};
}
