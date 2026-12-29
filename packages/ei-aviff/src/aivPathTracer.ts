import type { AivNetworkPathRow, PipingNetworkSpec } from "@g3d/core-contracts";
import {computeAivAllowablePwlDb,computeAivLofFromMargin} from "./aivScreening";
import {diagnoseAivTransport} from "./aivTransport";
import {classifyLofBand} from "./fitScreening";
import {resolveNodeHostSegment} from "./fivSbcScreening";
export function traceAivNetworkPaths(spec:PipingNetworkSpec):AivNetworkPathRow[] {
  const transport=diagnoseAivTransport(spec), rows:AivNetworkPathRow[]=[];
  for(const [sourceId,best] of transport.routes){
    const src=spec.nodes.find(n=>n.id===sourceId)!;const power=transport.sources.get(sourceId)!.powerDb!;
    for(const target of spec.nodes){const hit=best.get(target.id);if(!hit)continue;
      const incident=spec.segments.filter(s=>s.startNodeId===target.id||s.endNodeId===target.id);
      const header=resolveNodeHostSegment(incident,target.acousticSource?.hostSegmentId??target.deadLeg?.hostSegmentId??target.sbc?.hostSegmentId);
      if(!header||header.wallThicknessMm<=0||header.outerDiameterMm<=2*header.wallThicknessMm)continue;
      const lim=computeAivAllowablePwlDb(header.outerDiameterMm,header.wallThicknessMm,target.weldType??"unreinforced_stub",target.branchOdMm??target.sbc?.branchOdMm);
      const arriving=Number(hit.db.toFixed(2));const risk=computeAivLofFromMargin(hit.db,lim);
      rows.push({sourceNodeId:src.id,sourceLabel:src.label,targetNodeId:target.id,targetLabel:target.label,hops:hit.hops,pathLengthM:Number(hit.distM.toFixed(2)),lOverD:Number(hit.lOverD.toFixed(1)),sourcePwlDb:Number(power.toFixed(2)),arrivingPwlDb:arriving,limitDb:lim,marginDb:Number((hit.db-lim).toFixed(2)),aivLof:risk,band:classifyLofBand(risk)});
    }
  }
  return rows.sort((a,b)=>b.aivLof-a.aivLof||a.targetNodeId.localeCompare(b.targetNodeId));
}
