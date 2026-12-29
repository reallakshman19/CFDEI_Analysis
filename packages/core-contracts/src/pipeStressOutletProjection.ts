import type {PipingNetworkSpec,PipingSegmentSpec} from "./pipingContracts";
import type {RawPipeSourceRecord} from "./pipeStressSourceEvidence";
import type {Vec3} from "./math3d";
import {reviewSourceFittings} from "./pipeStressGeometryReview";
export interface OutletProjectionProposal{
 id:string;componentId:string;hostNodeId:string;outletRootNodeId:string;outletFaceNodeId:string;shellNodeId:string;rootM:Vec3;faceM:Vec3;outletSegmentId:string;hostSegmentId:string;stationMm:number;
 shellRadiusM:number;neckLengthM:number;neckOdMm:number;neckWallMm:number;axis:Vec3;planeNormal:Vec3;sourcePressurePa?:number;
}
export interface OutletProjectionResult{network:PipingNetworkSpec;proposals:OutletProjectionProposal[];applied:OutletProjectionProposal[];rejectedIds:string[];}
const obj=(v:unknown):RawPipeSourceRecord=>v&&typeof v==="object"?v as RawPipeSourceRecord:{};
const num=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:undefined;
const sub=(a:Vec3,b:Vec3)=>a.map((x,i)=>x-b[i]) as Vec3,mag=(a:Vec3)=>Math.hypot(...a),near=(a:Vec3,b:Vec3)=>mag(sub(a,b))<1e-8;
const displayMatches=(a:Vec3,b:Vec3)=>near(a,b)||a.every((v,i)=>v===Number(b[i].toFixed(4)));
const unit=(a:Vec3)=>a.map(x=>x/mag(a)) as Vec3;
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
/** Explicit host station + radial root, no proximity join, original source preserved. */
export function projectReviewedOutlets(net:PipingNetworkSpec,selected:readonly string[]=[]):OutletProjectionResult{
 const s=net.structuralSource,proposals:OutletProjectionProposal[]=[];if(!s)return{network:net,proposals,applied:[],rejectedIds:[...selected]};
 const nodes=new Map(net.nodes.map(n=>[n.id,n])),anchors=new Map(s.anchors.map(a=>[String(a.id),a])),comps=new Map(s.components.map(a=>[String(a.id),a])),ports=new Map(s.ports.map(p=>[String(p.id),p]));
 const hostById=new Map<string,PipingSegmentSpec[]>(),compById=new Map<string,PipingSegmentSpec[]>();
 for(const m of net.segments)if(m.sourceBinding){for(const [k,map] of [[m.sourceBinding.segmentId,hostById],[m.sourceBinding.componentId,compById]] as const){const a=map.get(k)??[];a.push(m);map.set(k,a);}}
 const scale=({MM:.001,CM:.01,M:1,IN:.0254} as Record<string,number>)[String(s.units.coordinates??"").toUpperCase()];
 const point=(v:unknown,k:number):Vec3|null=>{const p=obj(v),xyz=[num(p.x),num(p.y),num(p.z)];if(!Number.isFinite(k)||xyz.some(x=>x===undefined))return null;const[x,y,z]=xyz.map(v=>v!*k);return s.axes.storedUp==="+Z"?[x,z,-y]:s.axes.storedUp==="+Y"?[x,y,z]:null;};
 for(const g of reviewSourceFittings(s).filter(g=>g.componentKind==="OLET")){
   if(g.geometryIssues.length||!g.branchOdMm||!g.branchWallMm||g.branchOdMm<=2*g.branchWallMm)continue;
   const comp=comps.get(g.componentId),der=obj(comp?.derived),h=obj(der.engineeringOutletHost),geom=obj(der.engineeringGeometry),physical=obj(geom.equipmentJoint);
   if(h.confidence!=="EXPLICIT_ENGINEERING"||h.kind!=="MIDSPAN_RADIAL_OUTLET")continue;
   const station=num(h.stationMm),center=point(h.centerlinePointMm,0.001),a=anchors.get(String(h.rootAnchorId)),b=anchors.get(String(h.outletFaceAnchorId)),root=point(a?.point,scale),face=point(b?.point,scale),shellRadius=num(physical.shellRadiusMm),hostA=point(anchors.get(String(h.hostStartAnchorId))?.point,scale),hostB=point(anchors.get(String(h.hostEndAnchorId))?.point,scale);
   if(station===undefined||!center||!root||!face||!hostA||!hostB||shellRadius===undefined||Math.abs(mag(sub(root,center))-shellRadius/1000)>1e-8)continue;
   const m=(compById.get(g.componentId)??[]);if(m.length!==1)continue;
   const out=m[0],rootNode=nodes.get(out.startNodeId),faceNode=nodes.get(out.endNodeId);
   if(out.sourceBinding?.startAnchorId!==a?.id||out.sourceBinding?.endAnchorId!==b?.id||!rootNode||!faceNode||!rootNode.sourceAnchorIds?.includes(String(a?.id))||!faceNode.sourceAnchorIds?.includes(String(b?.id))||!displayMatches(rootNode.positionM,root)||!displayMatches(faceNode.positionM,face)||faceNode.supports?.length||rootNode.sourceAnchorIds.some(id=>{const p=point(anchors.get(id)?.point,scale);return !p||!near(p,root);})||faceNode.sourceAnchorIds.some(id=>{const p=point(anchors.get(id)?.point,scale);return !p||!near(p,face);}))continue;
   if(net.segments.filter(x=>x.startNodeId===rootNode.id||x.endNodeId===rootNode.id).length!==1||rootNode.supports?.length)continue;
   const facePort=s.ports.filter(p=>p.componentId===g.componentId&&p.anchorId===b?.id&&p.role==="OLET_BRANCH_OUT");if(facePort.length!==1)continue;
   const peer=ports.get(String(facePort[0].connectsTo)),peerPoint=point(anchors.get(String(peer?.anchorId))?.point,scale);
   if(!peer||peer.connectsTo!==facePort[0].id||!peerPoint||!near(peerPoint,face)||!faceNode.sourceAnchorIds?.includes(String(peer.anchorId)))continue;
   const host=(hostById.get(String(h.hostSegmentId))??[]).filter(q=>q.sourceBinding?.componentId===h.hostComponentId);
   const before=host.filter(q=>Math.abs((q.sourceBinding?.endStationMm??Infinity)-station)<1e-6),after=host.filter(q=>Math.abs((q.sourceBinding?.startStationMm??Infinity)-station)<1e-6);
   if(before.length!==1||after.length!==1||before[0].endNodeId!==after[0].startNodeId)continue;
   const hostNode=nodes.get(before[0].endNodeId);if(!hostNode||!near(hostNode.positionM,center))continue;
   const radial=unit(sub(root,center)),axis=unit(sub(face,root)),hostAxis=unit(sub(hostB,hostA)),normal=cross(hostAxis,axis);
   if(mag(sub(radial,axis))>1e-8||mag(normal)<1e-8||Math.abs(hostAxis.reduce((v,x,i)=>v+x*axis[i],0))>1e-8)continue;
   const shellNodeId="outlet-projection:"+g.componentId+":shell-side";if(nodes.has(shellNodeId))continue;
   proposals.push({id:"outlet-projection:"+g.componentId,componentId:g.componentId,hostNodeId:hostNode.id,outletRootNodeId:rootNode.id,outletFaceNodeId:faceNode.id,rootM:root,faceM:face,shellNodeId,outletSegmentId:out.id,hostSegmentId:String(h.hostSegmentId),stationMm:station,shellRadiusM:shellRadius/1000,neckLengthM:mag(sub(face,root)),neckOdMm:g.branchOdMm,neckWallMm:g.branchWallMm,axis,planeNormal:unit(normal),sourcePressurePa:s.operatingEvidence[g.componentId]?.pressure1Pa});
 }
 const allowed=new Map(proposals.map(p=>[p.id,p])),rejectedIds=selected.filter(id=>!allowed.has(id));
 if(rejectedIds.length)return{network:net,proposals,applied:[],rejectedIds};
 const applied=[...new Set(selected)].map(id=>allowed.get(id)!);let newNodes=[...net.nodes],newSegments=[...net.segments];
 for(const p of applied){
  // Graphical coordinates are explicitly rounded to 0.1mm by the importer.
  // Exact source anchor IDs and raw-coordinate equality established above.
  // Restore only reviewed structural endpoints; preserve the original drawing.
  newNodes=newNodes.map(n=>n.id===p.outletRootNodeId?{...n,positionM:[...p.rootM],kind:n.kind==="tee"?"free":n.kind}:n.id===p.outletFaceNodeId?{...n,positionM:[...p.faceM],kind:n.kind==="tee"?"free":n.kind}:n.id===p.hostNodeId&&n.kind==="tee"&&n.weldType==="weldolet"?{...n,kind:"free"}:n);
  newNodes.push({id:p.shellNodeId,label:p.componentId+" shell-side physical station",kind:"free",positionM:[...p.rootM]});
  newSegments=newSegments.map(m=>m.id===p.outletSegmentId?{...m,componentClass:"PIPE",outerDiameterMm:p.neckOdMm,wallThicknessMm:p.neckWallMm}:m);
 }
 return{network:{...net,nodes:newNodes,segments:newSegments},proposals,applied,rejectedIds:[]};
}
