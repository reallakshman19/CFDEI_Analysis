import type { PipeScheduleInfo, PipingNetworkSpec, PipingNodeSpec, PipingSegmentSpec } from "@g3d/core-contracts";

const RAW_GUID_RE = /^(?:route|seg|pipe|comp):[0-9a-f]{6,}(?:-[0-9a-f]+)*/i;

/** Turns verbose CAD/UXML GUIDs (`route:4a44b0aa-...`) into clean engineering display tags. */
export function formatPipingEntityLabel(
  rawLabel: string,
  fallbackPrefix: string,
  npsLabel?: string
): string {
  const trimmed = rawLabel.trim();
  if (!trimmed) return fallbackPrefix;
  if (RAW_GUID_RE.test(trimmed)) {
    const colon = trimmed.indexOf(":");
    const tail = trimmed.slice(colon + 1).replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase();
    const size = npsLabel ? `${npsLabel.replace(/"+$/, "")}" ` : "";
    return `${size}${fallbackPrefix}-${tail || "SEG"}`;
  }
  return trimmed;
}

export function formatNodeRef(node: PipingNodeSpec | undefined): string {
  if (!node) return "Node";
  return formatPipingEntityLabel(node.label, "N");
}

export function formatSegmentDisplay(seg: PipingSegmentSpec, network: PipingNetworkSpec): string {
  const a = network.nodes.find((n) => n.id === seg.startNodeId);
  const b = network.nodes.find((n) => n.id === seg.endNodeId);
  if (RAW_GUID_RE.test(seg.label.trim()) && a && b) {
    const size = seg.npsLabel ? `${seg.npsLabel.replace(/"+$/, "")}" ` : "";
    return `${size}${formatNodeRef(a)} → ${formatNodeRef(b)}`;
  }
  return formatPipingEntityLabel(seg.label, "Line", seg.npsLabel);
}

/** Matches a segment's ASME schedule NPS key accurately by label first, then closest OD (mm). */
export function matchScheduleNps(
  npsLabel: string,
  outerDiameterMm: number,
  schedules: readonly PipeScheduleInfo[]
): string {
  const cleaned = npsLabel.replace(/[^0-9.]/g, "");
  const exact = cleaned ? schedules.find((s) => s.nps === cleaned) : undefined;
  if (exact && Math.abs(exact.odMm - outerDiameterMm) <= 6.0) return exact.nps;
  let best = schedules[0];
  let bestDiff = Infinity;
  for (const s of schedules) {
    const diff = Math.abs(s.odMm - outerDiameterMm);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = s;
    }
  }
  return best && bestDiff <= 12 ? best.nps : (exact?.nps ?? schedules[0]?.nps ?? "4");
}
