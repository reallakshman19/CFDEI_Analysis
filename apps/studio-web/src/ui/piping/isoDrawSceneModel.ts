import type { PipingNetworkSpec, PipingNodeSpec, PipingSegmentSpec, Vec3 } from "@g3d/core-contracts";
import {
  createIsoCameraBasis,
  projectIsoPoint,
  type IsoCameraState,
  type IsoDragAxisSnap,
  type IsoProjectedPoint,
  type IsoViewportSize,
} from "./isoDrawCore";

export interface IsoGridLine {
  key: string;
  a: IsoProjectedPoint;
  b: IsoProjectedPoint;
  major: boolean;
}

export interface IsoProjectedNodeItem {
  id: string;
  label: string;
  node: PipingNodeSpec;
  pt: IsoProjectedPoint;
}

export interface IsoProjectedSegItem {
  seg: PipingSegmentSpec;
  aNode: PipingNodeSpec;
  bNode: PipingNodeSpec;
  a: IsoProjectedPoint;
  b: IsoProjectedPoint;
  lenM: number;
  depth: number;
}

export interface IsoGhostPreview {
  fromPt: IsoProjectedPoint;
  toPt: IsoProjectedPoint;
  label: string;
  isTie: boolean;
}

export type IsoBasisVectors = {
  X: [number, number];
  Y: [number, number];
  Z: [number, number];
};

export interface IsoPlacedLabel {
  key: string;
  x: number;
  y: number;
  w: number;
  text: string;
  kind: "segment" | "node";
  selected: boolean;
}

export function buildIsoGridLines(
  gridVisible: boolean,
  cam: IsoCameraState,
  viewport: IsoViewportSize,
  floorY = 0
): IsoGridLine[] {
  if (!gridVisible) return [];
  const lines: IsoGridLine[] = [];
  for (let i = -8; i <= 8; i += 1) {
    lines.push({
      key: `gx_${i}`,
      a: projectIsoPoint([i, floorY, -8], cam, viewport),
      b: projectIsoPoint([i, floorY, 8], cam, viewport),
      major: i === 0,
    });
    lines.push({
      key: `gz_${i}`,
      a: projectIsoPoint([-8, floorY, i], cam, viewport),
      b: projectIsoPoint([8, floorY, i], cam, viewport),
      major: i === 0,
    });
  }
  return lines;
}

export function computeIsoSupportBasis(cam: IsoCameraState): IsoBasisVectors {
  const b = createIsoCameraBasis(cam);
  const projAxis = (v: Vec3): [number, number] => [
    v[0] * b.right[0] + v[1] * b.right[1] + v[2] * b.right[2],
    -(v[0] * b.up[0] + v[1] * b.up[1] + v[2] * b.up[2]),
  ];
  return {
    X: projAxis([1, 0, 0]),
    Y: projAxis([0, 1, 0]),
    Z: projAxis([0, 0, 1]),
  };
}

export function buildIsoTriad(cam: IsoCameraState) {
  const basis = computeIsoSupportBasis(cam);
  const mk = (id: string, dir: [number, number], color: string) => {
    const len = Math.hypot(dir[0], dir[1]) || 1;
    return { id, tx: 46 + (dir[0] / len) * 26, ty: 46 + (dir[1] / len) * 26, color };
  };
  return [mk("X", basis.X, "#f87171"), mk("Y", basis.Y, "#4ade80"), mk("Z", basis.Z, "#60a5fa")];
}

export function buildIsoProjectedScene(net: PipingNetworkSpec, cam: IsoCameraState, viewport: IsoViewportSize) {
  const nodeMap = new Map(net.nodes.map((n) => [n.id, n]));
  const projectedNodes: IsoProjectedNodeItem[] = net.nodes.map((n) => ({
    id: n.id,
    label: n.label,
    node: n,
    pt: projectIsoPoint(n.positionM, cam, viewport),
  }));
  const projById = new Map(projectedNodes.map((p) => [p.id, p.pt]));

  const projectedSegs: IsoProjectedSegItem[] = net.segments
    .map((seg) => {
      const aNode = nodeMap.get(seg.startNodeId);
      const bNode = nodeMap.get(seg.endNodeId);
      const a = projById.get(seg.startNodeId);
      const b = projById.get(seg.endNodeId);
      if (!aNode || !bNode || !a || !b) return null;
      const lenM = Math.hypot(
        bNode.positionM[0] - aNode.positionM[0],
        bNode.positionM[1] - aNode.positionM[1],
        bNode.positionM[2] - aNode.positionM[2]
      );
      return { seg, aNode, bNode, a, b, lenM, depth: (a.depth + b.depth) * 0.5 };
    })
    .filter((x): x is IsoProjectedSegItem => Boolean(x))
    .sort((u, v) => u.depth - v.depth);

  const sortedNodes = [...projectedNodes].sort((u, v) => u.pt.depth - v.pt.depth);
  return { nodeMap, projectedNodes, projById, projectedSegs, sortedNodes };
}

export function buildIsoGhostPreview(
  fromNodeId: string | undefined,
  nodeMap: Map<string, PipingNodeSpec>,
  projById: Map<string, IsoProjectedPoint>,
  snap: IsoDragAxisSnap | null | undefined,
  tieNode: { id: string; label: string; pt: IsoProjectedPoint } | null | undefined,
  cam: IsoCameraState,
  viewport: IsoViewportSize
): IsoGhostPreview | null {
  if (!fromNodeId) return null;
  const from = nodeMap.get(fromNodeId);
  const fromPt = from ? projById.get(from.id) : null;
  if (!from || !fromPt) return null;
  if (tieNode) return { fromPt, toPt: tieNode.pt, label: `TIE -> ${tieNode.label}`, isTie: true };
  if (!snap) return null;
  const toWorld: Vec3 = [
    from.positionM[0] + snap.deltaM[0],
    from.positionM[1] + snap.deltaM[1],
    from.positionM[2] + snap.deltaM[2],
  ];
  return {
    fromPt,
    toPt: projectIsoPoint(toWorld, cam, viewport),
    label: `${snap.label} · ${snap.lengthM.toFixed(2)}m (${snap.lengthMm}mm)`,
    isTie: false,
  };
}

