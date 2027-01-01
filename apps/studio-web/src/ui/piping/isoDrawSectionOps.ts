import type { PipingNetworkSpec } from "@g3d/core-contracts";
import type { IsoActionResult, SegmentHostUpdate } from "./isoDrawTypes";
import { resection } from "./modelCommands";
import { canvasSourceProtected } from "./pipingCanvasActions";

export function applyIsoSectionToSegment(
  net: PipingNetworkSpec,
  segmentId: string,
  section: { nps: string; schedule: string; odMm: number; wallMm: number; source: string },
  cascadeDownstream = false
): IsoActionResult | null {
  if (canvasSourceProtected(net) || !(section.odMm > 2 * section.wallMm)) return null;
  const targets = new Set<string>([segmentId]);
  if (cascadeDownstream) {
    let endId = net.segments.find((s) => s.id === segmentId)?.endNodeId;
    while (endId) {
      const node = net.nodes.find((n) => n.id === endId);
      if (!node || node.kind === "reducer" || node.kind === "tee") break;
      const next = net.segments.find((s) => s.startNodeId === endId && !targets.has(s.id));
      if (!next) break;
      targets.add(next.id);
      endId = next.endNodeId;
    }
  }
  const npsLabel = section.nps.endsWith('"') ? section.nps : `${section.nps}"`;
  let nextNet=net;
  for(const id of targets)nextNet=resection(nextNet,id,{npsLabel,schedule:section.schedule,
    outerDiameterMm:section.odMm,wallThicknessMm:section.wallMm,sectionSource:section.source});
  return {
    net: nextNet,
    selection: { kind: "segment", id: segmentId },
    activeNodeId: null,
    label: `Apply ${npsLabel} Sch ${section.schedule}`,
    notice: cascadeDownstream ? `Updated ${targets.size} span(s) to ${npsLabel} Sch ${section.schedule}` : undefined,
  };
}

export function updateIsoProcessOnSegment(
  net: PipingNetworkSpec,
  segmentId: string,
  patch: Partial<SegmentHostUpdate>
): IsoActionResult | null {
  if (canvasSourceProtected(net)) return null;
  return {
    net: {
      ...net,
      segments: net.segments.map((s) => (s.id === segmentId ? { ...s, ...patch } : s)),
    },
    selection: { kind: "segment", id: segmentId },
    activeNodeId: null,
    label: "Update segment process",
  };
}

