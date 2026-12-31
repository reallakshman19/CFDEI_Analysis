import type { PipingNetworkSpec, PipingSegmentSpec, PipingNodeSpec } from "./pipingContracts";
import type { Vec3 } from "./math3d";
import { reviewSourceArcs, type SourceArcGeometry } from "./pipeStressGeometryReview";

export interface ArcProjectionProposal {
  id:string; geometry:SourceArcGeometry; cornerNodeId:string; prevSegmentId:string; nextSegmentId:string; arcSegmentId:string;
  inletNodeId:string; outletNodeId:string; outerDiameterMm:number; wallThicknessMm:number;
}
export interface ArcProjectionResult{
  network:PipingNetworkSpec;proposals:ArcProjectionProposal[];applied:ArcProjectionProposal[];rejectedIds:string[];
}
const same=(a:Vec3,b:Vec3)=>Math.hypot(...a.map((x,i)=>x-b[i]))<1e-8;
/** Source-backed geometry projection, separate from original display graph. User selects exact eligible IDs. */
export function projectReviewedArcs(network:PipingNetworkSpec,selected:readonly string[]=[]):ArcProjectionResult{
 const source=network.structuralSource,proposals:ArcProjectionProposal[]=[];
 if(!source)return {network,proposals,applied:[],rejectedIds:[...selected]};
 const nodes=new Map(network.nodes.map(n=>[n.id,n]));
 const incidence=new Map<string,PipingSegmentSpec[]>();
 for(const s of network.segments)for(const id of [s.startNodeId,s.endNodeId]){const list=incidence.get(id)??[];list.push(s);incidence.set(id,list);}
 const byComponent=new Map<string,PipingSegmentSpec[]>();
 for(const s of network.segments)if(s.sourceBinding){const list=byComponent.get(s.sourceBinding.componentId)??[];list.push(s);byComponent.set(s.sourceBinding.componentId,list);}
 for(const g of reviewSourceArcs(source).arcs){
   const prev=(byComponent.get(g.previousComponentId)??[]).filter(s=>nodes.has(s.endNodeId)&&same(nodes.get(s.endNodeId)!.positionM,g.cornerM));
   const next=(byComponent.get(g.nextComponentId)??[]).filter(s=>nodes.has(s.startNodeId)&&same(nodes.get(s.startNodeId)!.positionM,g.cornerM));
   if(prev.length!==1||next.length!==1||prev[0].endNodeId!==next[0].startNodeId)continue;
   const a=prev[0],b=next[0],corner=nodes.get(a.endNodeId)!;
   if(incidence.get(corner.id)?.length!==2||corner.supports?.length||corner.acousticSource||corner.sbc||corner.deadLeg||corner.thermowell||corner.componentGraphic)continue;
   if(!corner.sourceAnchorIds?.includes(g.sourceAnchorIds[1]))continue;
   const x=source.operatingEvidence[g.previousComponentId],y=source.operatingEvidence[g.nextComponentId];
   if(!x||!y||!(x.outerDiameterMm&&x.wallThicknessMm)||x.outerDiameterMm!==y.outerDiameterMm||x.wallThicknessMm!==y.wallThicknessMm||a.outerDiameterMm!==x.outerDiameterMm||b.outerDiameterMm!==y.outerDiameterMm||a.wallThicknessMm!==x.wallThicknessMm||b.wallThicknessMm!==y.wallThicknessMm)continue;
   const end=a.sourceBinding?.endStationMm,begin=b.sourceBinding?.startStationMm;
   if(end===undefined||begin===undefined||!(end-g.previousTrimM*1000>(a.sourceBinding?.startStationMm??Infinity))||!(begin+g.nextTrimM*1000<(b.sourceBinding?.endStationMm??-Infinity)))continue;
   const id="arc-projection:"+g.componentId,inletNodeId=id+":EP1",outletNodeId=id+":EP2",arcSegmentId=id+":member";
   if(nodes.has(inletNodeId)||nodes.has(outletNodeId)||network.segments.some(s=>s.id===arcSegmentId))continue;
   proposals.push({id,geometry:g,cornerNodeId:corner.id,prevSegmentId:a.id,nextSegmentId:b.id,arcSegmentId,inletNodeId,outletNodeId,outerDiameterMm:x.outerDiameterMm,wallThicknessMm:x.wallThicknessMm});
 }
 const allowed=new Map(proposals.map(p=>[p.id,p])),rejectedIds=selected.filter(id=>!allowed.has(id));
 if(rejectedIds.length)return {network,proposals,applied:[],rejectedIds};
 let workingNodes=[...network.nodes],workingSegments=[...network.segments];
 const applied=[...new Set(selected)].map(id=>allowed.get(id)!);
 for(const p of applied){
   const g=p.geometry,a=workingSegments.find(s=>s.id===p.prevSegmentId)!,b=workingSegments.find(s=>s.id===p.nextSegmentId)!;
   const host=(id:string,point:Vec3,anchor:string):PipingNodeSpec=>({id,label:id,kind:"free",positionM:point,sourceAnchorIds:[anchor]});
   const updatedA={...a,endNodeId:p.inletNodeId,sourceBinding:{...a.sourceBinding!,endStationMm:a.sourceBinding!.endStationMm!-g.previousTrimM*1000}};
   const updatedB={...b,startNodeId:p.outletNodeId,sourceBinding:{...b.sourceBinding!,startStationMm:b.sourceBinding!.startStationMm!+g.nextTrimM*1000}};
   if(updatedA.sourceBinding.endStationMm!<=updatedA.sourceBinding.startStationMm!||updatedB.sourceBinding.startStationMm!>=updatedB.sourceBinding.endStationMm!)return {network,proposals,applied:[],rejectedIds:[p.id]};
   workingNodes=workingNodes.filter(n=>n.id!==p.cornerNodeId).concat(host(p.inletNodeId,g.startM,g.sourceAnchorIds[0]),host(p.outletNodeId,g.endM,g.sourceAnchorIds[2]));
   workingSegments=workingSegments.map(s=>s.id===a.id?updatedA:s.id===b.id?updatedB:s);
   workingSegments.push({...a,id:p.arcSegmentId,label:"Physical arc "+g.componentId,startNodeId:p.inletNodeId,endNodeId:p.outletNodeId,componentClass:"ELBOW",sourceBinding:{componentId:g.componentId,segmentId:p.arcSegmentId,startAnchorId:g.sourceAnchorIds[0],endAnchorId:g.sourceAnchorIds[2],startStationMm:0,endStationMm:g.arcLengthM*1000}});
 }
 return {network:{...network,nodes:workingNodes,segments:workingSegments},proposals,applied,rejectedIds};
}
