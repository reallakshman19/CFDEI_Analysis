import type { PipingNetworkSpec,PipingSegmentSpec } from "./pipingContracts";
import type {RawPipeSourceRecord} from "./pipeStressSourceEvidence";
import type {Vec3} from "./math3d";
import {reviewSourceFittings} from "./pipeStressGeometryReview";
export interface TeeProjectionProposal {id:string;componentId:string;centerNodeId:string;branchCenterNodeId:string;branchSegmentId:string;runSegmentIds:[string,string];axis:Vec3;planeNormal:Vec3;runOdMm:number;runWallMm:number;branchOdMm:number;branchWallMm:number;sourcePressurePa?:number;}
export interface TeeProjectionResult {network:PipingNetworkSpec;proposals:TeeProjectionProposal[];applied:TeeProjectionProposal[];rejectedIds:string[];}
const raw=(v:unknown):RawPipeSourceRecord=>v&&typeof v==="object"?v as RawPipeSourceRecord:{};
const num=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:undefined;
const d=(a:Vec3,b:Vec3)=>a.map((v,i)=>v-b[i]) as Vec3;
const mag=(v:Vec3)=>Math.hypot(...v),unit=(v:Vec3)=>v.map(x=>x/mag(v)) as Vec3;
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const near=(a:Vec3,b:Vec3)=>mag(d(a,b))<1e-8;
const good=(od:number|undefined,wall:number|undefined)=>od!==undefined&&wall!==undefined&&od>2*wall&&wall>0;
/** Source-exact tee leg projection; a coincident branch center gets an explicit reviewed junction, never a rigid surrogate. */
export function projectReviewedTees(network:PipingNetworkSpec,selected:readonly string[]=[]):TeeProjectionResult{
 const src=network.structuralSource,proposals:TeeProjectionProposal[]=[];
 if(!src)return{network,proposals,applied:[],rejectedIds:[...selected]};
 const nodes=new Map(network.nodes.map(n=>[n.id,n])),anchors=new Map(src.anchors.map(a=>[String(a.id),a])),byComp=new Map<string,PipingSegmentSpec[]>(),incidence=new Map<string,PipingSegmentSpec[]>();
 for(const s of network.segments){if(s.sourceBinding){const l=byComp.get(s.sourceBinding.componentId)??[];l.push(s);byComp.set(s.sourceBinding.componentId,l);}for(const id of [s.startNodeId,s.endNodeId]){const l=incidence.get(id)??[];l.push(s);incidence.set(id,l);}}
 const scale=({MM:.001,CM:.01,M:1,IN:.0254} as Record<string,number>)[String(src.units.coordinates??"").toUpperCase()];
 const point=(a:RawPipeSourceRecord|undefined):Vec3|null=>{const p=raw(a?.point),v=[num(p.x),num(p.y),num(p.z)];if(scale===undefined||v.some(x=>x===undefined))return null;const [x,y,z]=v.map(x=>x!*scale);return src.axes.storedUp==="+Y"?[x,y,z]:src.axes.storedUp==="+Z"?[x,z,-y]:null;};
 const shapes=reviewSourceFittings(src),ports=new Map(src.ports.map(p=>[String(p.id),p]));
 const portsByAnchor=new Map<string,RawPipeSourceRecord[]>();for(const p of src.ports){const k=JSON.stringify([p.componentId,p.anchorId]),a=portsByAnchor.get(k)??[];a.push(p);portsByAnchor.set(k,a);}
 for(const g of shapes.filter(q=>q.componentKind==="TEE")){
   if(g.geometryIssues.length||!good(g.startOdMm,g.startWallMm)||!good(g.branchOdMm,g.branchWallMm))continue;
   const legs=byComp.get(g.componentId)??[];if(legs.length!==3)continue;
   const byRole=new Map<string,PipingSegmentSpec>();let valid=true;
   for(const s of legs){
     const a=anchors.get(s.sourceBinding!.startAnchorId),b=anchors.get(s.sourceBinding!.endAnchorId),p=point(a),q=point(b),u=nodes.get(s.startNodeId),v=nodes.get(s.endNodeId),role=String(b?.role);
     if(a?.componentId!==g.componentId||b?.componentId!==g.componentId||a?.role!=="CP"||!["EP1","EP2","BP"].includes(role)||byRole.has(role)||!p||!q||!u||!v||!u.sourceAnchorIds?.includes(String(a.id))||!v.sourceAnchorIds?.includes(String(b.id))||!near(p,u.positionM)||!near(q,v.positionM)||mag(d(p,q))<1e-8){valid=false;break;}
     const candidates=portsByAnchor.get(JSON.stringify([g.componentId,b.id]))??[];if(candidates.length!==1){valid=false;break;}
     const port=candidates[0],peer=ports.get(String(port.connectsTo??""));
     if(port.connectsTo){const peerPoint=point(anchors.get(String(peer?.anchorId)));if(!peer||peer.connectsTo!==port.id||!peerPoint||!near(peerPoint,q)||!v.sourceAnchorIds?.includes(String(peer.anchorId))){valid=false;break;}}
     else if(incidence.get(v.id)?.length!==1){valid=false;break;}
     byRole.set(role,s);
   }
   if(!valid||byRole.size!==3)continue;
   const a=byRole.get("EP1")!,b=byRole.get("EP2")!,branch=byRole.get("BP")!,cp=nodes.get(a.startNodeId)!;
   if(b.startNodeId!==cp.id||branch.startNodeId!==cp.id||incidence.get(cp.id)?.length!==3||cp.supports?.length||cp.componentGraphic||cp.sbc||cp.thermowell||cp.acousticSource||cp.deadLeg)continue;
   const run1=unit(d(nodes.get(a.endNodeId)!.positionM,cp.positionM)),run2=unit(d(nodes.get(b.endNodeId)!.positionM,cp.positionM)),axis=unit(d(nodes.get(branch.endNodeId)!.positionM,cp.positionM)),normal=cross(run2,axis);
   if(mag(run1.map((v,i)=>v+run2[i]) as Vec3)>1e-8||mag(normal)<1e-8||Math.abs(run2.reduce((s,x,i)=>s+x*axis[i],0))>1e-8)continue;
   const branchCenterNodeId="tee-projection:"+g.componentId+":branch-center";
   if(nodes.has(branchCenterNodeId))continue;
   proposals.push({id:"tee-projection:"+g.componentId,componentId:g.componentId,centerNodeId:cp.id,branchCenterNodeId,branchSegmentId:branch.id,runSegmentIds:[a.id,b.id],axis,planeNormal:unit(normal),runOdMm:g.startOdMm!,runWallMm:g.startWallMm!,branchOdMm:g.branchOdMm!,branchWallMm:g.branchWallMm!,sourcePressurePa:src.operatingEvidence[g.componentId]?.pressure1Pa});
 }
 const allowed=new Map(proposals.map(p=>[p.id,p])),rejectedIds=selected.filter(id=>!allowed.has(id));
 if(rejectedIds.length)return{network,proposals,applied:[],rejectedIds};
 const applied=[...new Set(selected)].map(id=>allowed.get(id)!);let newNodes=[...network.nodes],newSegs=[...network.segments];
 for(const p of applied){
   const center=newNodes.find(n=>n.id===p.centerNodeId)!;
   newNodes=newNodes.map(n=>n.id===center.id?{...n,kind:"free"}:n);
   newNodes.push({id:p.branchCenterNodeId,label:p.componentId+" branch center",kind:"free",positionM:[...center.positionM],sourceAnchorIds:center.sourceAnchorIds?.slice()});
   newSegs=newSegs.map(s=>s.id===p.branchSegmentId?{...s,startNodeId:p.branchCenterNodeId,outerDiameterMm:p.branchOdMm,wallThicknessMm:p.branchWallMm,componentClass:"PIPE"}:p.runSegmentIds.includes(s.id)?{...s,outerDiameterMm:p.runOdMm,wallThicknessMm:p.runWallMm,componentClass:"PIPE"}:s);
 }
 return{network:{...network,nodes:newNodes,segments:newSegs},proposals,applied,rejectedIds:[]};
}
