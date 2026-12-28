import {
  computeCarucciMuellerPwlDb,
  computeEisingerAllowablePwlDb,
  type AcousticSourceSpec,
  type BranchWeldType,
  type PipingNetworkSpec,
  type PipingNodeSpec,
  type PipingSegmentSpec,
} from "@g3d/core-contracts";
import { resolveNodeHostSegment } from "./fivSbcScreening";
import { computePipeSection } from "./pipeSchedules";

/**
 * Computes internal gas-stream sound power level P_WL (dB re 1e-12 W) at a pressure-reducing
 * device using the shared Layer-0 EI AVIFF Carucci-Mueller correlation (matching @g3d/ei-empirical).
 */
export function computeSourceAivPwlDb(
  src: AcousticSourceSpec,
  _downstreamOdMm: number,
  _downstreamWallMm: number
): number {
  const p1 = Math.max(1e3, src.p1Pa);
  const p2 = Math.max(1e3, Math.min(src.p2Pa, p1));
  const dp = p1 - p2;
  if (dp <= 1e3 || src.massFlowKgS <= 1e-6) return 0;

  return Number(
    computeCarucciMuellerPwlDb({
      upPa: p1,
      downPa: p2,
      massFlowKgS: src.massFlowKgS,
      tempK: Math.max(150, src.tempK),
      molarMassKgKmol: Math.max(2, src.molecularWeight),
      sonicFactor: "nonsonic",
      lowNoiseTrimDb: src.lowNoiseTrimDb,
    }).toFixed(2)
  );
}

/**
 * EI AVIFF weld geometry derating (dB) relative to an unreinforced fabricated stub-in.
 * Positive values increase allowable P_WL limit (lower LOF).
 */
const WELD_ALLOWANCE_DB: Record<BranchWeldType, number> = {
  unreinforced_stub: 0.0,
  weldolet: 6.0,
  forged_tee: 8.5,
  full_encirclement_saddle: 11.0,
};

/**
 * Computes allowable sound power limit P_WL_limit (dB) for a header discontinuity using
 * Eisinger's (1996) industrial relief curve PWL_allow = 173.6 - 0.125*(D2/t2) plus EI weld bonus.
 */
export function computeAivAllowablePwlDb(
  headerOdMm: number,
  headerWallMm: number,
  weldType: BranchWeldType = "unreinforced_stub",
  _branchOdMm?: number
): number {
  const sec = computePipeSection(headerOdMm, headerWallMm);
  const baseLimit = computeEisingerAllowablePwlDb(sec.dOverT);
  const weldBonus = WELD_ALLOWANCE_DB[weldType];
  return Number((baseLimit + weldBonus).toFixed(2));
}

/**
 * Converts (propagated P_WL, allowable P_WL) into EI Stage 1 LOF_AIV:
 * - LOF = 0.50 right at the allowable limit (P_WL == limit)
 * - LOF = 0.30 at (limit - 4 dB)
 * - LOF >= 0.80 at (limit + 5 dB)
 */
export function computeAivLofFromMargin(pwlDb: number, limitDb: number): number {
  if (pwlDb < 110) return 0;
  const marginDb = pwlDb - limitDb;
  const lof = 0.5 * Math.pow(10, marginDb / 18.0);
  return Number(Math.min(1.5, Math.max(0, lof)).toFixed(3));
}

interface AdjEdge {
  toNodeId: string;
  seg: PipingSegmentSpec;
  lengthM: number;
  flowAreaM2: number;
}

/**
 * Propagates acoustic sound power downstream/outward from every AIV source through the 3D piping
 * graph with distance attenuation (~0.18 dB per pipe ID, capped at 15 dB per continuous run)
 * and tee/header branch energy splitting (-10*log10(sum_A / A_branch)).
 * Combines multiple simultaneous sources logarithmically (energy sum).
 */
export function propagateAivSoundPower(spec: PipingNetworkSpec): Map<string, number> {
  const nodeMap = new Map<string, PipingNodeSpec>(spec.nodes.map((n) => [n.id, n]));
  const adj = new Map<string, AdjEdge[]>();
  for (const n of spec.nodes) adj.set(n.id, []);

  for (const seg of spec.segments) {
    const a = nodeMap.get(seg.startNodeId);
    const b = nodeMap.get(seg.endNodeId);
    if (!a || !b) continue;
    const len = Math.hypot(
      b.positionM[0] - a.positionM[0],
      b.positionM[1] - a.positionM[1],
      b.positionM[2] - a.positionM[2]
    );
    const sec = computePipeSection(seg.outerDiameterMm, seg.wallThicknessMm);
    adj.get(a.id)!.push({ toNodeId: b.id, seg, lengthM: len, flowAreaM2: sec.flowAreaM2 });
    adj.get(b.id)!.push({ toNodeId: a.id, seg, lengthM: len, flowAreaM2: sec.flowAreaM2 });
  }

  // Energy sum accumulator: sum(10^(PWL/10)) per node
  const energySum = new Map<string, number>();

  for (const srcNode of spec.nodes) {
    if (!srcNode.acousticSource) continue;
    const incident = adj.get(srcNode.id) ?? [];
    const refSeg = resolveNodeHostSegment(
      incident.map((i) => i.seg),
      srcNode.acousticSource.hostSegmentId
    );
    if (!refSeg) continue;
    const pwl0 = computeSourceAivPwlDb(
      srcNode.acousticSource,
      refSeg?.outerDiameterMm ?? 323.9,
      refSeg?.wallThicknessMm ?? 9.53
    );
    if (pwl0 <= 100) continue;

    // Dijkstra maximum-PWL propagation from this source
    const bestDb = new Map<string, number>([[srcNode.id, pwl0]]);
    const visited = new Set<string>();
    const queue: Array<{ id: string; db: number }> = [{ id: srcNode.id, db: pwl0 }];

    while (queue.length > 0) {
      queue.sort((x, y) => y.db - x.db);
      const cur = queue.shift()!;
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);

      const neighbors = adj.get(cur.id) ?? [];
      const outgoing = neighbors.filter((e) => !visited.has(e.toNodeId));
      const totalOutArea = outgoing.reduce((acc, e) => acc + e.flowAreaM2, 0);

      for (const edge of outgoing) {
        const idM = Math.max(0.02, (edge.seg.outerDiameterMm - 2 * edge.seg.wallThicknessMm) * 0.001);
        const lOverD = edge.lengthM / idM;
        const distDecayDb = Math.min(12, 0.18 * lOverD);
        // Tee/manifold area-split loss when flow splits into multiple unvisited branches
        const splitLossDb =
          outgoing.length > 1 && totalOutArea > edge.flowAreaM2
            ? 10 * Math.log10(totalOutArea / edge.flowAreaM2)
            : 0;
        const nextDb = cur.db - distDecayDb - splitLossDb;
        if (nextDb > (bestDb.get(edge.toNodeId) ?? -Infinity) && nextDb > 90) {
          bestDb.set(edge.toNodeId, nextDb);
          queue.push({ id: edge.toNodeId, db: nextDb });
        }
      }
    }

    for (const [nid, db] of bestDb) {
      energySum.set(nid, (energySum.get(nid) ?? 0) + Math.pow(10, db / 10));
    }
  }

  const combined = new Map<string, number>();
  for (const [nid, e] of energySum) {
    combined.set(nid, e > 0 ? Number((10 * Math.log10(e)).toFixed(2)) : 0);
  }
  return combined;
}
