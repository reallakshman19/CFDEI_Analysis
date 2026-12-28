import type {
  AivNetworkPathRow,
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingSegmentSpec,
} from "@g3d/core-contracts";
import {
  computeAivAllowablePwlDb,
  computeAivLofFromMargin,
  computeSourceAivPwlDb,
} from "./aivScreening";
import { classifyLofBand } from "./fitScreening";
import { resolveNodeHostSegment } from "./fivSbcScreening";
import { computePipeSection } from "./pipeSchedules";

interface PathState {
  id: string;
  db: number;
  hops: number;
  distM: number;
  lOverD: number;
}

export function traceAivNetworkPaths(spec: PipingNetworkSpec): AivNetworkPathRow[] {
  const nodeMap = new Map<string, PipingNodeSpec>(spec.nodes.map((n) => [n.id, n]));
  const adj = new Map<string, Array<{ to: string; seg: PipingSegmentSpec; lenM: number; areaM2: number }>>();
  const incidentSegs = new Map<string, PipingSegmentSpec[]>();
  for (const n of spec.nodes) {
    adj.set(n.id, []);
    incidentSegs.set(n.id, []);
  }

  for (const seg of spec.segments) {
    const a = nodeMap.get(seg.startNodeId);
    const b = nodeMap.get(seg.endNodeId);
    if (!a || !b) continue;
    const lenM = Math.hypot(
      b.positionM[0] - a.positionM[0],
      b.positionM[1] - a.positionM[1],
      b.positionM[2] - a.positionM[2]
    );
    const sec = computePipeSection(seg.outerDiameterMm, seg.wallThicknessMm);
    adj.get(a.id)!.push({ to: b.id, seg, lenM, areaM2: sec.flowAreaM2 });
    adj.get(b.id)!.push({ to: a.id, seg, lenM, areaM2: sec.flowAreaM2 });
    incidentSegs.get(a.id)!.push(seg);
    incidentSegs.get(b.id)!.push(seg);
  }

  const rows: AivNetworkPathRow[] = [];

  for (const src of spec.nodes) {
    if (!src.acousticSource) continue;
    const srcSeg = resolveNodeHostSegment(incidentSegs.get(src.id) ?? [], src.acousticSource.hostSegmentId);
    if (!srcSeg) continue;
    const pwl0 = computeSourceAivPwlDb(
      src.acousticSource,
      srcSeg?.outerDiameterMm ?? 323.9,
      srcSeg?.wallThicknessMm ?? 9.53
    );
    if (pwl0 <= 100) continue;

    const best = new Map<string, PathState>([[src.id, { id: src.id, db: pwl0, hops: 0, distM: 0, lOverD: 0 }]]);
    const visited = new Set<string>();
    const queue: PathState[] = [{ id: src.id, db: pwl0, hops: 0, distM: 0, lOverD: 0 }];

    while (queue.length > 0) {
      queue.sort((x, y) => y.db - x.db);
      const cur = queue.shift()!;
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);

      const neighbors = (adj.get(cur.id) ?? []).filter((e) => !visited.has(e.to));
      const totalOutArea = neighbors.reduce((acc, e) => acc + e.areaM2, 0);
      for (const edge of neighbors) {
        const idM = Math.max(0.02, (edge.seg.outerDiameterMm - 2 * edge.seg.wallThicknessMm) * 0.001);
        const stepLd = edge.lenM / idM;
        const distDecay = Math.min(12, 0.18 * stepLd);
        const splitLoss = neighbors.length > 1 && totalOutArea > edge.areaM2 ? 10 * Math.log10(totalOutArea / edge.areaM2) : 0;
        const nextDb = cur.db - distDecay - splitLoss;
        if (nextDb > (best.get(edge.to)?.db ?? -Infinity) && nextDb > 90) {
          const nextState: PathState = {
            id: edge.to,
            db: nextDb,
            hops: cur.hops + 1,
            distM: cur.distM + edge.lenM,
            lOverD: cur.lOverD + stepLd,
          };
          best.set(edge.to, nextState);
          queue.push(nextState);
        }
      }
    }

    for (const target of spec.nodes) {
      const hit = best.get(target.id);
      if (!hit) continue;
      const segs = incidentSegs.get(target.id) ?? [];
      const header = resolveNodeHostSegment(
        segs,
        target.acousticSource?.hostSegmentId ?? target.deadLeg?.hostSegmentId ?? target.sbc?.hostSegmentId
      );
      const limitDb = computeAivAllowablePwlDb(
        header?.outerDiameterMm ?? 219.1,
        header?.wallThicknessMm ?? 8.18,
        target.weldType ?? "unreinforced_stub",
        target.branchOdMm ?? target.sbc?.branchOdMm
      );
      const arrivingPwlDb = Number(hit.db.toFixed(2));
      const aivLof = computeAivLofFromMargin(arrivingPwlDb, limitDb);
      rows.push({
        sourceNodeId: src.id,
        sourceLabel: src.label,
        targetNodeId: target.id,
        targetLabel: target.label,
        hops: hit.hops,
        pathLengthM: Number(hit.distM.toFixed(2)),
        lOverD: Number(hit.lOverD.toFixed(1)),
        sourcePwlDb: pwl0,
        arrivingPwlDb,
        limitDb,
        marginDb: Number((arrivingPwlDb - limitDb).toFixed(2)),
        aivLof,
        band: classifyLofBand(aivLof),
      });
    }
  }

  return rows.sort((a, b) => b.aivLof - a.aivLof);
}
