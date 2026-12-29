import type {PipingNetworkSpec} from "./pipingContracts";
import type {RawPipeSourceRecord} from "./pipeStressSourceEvidence";
import type {Vec3} from "./math3d";
export interface CiiIdentityProposal {id:string;nodeId:string;anchorIds:string[];stationIds:string[];exactM:Vec3;displayM:Vec3;maxCorrectionMm:number;diagnosticAnchorIds:string[];}
export interface CiiSectionProposal{id:string;segmentId:string;componentId:string;outerDiameterMm:number;wallThicknessMm:number;displayOdMm:number;displayWallMm:number;}
export interface CiiIdentityProjection {sectionProposals:CiiSectionProposal[];appliedSections:CiiSectionProposal[];network:PipingNetworkSpec;proposals:CiiIdentityProposal[];applied:CiiIdentityProposal[];rejectedIds:string[];held:Array<{nodeId:string;reason:string}>;}
const obj=(x:unknown):RawPipeSourceRecord=>x&&typeof x==="object"?x as RawPipeSourceRecord:{};
const near=(a:Vec3,b:Vec3)=>Math.hypot(...a.map((x,i)=>x-b[i]))<1e-9;
const displayMatches=(a:Vec3,b:Vec3)=>near(a,b)||a.every((x,i)=>x===Number(b[i].toFixed(4)));
/** Exact source-identity and reciprocal-port graph only. No tolerance join or remote reuse of station numbers. */
export function projectCiiIdentities(net:PipingNetworkSpec,selected:readonly string[]=[]):CiiIdentityProjection{
 const s=net.structuralSource,proposals:CiiIdentityProposal[]=[],held:CiiIdentityProjection["held"]=[];
 const sectionProposals:CiiSectionProposal[]=[];if(!s)return{network:net,proposals,applied:[],sectionProposals,appliedSections:[],rejectedIds:[...selected],held};
 const anchors=new Map(s.anchors.map(a=>[String(a.id),a])),comps=new Map(s.components.map(c=>[String(c.id),c])),ports=new Map(s.ports.map(p=>[String(p.id),p]));
 const k=({MM:.001,CM:.01,M:1,IN:.0254} as Record<string,number>)[String(s.units.coordinates??"").toUpperCase()];
 const point=(a:RawPipeSourceRecord|undefined):Vec3|null=>{const p=obj(a?.point);const x=[p.x,p.y,p.z];if(k===undefined||!x.every(v=>typeof v==="number"&&Number.isFinite(v)))return null;const [a0,a1,a2]=(x as number[]).map(v=>v*k);return s.axes.storedUp==="+Y"?[a0,a1,a2]:s.axes.storedUp==="+Z"?[a0,a2,-a1]:null;};
 const sourceId=(a:RawPipeSourceRecord)=>{const raw=obj(comps.get(String(a.componentId))?.rawAttributes);if(raw.SOURCE!=="cii-to-uxml")return null;const id=obj(a.meta).ciiStationId;return typeof id==="string"&&/^(?:tap:)?[1-9]\d*$/.test(id)?id:null;};
 const reciprocal=new Map<string,Set<string>>();for(const p of s.ports){const q=ports.get(String(p.connectsTo));if(!q||q.connectsTo!==p.id)continue;const a=String(p.anchorId),b=String(q.anchorId);const set=reciprocal.get(a)??new Set<string>();set.add(b);reciprocal.set(a,set);}
 const stationOwners=new Map<string,Set<string>>();
 for(const n of net.nodes)for(const id of n.sourceAnchorIds??[]){const a=anchors.get(id);if(!a)continue;const key=sourceId(a);if(key){const seen=stationOwners.get(key)??new Set<string>();seen.add(n.id);stationOwners.set(key,seen);}}
 const remoteStations=new Set([...stationOwners].filter(([,v])=>v.size>1).map(([k])=>k));
 const diagnosed=new Set((net.uxmlMeta?.diagnostics??[]).filter(d=>d.code==="STRUCTURAL_COINCIDENT_JOIN").map(d=>d.recordId));
 for(const n of net.nodes){
  const ids=n.sourceAnchorIds??[],rows=ids.map(id=>anchors.get(id));if(!ids.length||rows.some(a=>!a)||!rows.some(a=>obj(comps.get(String(a!.componentId))?.rawAttributes).SOURCE==="cii-to-uxml"))continue;
  const p=rows.map(point);if(p.some(x=>!x)){held.push({nodeId:n.id,reason:"Original source coordinates missing."});continue;}
  const exact=p[0]!;if(rows.some(a=>{const id=sourceId(a!);return id!==null&&remoteStations.has(id);})){held.push({nodeId:n.id,reason:"Original CII station number occurs at multiple structural locations; review rather than reconnect."});continue;}
  if(!p.every(v=>near(v!,exact))){held.push({nodeId:n.id,reason:"Source anchors have distinct coordinates; exact source selection required."});continue;}
  if(!displayMatches(n.positionM,exact)){held.push({nodeId:n.id,reason:"Display coordinates differ beyond known importer rounding; no source mutation."});continue;}
  const stations=rows.map(a=>sourceId(a!)),seen=new Set([ids[0]]),queue=[ids[0]];
  for(let i=0;i<queue.length;i++){const j=ids.indexOf(queue[i]);for(let q=0;q<ids.length;q++){if(seen.has(ids[q]))continue;if(stations[j]!==null&&stations[j]===stations[q]||reciprocal.get(queue[i])?.has(ids[q])){seen.add(ids[q]);queue.push(ids[q]);}}}
  if(seen.size!==ids.length){held.push({nodeId:n.id,reason:"Graphical join not proven by reciprocal original port or CII station ID."});continue;}
  const matched=ids.filter(id=>diagnosed.has(id)),diff=Math.hypot(...n.positionM.map((x,i)=>x-exact[i]))*1000;
  if(matched.length||diff>1e-8)proposals.push({id:"cii-identity:"+n.id,nodeId:n.id,anchorIds:ids,stationIds:[...new Set(stations.filter((v):v is string=>v!==null))],exactM:exact,displayM:n.positionM,maxCorrectionMm:diff,diagnosticAnchorIds:matched});
 }
 for(const m of net.segments){
  const c=comps.get(m.sourceBinding?.componentId??""),raw=obj(c?.rawAttributes),type=String(c?.normalizedType??c?.type??"").toUpperCase();if(raw.SOURCE!=="cii-to-uxml"||type!=="PIPE")continue;
  const e=s.operatingEvidence[String(c?.id)],od=e?.outerDiameterMm,wall=e?.wallThicknessMm;
  if(od===undefined||wall===undefined||!(od>2*wall&&wall>0)){held.push({nodeId:m.startNodeId,reason:"Original CII pipe annulus missing or invalid for "+m.id+"."});continue;}
  if(m.outerDiameterMm!==od&&m.outerDiameterMm!==Number(od.toFixed(2))||m.wallThicknessMm!==wall&&m.wallThicknessMm!==Number(wall.toFixed(2))){held.push({nodeId:m.startNodeId,reason:"Source CII pipe annulus differs beyond display rounding for "+m.id+"."});continue;}
  if(m.outerDiameterMm!==od||m.wallThicknessMm!==wall)sectionProposals.push({id:"cii-section:"+m.id,segmentId:m.id,componentId:String(c?.id),outerDiameterMm:od,wallThicknessMm:wall,displayOdMm:m.outerDiameterMm,displayWallMm:m.wallThicknessMm});
 }
 const allowed=new Map(proposals.map(p=>[p.id,p])),sectionAllowed=new Map(sectionProposals.map(p=>[p.id,p])),rejectedIds=selected.filter(id=>!allowed.has(id)&&!sectionAllowed.has(id));
 if(rejectedIds.length)return{network:net,proposals,applied:[],sectionProposals,appliedSections:[],rejectedIds,held};
 const applied=[...new Set(selected)].flatMap(id=>allowed.has(id)?[allowed.get(id)!]:[]),appliedSections=[...new Set(selected)].flatMap(id=>sectionAllowed.has(id)?[sectionAllowed.get(id)!]:[]),byNode=new Map(applied.map(p=>[p.nodeId,p])),bySegment=new Map(appliedSections.map(p=>[p.segmentId,p]));
 return{network:{...net,nodes:net.nodes.map(n=>byNode.has(n.id)?{...n,positionM:[...byNode.get(n.id)!.exactM]}:n),segments:net.segments.map(m=>bySegment.has(m.id)?{...m,outerDiameterMm:bySegment.get(m.id)!.outerDiameterMm,wallThicknessMm:bySegment.get(m.id)!.wallThicknessMm}:m)},proposals,applied,sectionProposals,appliedSections,rejectedIds:[],held};
}
