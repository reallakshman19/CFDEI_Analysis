import type { PipingNetworkSpec,PipingSegmentSpec } from "./pipingContracts";
import type { RawPipeSourceRecord } from "./pipeStressSourceEvidence";
import type { Vec3 } from "./math3d";
import {getCiiRigidEvidence,isCiiRigid,type CiiRigidEvidence} from "./pipeStressCiiRigid";
import {reviewSourceFittings,type SourceFittingGeometry} from "./pipeStressGeometryReview";
export interface TwoPortReview {
 segmentId:string;componentId:string;kind:"rigid"|"taper";label:string;geometryEligible:boolean;reasons:string[];
 ciiRigid?:CiiRigidEvidence; sourceDryMassKg?:number;sourceCogM?:Vec3;sourcePressurePa?:number;inletOdMm?:number;inletWallMm?:number;outletOdMm?:number;outletWallMm?:number;
}
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"?v as Record<string,unknown>:{};
const num=(v:unknown):number|undefined=>typeof v==="number"&&Number.isFinite(v)?v:typeof v==="string"&&v.trim()&&Number.isFinite(Number(v))?Number(v):undefined;
const near=(a:Vec3,b:Vec3)=>Math.hypot(...a.map((x,i)=>x-b[i]))<1e-8;
/** Match actual physical port IDs and coordinates, never by component labels or proximity alone. */
export function reviewTwoPortFittings(net:PipingNetworkSpec,explicitColdReference=false):TwoPortReview[]{
 const src=net.structuralSource, byComponent=new Map<string,PipingSegmentSpec[]>();
 for(const s of net.segments)if(s.sourceBinding){const a=byComponent.get(s.sourceBinding.componentId)??[];a.push(s);byComponent.set(s.sourceBinding.componentId,a);}
 const comps=new Map((src?.components??[]).map(c=>[String(c.id),c])),anchors=new Map((src?.anchors??[]).map(a=>[String(a.id),a])),nodes=new Map(net.nodes.map(n=>[n.id,n])),geometry=new Map((src?reviewSourceFittings(src):[]).map(g=>[g.componentId,g]));
 const ports=new Map((src?.ports??[]).map(p=>[String(p.id),p])),portsByAnchor=new Map<string,RawPipeSourceRecord[]>();
 for(const p of src?.ports??[]){const key=JSON.stringify([p.componentId,p.anchorId]);const v=portsByAnchor.get(key)??[];v.push(p);portsByAnchor.set(key,v);}
 const mScale=({MM:.001,CM:.01,M:1,IN:.0254} as Record<string,number>)[String(src?.units.coordinates??"").toUpperCase()];
 const toWorld=(xyz:Vec3):Vec3|null=>src?.axes.storedUp==="+Z"?[xyz[0],xyz[2],-xyz[1]]:src?.axes.storedUp==="+Y"?xyz:null;
 const point=(a:RawPipeSourceRecord|undefined):Vec3|null=>{const p=obj(a?.point),xyz=[num(p.x),num(p.y),num(p.z)];return mScale!==undefined&&xyz.every(x=>x!==undefined)?toWorld(xyz.map(x=>x!*mScale) as Vec3):null;};
 const exact=(s:PipingSegmentSpec,g:SourceFittingGeometry|undefined,c:RawPipeSourceRecord|undefined,reason:string[])=>{
  if(!s.sourceBinding||!c||(!g&&!isCiiRigid(c))||byComponent.get(s.sourceBinding.componentId)?.length!==1){reason.push("Source component is not one exact two-port physical segment.");return false;}
  const a=anchors.get(s.sourceBinding.startAnchorId),b=anchors.get(s.sourceBinding.endAnchorId),x=point(a),y=point(b),n1=nodes.get(s.startNodeId),n2=nodes.get(s.endNodeId);
  if(!a||!b||a.componentId!==c.id||b.componentId!==c.id||!["EP1","EP2"].includes(String(a.role))||!["EP1","EP2"].includes(String(b.role))||a.role===b.role||!x||!y||!n1||!n2||!n1.sourceAnchorIds?.includes(String(a.id))||!n2.sourceAnchorIds?.includes(String(b.id))||!near(x,n1.positionM)||!near(y,n2.positionM)||Math.hypot(...x.map((v,i)=>v-y[i]))<1e-9){reason.push("Source endpoint IDs, roles or coordinates do not close exactly.");return false;}
  for(const [anchor,node] of [[a,n1],[b,n2]] as const){
    const pp=portsByAnchor.get(JSON.stringify([c.id,anchor.id]))??[];
    if(pp.length!==1){reason.push("Source physical endpoint requires one explicit named port.");return false;}
    const p=pp[0],peer=ports.get(String(p.connectsTo??""));
    if(p.connectsTo&&!(isCiiRigid(c)&&p.connectsTo==="ENDPOINT")){
      const peerA=anchors.get(String(peer?.anchorId)),p1=point(anchor),p2=point(peerA);
      if(!peer||peer.connectsTo!==p.id||!p1||!p2||!near(p1,p2)||!node.sourceAnchorIds?.includes(String(peer.anchorId))){reason.push("Source reciprocal two-port link is missing or inconsistent.");return false;}
    }else if(net.segments.filter(q=>q.startNodeId===node.id||q.endNodeId===node.id).length!==1){reason.push("Source port has no reciprocal connection but graphical node is shared.");return false;}
  }
  return a.role==="EP1";
 };
 return net.segments.flatMap(s=>{
  const c=comps.get(s.sourceBinding?.componentId??""),g=geometry.get(s.sourceBinding?.componentId??""),type=String(c?.normalizedType??c?.type??s.componentClass??"").toUpperCase();
  const rawCiiRigid=isCiiRigid(c);
  const kind=rawCiiRigid?"rigid":type==="REDUCER"?"taper":(["FLANGE","GASKET","VALVE","RIGID"].includes(type)?"rigid":null);
  if(!kind)return [];
  const reason:string[]=[],result:TwoPortReview={segmentId:s.id,componentId:s.sourceBinding?.componentId??s.id,kind,label:s.label,geometryEligible:false,reasons:reason};
  if(src){const forward=exact(s,g,c,reason);if(reason.length)return [result];
   if(kind==="taper"){
    const raw=obj(c?.rawAttributes),subtype=String(raw.SUBTYPE??raw.subtype??"").toUpperCase();
    if(subtype!=="CONCENTRIC")reason.push("Only explicit concentric reducer geometry is qualified.");
    reason.push(...(g?.geometryIssues??["Missing fitting geometry evidence."]));
    if(g){result.inletOdMm=forward?g.startOdMm:g.endOdMm;result.inletWallMm=forward?g.startWallMm:g.endWallMm;result.outletOdMm=forward?g.endOdMm:g.startOdMm;result.outletWallMm=forward?g.endWallMm:g.startWallMm;}
   }else{
    result.sourceDryMassKg=g?.dryMassKg;
    if(rawCiiRigid){const v=getCiiRigidEvidence(net,s,c!);if("reason" in v)reason.push(v.reason);else{result.ciiRigid=v;result.sourceDryMassKg=v.massKg;}}
    const raw=obj(c?.rawAttributes),a=[num(raw["COG-X-MM"]),num(raw["COG-Y-MM"]),num(raw["COG-Z-MM"])];
    if(a.every(v=>v!==undefined))result.sourceCogM=toWorld(a.map(v=>v!/1000) as Vec3)??undefined;
    reason.push(...(g?.geometryIssues??[]).filter(x=>!x.includes("COG/inertia")&&!x.includes("dry body mass")));
   }
   result.sourcePressurePa=src.operatingEvidence[result.componentId]?.pressure1Pa;
   if(!explicitColdReference&&result.sourcePressurePa!==undefined&&result.sourcePressurePa!==0)reason.push("Original source has nonzero pressure; pressure thrust ownership remains HOLD.");
  }else if(kind==="taper")reason.push("Authored reducer outlet geometry not yet reviewed from source.");
  else{
   const a=nodes.get(s.startNodeId),b=nodes.get(s.endNodeId);if(!a||!b||Math.hypot(...a.positionM.map((x,i)=>x-b.positionM[i]))<1e-9)reason.push("Authored rigid body physical ports must be distinct.");
  }
  result.geometryEligible=reason.length===0;
  return [result];
 });
}
