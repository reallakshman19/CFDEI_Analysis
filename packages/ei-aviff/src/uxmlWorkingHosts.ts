import type { PipingNodeSpec, PipingSegmentSpec, Vec3 } from "@g3d/core-contracts";

/** Bind only a source-supported exact station to an incident working span.
 * Preserve the source host separately, including unresolved records.
 * At an interior split, the incoming piece represents the original run
 * direction; the outgoing piece is equivalent only when station/identity match.
 */
export function bindUxmlWorkingHosts(
  nodes: PipingNodeSpec[], segments: PipingSegmentSpec[], anchorPosition: (id:string)=>Vec3|undefined,
): void {
  const incident = new Map<string, PipingSegmentSpec[]>();
  for (const span of segments) for (const id of [span.startNodeId,span.endNodeId]) {
    const list=incident.get(id)??[]; list.push(span); incident.set(id,list);
  }
  for (const node of nodes) for (const law of node.supports??[]) {
    const sourceHost=law.hostSegmentId, attrs=law.sourceAttrs;
    const anchor=attrs?.sourceSupportAnchorId, station=attrs?.stationMm;
    if (!sourceHost || typeof anchor!=="string" || typeof station!=="number" || !Number.isFinite(station)) continue;
    const point=anchorPosition(anchor);
    if (!point || Math.hypot(...point.map((v,i)=>v-node.positionM[i]))>1e-9) continue;
    const matches=(incident.get(node.id)??[]).filter(s=>{
      const b=s.sourceBinding;
      if (b?.segmentId!==sourceHost) return false;
      const end=s.endNodeId===node.id;
      const at=end?b.endStationMm:b.startStationMm;
      return typeof at==="number" && Math.abs(at-station)<=1e-6;
    });
    const incoming=matches.filter(s=>s.endNodeId===node.id), outgoing=matches.filter(s=>s.startNodeId===node.id);
    if (incoming.length>1||outgoing.length>1||matches.length===0) continue;
    const host=incoming[0]??outgoing[0];
    law.hostSegmentId=host.id;
    law.sourceAttrs={...attrs,sourceHostSegmentId:sourceHost};
  }
}
