import type { ElementQualityStats, PhysicalGroupSet, VolumeMeshPayload } from "@g3d/core-contracts";
import type { BoundarySkinExtraction } from "./meshQuality";
import { canonicalTriKey } from "./meshQuality";
import {orientQuadSkin,quadKey,type QuadFaceWitness} from "./orientQuadSkin";

const QUAD_CORNERS: ReadonlyArray<readonly [number, number, number]> = [
  [3, 0, 1], [0, 1, 2], [1, 2, 3], [2, 3, 0],
];

export function auditQuadShellQuality(
  nodeCoordsF64: Float64Array,
  quadConn: Int32Array
): { elementQuality: Float32Array; qualityStats: ElementQualityStats } {
  const elementCount = Math.floor(quadConn.length / 4);
  const nodeCount = Math.floor(nodeCoordsF64.length / 3);
  const elementQuality = new Float32Array(elementCount);
  let minScaledJacobian = elementCount > 0 ? Number.POSITIVE_INFINITY : 0;
  let maxAspectRatio = 0;
  let invertedElementCount = 0;

  for (let e = 0; e < elementCount; e += 1) {
    const base = e * 4;
    let minCornerJac = Infinity;
    let lMin = Infinity;
    let lMax = 0;
    let nRefX = 0, nRefY = 0, nRefZ = 0;

    for (let c = 0; c < 4; c += 1) {
      const [ia, ib, ic] = QUAD_CORNERS[c];
      const pa = quadConn[base + ia] * 3;
      const pb = quadConn[base + ib] * 3;
      const pc = quadConn[base + ic] * 3;
      const ux = nodeCoordsF64[pa] - nodeCoordsF64[pb], uy = nodeCoordsF64[pa + 1] - nodeCoordsF64[pb + 1], uz = nodeCoordsF64[pa + 2] - nodeCoordsF64[pb + 2];
      const vx = nodeCoordsF64[pc] - nodeCoordsF64[pb], vy = nodeCoordsF64[pc + 1] - nodeCoordsF64[pb + 1], vz = nodeCoordsF64[pc + 2] - nodeCoordsF64[pb + 2];
      const la = Math.hypot(ux, uy, uz), lb = Math.hypot(vx, vy, vz);
      lMin = Math.min(lMin, lb);
      lMax = Math.max(lMax, lb);
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      const crossMag = Math.hypot(cx, cy, cz);
      if (c === 0) { nRefX = cx; nRefY = cy; nRefZ = cz; }
      const sign = nRefX * cx + nRefY * cy + nRefZ * cz < 0 ? -1 : 1;
      const cornerJac = la > 1e-18 && lb > 1e-18 ? sign * (crossMag / (la * lb)) : 0;
      if (cornerJac < minCornerJac) minCornerJac = cornerJac;
    }

    elementQuality[e] = Math.max(-1, Math.min(1, minCornerJac));
    if (minCornerJac < minScaledJacobian) minScaledJacobian = minCornerJac;
    if (minCornerJac <= 1e-6) {
      invertedElementCount += 1;
      maxAspectRatio = Math.max(maxAspectRatio, 1e6);
    } else {
      maxAspectRatio = Math.max(maxAspectRatio, lMin > 1e-18 ? lMax / lMin : 1e6);
    }
  }

  return {
    elementQuality,
    qualityStats: {
      elementCount, nodeCount,
      minScaledJacobian: Number.isFinite(minScaledJacobian) ? minScaledJacobian : 0,
      maxAspectRatio, invertedElementCount,
    },
  };
}

export function extractQuadShellSkin(quadConn: Int32Array): BoundarySkinExtraction {
  const quadCount = Math.floor(quadConn.length / 4);
  const boundaryTriIndices = new Uint32Array(quadCount * 6);
  const boundaryTriToElement = new Uint32Array(quadCount * 2);
  const triKeyToBoundaryIdx = new Map<string, number>();

  for (let e = 0; e < quadCount; e += 1) {
    const qBase = e * 4;
    const n0 = quadConn[qBase], n1 = quadConn[qBase + 1], n2 = quadConn[qBase + 2], n3 = quadConn[qBase + 3];
    const t0 = e * 2;
    const t1 = t0 + 1;
    boundaryTriIndices[t0 * 3] = n0; boundaryTriIndices[t0 * 3 + 1] = n1; boundaryTriIndices[t0 * 3 + 2] = n2;
    boundaryTriIndices[t1 * 3] = n0; boundaryTriIndices[t1 * 3 + 1] = n2; boundaryTriIndices[t1 * 3 + 2] = n3;
    boundaryTriToElement[t0] = e;
    boundaryTriToElement[t1] = e;
    triKeyToBoundaryIdx.set(canonicalTriKey(n0, n1, n2), t0);
    triKeyToBoundaryIdx.set(canonicalTriKey(n0, n2, n3), t1);
  }
  return { boundaryTriIndices, boundaryTriToElement, triKeyToBoundaryIdx };
}

