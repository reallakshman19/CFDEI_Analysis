import type { PipingNetworkSpec } from "./pipingContracts";

export interface VisualMarkerProposal {
  id: string; markerNodeId: string; markerLabel: string; sourceAnchorIds: string[];
  hostNodeId: string; sourceHostSegmentIds: string[]; restraintIds: string[];
}
export interface PipeStressTopologyProjection {
  network: PipingNetworkSpec; proposals: VisualMarkerProposal[]; excludedIds: string[]; rejectedIds: string[];
}
/** Explicitly distinguish a source support marker from a free physical pipe node.
 * No distance pairing, geometry movement, support removal or inferred connection.
 */
export function projectReviewedVisualMarkers(network:PipingNetworkSpec, selected:readonly string[]=[]):PipeStressTopologyProjection {
  const incident=new Map<string,typeof network.segments>();
  for(const s of network.segments) for(const id of [s.startNodeId,s.endNodeId]){
    const list=incident.get(id)??[];list.push(s);incident.set(id,list);
  }
  const byAnchor=new Map<string,Array<{hostNodeId:string;hostSegmentId:string;restraintId:string}>>();
  for(const n of network.nodes) for(const r of n.supports??[]){
    const anchorId=r.sourceAttrs?.sourceSupportAnchorId,station=r.sourceAttrs?.stationMm;
    if(typeof anchorId!=="string"||!anchorId||!r.hostSegmentId||typeof station!=="number"||!Number.isFinite(station))continue;
    const sourceHost=typeof r.sourceAttrs?.sourceHostSegmentId==="string"?r.sourceAttrs.sourceHostSegmentId:r.hostSegmentId;
    const actualHost=(incident.get(n.id)??[]).some(s=>{
      const b=s.sourceBinding;
      if(!b||b.segmentId!==sourceHost||(r.hostSegmentId!==sourceHost&&s.id!==r.hostSegmentId))return false;
      const pos=s.startNodeId===n.id?b.startStationMm:b.endStationMm;
      return typeof pos==="number"&&Math.abs(pos-station)<=1e-6;
    });
    if(!actualHost)continue;
    const list=byAnchor.get(anchorId)??[];list.push({hostNodeId:n.id,hostSegmentId:sourceHost,restraintId:r.id});byAnchor.set(anchorId,list);
  }
  const proposals:VisualMarkerProposal[]=[];
  for(const n of network.nodes){
    if(incident.has(n.id)||n.kind!=="free"||n.supports?.length||n.componentGraphic||n.acousticSource||n.sbc||n.deadLeg||n.thermowell||!n.sourceAnchorIds?.length)continue;
    if(n.sourceAnchorIds.some(id=>!byAnchor.has(id)))continue;
    const matches=n.sourceAnchorIds.flatMap(id=>byAnchor.get(id)??[]);
    if(!matches.length||new Set(matches.map(m=>m.hostNodeId)).size!==1)continue;
    proposals.push({id:`exclude-visual-marker:${n.id}`,markerNodeId:n.id,markerLabel:n.label,sourceAnchorIds:[...n.sourceAnchorIds],hostNodeId:matches[0].hostNodeId,sourceHostSegmentIds:[...new Set(matches.map(m=>m.hostSegmentId))],restraintIds:[...new Set(matches.map(m=>m.restraintId))]});
  }
  const allowed=new Map(proposals.map(p=>[p.id,p.markerNodeId]));
  const rejectedIds=selected.filter(p=>!allowed.has(p));
  if(rejectedIds.length)return {network,proposals,excludedIds:[],rejectedIds};
  const excludedIds=[...new Set(selected.map(p=>allowed.get(p)!))],excluded=new Set(excludedIds);
  return {network:{...network,nodes:network.nodes.filter(n=>!excluded.has(n.id))},proposals,excludedIds,rejectedIds};
}