export function incidentScreenAngleDeg(
  net: PipingNetworkSpec,
  nodeId: string,
  projById: Map<string, IsoProjectedPoint>
): number {
  const inc = net.segments.find((s) => s.endNodeId === nodeId || s.startNodeId === nodeId);
  if (!inc) return 0;
  const p1 = projById.get(inc.startNodeId);
  const p2 = projById.get(inc.endNodeId);
  return p1 && p2 ? (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI : 0;
}

/** Resolve non-overlapping 2D canvas positions for segment dimension pills & node tags. */
export function resolveIsoCanvasLabels(
  segItems: ReadonlyArray<IsoProjectedSegItem>,
  nodeItems: ReadonlyArray<IsoProjectedNodeItem>,
  selectedKind: "node" | "segment" | null,
  selectedId: string | null,
  viewport: IsoViewportSize
): IsoPlacedLabel[] {
  type Box = { left: number; top: number; right: number; bottom: number };
  const occupied: Box[] = nodeItems.map(({ pt }) => ({
    left: pt.x - 7,
    top: pt.y - 7,
    right: pt.x + 7,
    bottom: pt.y + 7,
  }));
  occupied.push({ left: Math.max(0, viewport.width - 110), top: 0, right: viewport.width, bottom: 96 });

  const hits = (b: Box) =>
    b.left < 6 ||
    b.right > viewport.width - 6 ||
    b.top < 10 ||
    b.bottom > viewport.height - 14 ||
    occupied.some((o) => b.left < o.right && b.right > o.left && b.top < o.bottom && b.bottom > o.top);

  const candidates: Array<{
    key: string;
    x: number;
    y: number;
    nx: number;
    ny: number;
    w: number;
    h: number;
    text: string;
    kind: "segment" | "node";
    selected: boolean;
    priority: number;
  }> = [];

  for (const { seg, a, b, lenM } of segItems) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const screenLen = Math.hypot(dx, dy);
    const isSel = selectedKind === "segment" && selectedId === seg.id;
    if (screenLen < 26 && !isSel) continue;
    const text = lenM < 1 ? `${Math.round(lenM * 1000)}mm` : `${lenM.toFixed(2)}m`;
    const nx = screenLen > 1 ? -dy / screenLen : 0;
    const ny = screenLen > 1 ? dx / screenLen : -1;
    candidates.push({
      key: `seg:${seg.id}`,
      x: (a.x + b.x) * 0.5,
      y: (a.y + b.y) * 0.5,
      nx,
      ny,
      w: Math.max(44, text.length * 6.5 + 10),
      h: 16,
      text,
      kind: "segment",
      selected: isSel,
      priority: isSel ? 10 : Math.min(8, screenLen / 20),
    });
  }

  for (const { node, pt } of nodeItems) {
    const isSel = selectedKind === "node" && selectedId === node.id;
    const isImportant = node.kind !== "free" || node.label === "Origin";
    candidates.push({
      key: `node:${node.id}`,
      x: pt.x,
      y: pt.y,
      nx: 0,
      ny: -1,
      w: Math.max(36, node.label.length * 6.5 + 8),
      h: 14,
      text: node.label,
      kind: "node",
      selected: isSel,
      priority: isSel ? 12 : isImportant ? 7 : 3,
    });
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const placed: IsoPlacedLabel[] = [];

  for (const c of candidates) {
    const offsets: Array<[number, number]> =
      c.kind === "segment"
        ? [[c.nx * 14, c.ny * 14], [-c.nx * 14, -c.ny * 14], [c.nx * 28, c.ny * 28], [-c.nx * 28, -c.ny * 28]]
        : [[18, -14], [18, 16], [-18, -14], [-18, 16], [0, -24], [0, 26], [30, 0], [-30, 0], [34, -22], [-34, -22], [34, 24], [0, -36]];

    let chosen: { x: number; y: number; box: Box } | null = null;
    for (const [ox, oy] of offsets) {
      const cx = c.x + ox;
      const cy = c.y + oy;
      const box: Box = { left: cx - c.w * 0.5, right: cx + c.w * 0.5, top: cy - c.h * 0.5, bottom: cy + c.h * 0.5 };
      if (!hits(box)) {
        chosen = { x: cx, y: cy, box };
        break;
      }
    }
    if (!chosen && c.selected) {
      const cx = Math.max(c.w * 0.5 + 8, Math.min(viewport.width - c.w * 0.5 - 8, c.x + offsets[0][0]));
      const cy = Math.max(16, Math.min(viewport.height - 18, c.y + offsets[0][1]));
      chosen = { x: cx, y: cy, box: { left: cx - c.w * 0.5, right: cx + c.w * 0.5, top: cy - c.h * 0.5, bottom: cy + c.h * 0.5 } };
    }
    if (chosen) {
      occupied.push(chosen.box);
      placed.push({ key: c.key, x: chosen.x, y: chosen.y, w: c.w, text: c.text, kind: c.kind, selected: c.selected });
    }
  }
  return placed;
}