export function compactQuadMeshAndBuildPayload(
  rawCoordsF64: Float64Array,
  rawQuads: ReadonlyArray<number>,
  surfaceFaceGroups: ReadonlyArray<{ tag: number; name: string; quads: ReadonlyArray<number>; witness?:QuadFaceWitness }>,
  shellThicknessM: number
): VolumeMeshPayload {
  const oldToNew = new Map<number, number>();
  const compactCoords: number[] = [];
  const remap = (oldIdx: number): number => {
    const existing = oldToNew.get(oldIdx);
    if (existing !== undefined) return existing;
    const nextIdx = oldToNew.size;
    oldToNew.set(oldIdx, nextIdx);
    const o3 = oldIdx * 3;
    compactCoords.push(rawCoordsF64[o3], rawCoordsF64[o3 + 1], rawCoordsF64[o3 + 2]);
    return nextIdx;
  };

  const oriented=orientQuadSkin(rawCoordsF64,rawQuads,surfaceFaceGroups.flatMap(g=>g.witness?[g.witness]:[]));
  const orientedByKey=new Map<string,number[]>();for(let i=0;i<oriented.length;i+=4){const q=oriented.slice(i,i+4);orientedByKey.set(quadKey(q),q);}
  const elementConn = new Int32Array(rawQuads.length);
  for (let i = 0; i < rawQuads.length; i += 1) elementConn[i] = remap(oriented[i]);

  const nodeCoordsF64 = Float64Array.from(compactCoords);
  const { boundaryTriIndices, boundaryTriToElement, triKeyToBoundaryIdx } = extractQuadShellSkin(elementConn);
  const { elementQuality, qualityStats } = auditQuadShellQuality(nodeCoordsF64, elementConn);

  const physicalGroups: PhysicalGroupSet[] = surfaceFaceGroups.map((grp) => {
    const nodeSet = new Set<number>();
    const bTriSet = new Set<number>();
    const surfaceTrisFlat: number[] = [];
    let nxSum = 0, nySum = 0, nzSum = 0;

    for (let i = 0; i < grp.quads.length; i += 4) {
      const oq=orientedByKey.get(quadKey(grp.quads.slice(i,i+4)));if(!oq)throw Error("Shell physical group is not on the oriented mesh."); const [n0,n1,n2,n3]=oq.map(remap);
      nodeSet.add(n0); nodeSet.add(n1); nodeSet.add(n2); nodeSet.add(n3);
      for (const [a, b, c] of [[n0, n1, n2], [n0, n2, n3]] as const) {
        surfaceTrisFlat.push(a, b, c);
        const p0 = a * 3, p1 = b * 3, p2 = c * 3;
        const ux = nodeCoordsF64[p1] - nodeCoordsF64[p0], uy = nodeCoordsF64[p1 + 1] - nodeCoordsF64[p0 + 1], uz = nodeCoordsF64[p1 + 2] - nodeCoordsF64[p0 + 2];
        const vx = nodeCoordsF64[p2] - nodeCoordsF64[p0], vy = nodeCoordsF64[p2 + 1] - nodeCoordsF64[p0 + 1], vz = nodeCoordsF64[p2 + 2] - nodeCoordsF64[p0 + 2];
        nxSum += uy * vz - uz * vy; nySum += uz * vx - ux * vz; nzSum += ux * vy - uy * vx;
        const bIdx = triKeyToBoundaryIdx.get(canonicalTriKey(a, b, c));
        if (bIdx !== undefined) bTriSet.add(bIdx);
      }
    }
    const nMag = Math.hypot(nxSum, nySum, nzSum);
    return {
      tag: grp.tag, name: grp.name, dim: 2,
      nodeIndices: Uint32Array.from([...nodeSet].sort((a, b) => a - b)),
      boundaryTriIds: Uint32Array.from([...bTriSet].sort((a, b) => a - b)),
      surfaceTris: Uint32Array.from(surfaceTrisFlat),
      nodesPerSurfaceTri: 3,
      averageNormal: nMag > 1e-18 ? [nxSum / nMag, nySum / nMag, nzSum / nMag] : undefined,
    };
  });

  return {
    nodeCoordsF64, elementConn, elementType: "quad4", shellThicknessM,
    boundaryTriIndices, boundaryTriToElement, elementQuality, physicalGroups, qualityStats,
  };
}
