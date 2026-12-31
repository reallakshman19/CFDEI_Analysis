import type { PipingNetworkSpec, PipingNodeSpec, PipingSegmentSpec, Vec3 } from "@g3d/core-contracts";
import {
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

export function buildIsoTriad(cam: IsoCameraState) {
  const o = projectIsoPoint([0, 0, 0], cam, { width: 100, height: 100 });
  return [
    { id: "X", p: projectIsoPoint([1, 0, 0], cam, { width: 100, height: 100 }), color: "#f87171" },
    { id: "Y", p: projectIsoPoint([0, 1, 0], cam, { width: 100, height: 100 }), color: "#4ade80" },
    { id: "Z", p: projectIsoPoint([0, 0, 1], cam, { width: 100, height: 100 }), color: "#60a5fa" },
  ].map((ax) => {
    const dx = ax.p.x - o.x;
    const dy = ax.p.y - o.y;
    const len = Math.hypot(dx, dy) || 1;
    return { ...ax, tx: 46 + (dx / len) * 26, ty: 46 + (dy / len) * 26 };
  });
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
