import type {PipingNetworkSpec, PipingSupportRecordSpec} from "@g3d/core-contracts";
import {canvasSourceProtected} from "./pipingCanvasActions";
import type {IsoActionResult} from "./isoDrawTypes";

export type RestraintPatch = Partial<Pick<PipingSupportRecordSpec,"axis"|"sign"|"gapMm"|"hostSegmentId">>
  & {stiffnessNmm?:number; springRateNPerMm?:number; coldLoadN?:number};

/** Update precisely one authored law, never recreate the record or erase its companion. */
export function editIsoRestraint(net:PipingNetworkSpec,nodeId:string,id:string,patch:RestraintPatch):IsoActionResult|null {
  if(canvasSourceProtected(net))return null;
  const node=net.nodes.find(n=>n.id===nodeId);
  const law=node?.supports?.find(s=>s.id===id);
  if(!node||!law)return null;
  const {stiffnessNmm,springRateNPerMm,coldLoadN,...fields}=patch;
  if([fields.gapMm,stiffnessNmm,springRateNPerMm,coldLoadN].some(v=>v!==undefined&&(!Number.isFinite(v)||v<0)))return null;
  if(fields.hostSegmentId&&!net.segments.some(s=>s.id===fields.hostSegmentId&&(s.startNodeId===nodeId||s.endNodeId===nodeId)))return null;
  if(law.localGuide&&(fields.axis!==undefined||fields.sign!==undefined||fields.hostSegmentId!==undefined))return null;
  if(stiffnessNmm!==undefined&&(!law.localGuide||stiffnessNmm<=0))return null;
  const next={...law,...fields};
  if(stiffnessNmm!==undefined&&law.localGuide)next.localGuide={...law.localGuide,stiffnessNmm};
  if(law.family==="SPRING_CAN"){
    if(springRateNPerMm!==undefined||coldLoadN!==undefined)next.sourceAttrs={...law.sourceAttrs,
      ...(springRateNPerMm!==undefined?{springRateNPerMm}:{}),...(coldLoadN!==undefined?{coldLoadN}:{})};
    const a=next.sourceAttrs;
    next.springResolved=typeof a?.springRateNPerMm==="number"&&typeof a?.coldLoadN==="number"&&!!next.axis&&!!next.sign;
  }
  if(JSON.stringify(next)===JSON.stringify(law))return null;
  return {net:{...net,nodes:net.nodes.map(n=>n.id===nodeId?{...n,supports:n.supports?.map(s=>s.id===id?next:s)}:n)},
    selection:{kind:"node",id:nodeId},activeNodeId:nodeId,label:"Edit restraint "+id};
}
