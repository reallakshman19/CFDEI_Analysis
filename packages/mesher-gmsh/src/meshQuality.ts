import type { ElementQualityStats } from "@g3d/core-contracts";

const SQRT2 = Math.SQRT2;
const TWO_SQRT6 = 2 * Math.sqrt(6);
const TET_LOCAL_FACES: ReadonlyArray<readonly [number, number, number]> = [
  [0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3],
];

// Matches crates/fea-kernel-rs/src/{elements,thermal}.rs 4-point Gauss quadrature & Gmsh TET10 edge ordering
const TET10_GAUSS_ALPHA = 0.5854101966249685;
const TET10_GAUSS_BETA = 0.1381966011250105;
const TET10_GAUSS_PTS: ReadonlyArray<readonly [number, number, number]> = [
  [TET10_GAUSS_BETA, TET10_GAUSS_BETA, TET10_GAUSS_BETA],
  [TET10_GAUSS_ALPHA, TET10_GAUSS_BETA, TET10_GAUSS_BETA],
  [TET10_GAUSS_BETA, TET10_GAUSS_ALPHA, TET10_GAUSS_BETA],
  [TET10_GAUSS_BETA, TET10_GAUSS_BETA, TET10_GAUSS_ALPHA],
];
const TET10_EDGE_CORNERS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 0], [0, 3], [2, 3], [1, 3],
];

function minTet10GaussDet(coords: Float64Array, conn: Int32Array, base: number): number {
  let minDet = Infinity;
  for (const [xi, eta, zeta] of TET10_GAUSS_PTS) {
    const l0 = 1 - xi - eta - zeta, l1 = xi, l2 = eta, l3 = zeta;
    const d0 = -(4 * l0 - 1);
    const dxi = [d0, 4 * l1 - 1, 0, 0, 4 * (l0 - l1), 4 * l2, -4 * l2, -4 * l3, 0, 4 * l3];
    const deta = [d0, 0, 4 * l2 - 1, 0, -4 * l1, 4 * l1, 4 * (l0 - l2), -4 * l3, 4 * l3, 0];
    const dzeta = [d0, 0, 0, 4 * l3 - 1, -4 * l1, 0, -4 * l2, 4 * (l0 - l3), 4 * l2, 4 * l1];
    let j0 = 0, j1 = 0, j2 = 0, j3 = 0, j4 = 0, j5 = 0, j6 = 0, j7 = 0, j8 = 0;
    for (let a = 0; a < 10; a += 1) {
      const i = conn[base + a] * 3;
      const px = coords[i], py = coords[i + 1], pz = coords[i + 2];
      j0 += px * dxi[a]; j1 += px * deta[a]; j2 += px * dzeta[a];
      j3 += py * dxi[a]; j4 += py * deta[a]; j5 += py * dzeta[a];
      j6 += pz * dxi[a]; j7 += pz * deta[a]; j8 += pz * dzeta[a];
    }
    const det = j0 * (j4 * j8 - j5 * j7) - j1 * (j3 * j8 - j5 * j6) + j2 * (j3 * j7 - j4 * j6);
    if (det < minDet) minDet = det;
  }
  return minDet;
}

export interface Tet10HealStats {
  healedElems: number;
  preservedCurveElems: number;
  flattenedElems: number;
}

function cornerDet6V(coords: Float64Array, conn: Int32Array, base: number): number {
  const i0 = conn[base] * 3, i1 = conn[base + 1] * 3, i2 = conn[base + 2] * 3, i3 = conn[base + 3] * 3;
  const e01x = coords[i1] - coords[i0], e01y = coords[i1 + 1] - coords[i0 + 1], e01z = coords[i1 + 2] - coords[i0 + 2];
  const e02x = coords[i2] - coords[i0], e02y = coords[i2 + 1] - coords[i0 + 1], e02z = coords[i2 + 2] - coords[i0 + 2];
  const e03x = coords[i3] - coords[i0], e03y = coords[i3 + 1] - coords[i0 + 1], e03z = coords[i3 + 2] - coords[i0 + 2];
  return (
    e01x * (e02y * e03z - e02z * e03y) -
    e01y * (e02x * e03z - e02z * e03x) +
    e01z * (e02x * e03y - e02y * e03x)
  );
}

/**
 * Progressively relaxes curved midside nodes on any TET10 element whose quadratic Gauss-point Jacobian
 * falls below 5% of its affine corner Jacobian (or folds <= 0), preserving boundary curvature where possible.
 */
export function healCurvedTet10Elements(nodeCoordsF64: Float64Array, elementConn: Int32Array): Tet10HealStats {
  const elemCount = Math.floor(elementConn.length / 10);
  const RELAX_STEPS = [0.25, 0.5, 0.75, 1.0];
  let healedElems = 0;
  let preservedCurveElems = 0;
  let flattenedElems = 0;

  for (let pass = 0; pass < 4; pass += 1) {
    let fixedThisPass = 0;
    for (let e = 0; e < elemCount; e += 1) {
      const base = e * 10;
      const affineDet = cornerDet6V(nodeCoordsF64, elementConn, base);
      const detThreshold = affineDet > 1e-24 ? Math.max(1e-24, affineDet * 0.05) : 1e-24;
      if (minTet10GaussDet(nodeCoordsF64, elementConn, base) > detThreshold) continue;

      const origMid = new Float64Array(18);
      for (let m = 0; m < 6; m += 1) {
        const im = elementConn[base + 4 + m] * 3;
        origMid[m * 3] = nodeCoordsF64[im];
        origMid[m * 3 + 1] = nodeCoordsF64[im + 1];
        origMid[m * 3 + 2] = nodeCoordsF64[im + 2];
      }

      let resolvedAtBeta = 1.0;
      for (const beta of RELAX_STEPS) {
        const keep = 1 - beta;
        for (let m = 0; m < 6; m += 1) {
          const [ca, cb] = TET10_EDGE_CORNERS[m];
          const ia = elementConn[base + ca] * 3;
          const ib = elementConn[base + cb] * 3;
          const im = elementConn[base + 4 + m] * 3;
          const linX = 0.5 * (nodeCoordsF64[ia] + nodeCoordsF64[ib]);
          const linY = 0.5 * (nodeCoordsF64[ia + 1] + nodeCoordsF64[ib + 1]);
          const linZ = 0.5 * (nodeCoordsF64[ia + 2] + nodeCoordsF64[ib + 2]);
          nodeCoordsF64[im] = keep * origMid[m * 3] + beta * linX;
          nodeCoordsF64[im + 1] = keep * origMid[m * 3 + 1] + beta * linY;
          nodeCoordsF64[im + 2] = keep * origMid[m * 3 + 2] + beta * linZ;
        }
        resolvedAtBeta = beta;
        if (minTet10GaussDet(nodeCoordsF64, elementConn, base) > detThreshold) break;
      }
      if (resolvedAtBeta < 1.0) preservedCurveElems += 1;
      else flattenedElems += 1;
      fixedThisPass += 1;
    }
    healedElems += fixedThisPass;
    if (fixedThisPass === 0) break;
  }
  return { healedElems, preservedCurveElems, flattenedElems };
}

export function canonicalTriKey(a: number, b: number, c: number): string {
  let x = a, y = b, z = c;
  if (x > y) [x, y] = [y, x];
  if (y > z) [y, z] = [z, y];
  if (x > y) [x, y] = [y, x];
  return `${x}:${y}:${z}`;
}

function edgeLen(coords: Float64Array, i: number, j: number): number {
  const i3 = i * 3, j3 = j * 3;
  return Math.hypot(coords[j3] - coords[i3], coords[j3 + 1] - coords[i3 + 1], coords[j3 + 2] - coords[i3 + 2]);
}

function triArea(coords: Float64Array, a: number, b: number, c: number): number {
  const a3 = a * 3, b3 = b * 3, c3 = c * 3;
  const ux = coords[b3] - coords[a3], uy = coords[b3 + 1] - coords[a3 + 1], uz = coords[b3 + 2] - coords[a3 + 2];
  const vx = coords[c3] - coords[a3], vy = coords[c3 + 1] - coords[a3 + 1], vz = coords[c3 + 2] - coords[a3 + 2];
  return 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}

export function auditTetrahedralQuality(
  nodeCoordsF64: Float64Array,
  elementConn: Int32Array,
  elementType: "tet4" | "tet10"
): { elementQuality: Float32Array; qualityStats: ElementQualityStats } {
  const stride = elementType === "tet10" ? 10 : 4;
  const elementCount = Math.floor(elementConn.length / stride);
  const nodeCount = Math.floor(nodeCoordsF64.length / 3);
  const elementQuality = new Float32Array(elementCount);

  let minScaledJacobian = elementCount > 0 ? Number.POSITIVE_INFINITY : 0;
  let maxAspectRatio = 0;
  let invertedElementCount = 0;

  for (let e = 0; e < elementCount; e += 1) {
    const base = e * stride;
    const n0 = elementConn[base], n1 = elementConn[base + 1], n2 = elementConn[base + 2], n3 = elementConn[base + 3];
    const i0 = n0 * 3, i1 = n1 * 3, i2 = n2 * 3, i3 = n3 * 3;
    const e01x = nodeCoordsF64[i1] - nodeCoordsF64[i0], e01y = nodeCoordsF64[i1 + 1] - nodeCoordsF64[i0 + 1], e01z = nodeCoordsF64[i1 + 2] - nodeCoordsF64[i0 + 2];
    const e02x = nodeCoordsF64[i2] - nodeCoordsF64[i0], e02y = nodeCoordsF64[i2 + 1] - nodeCoordsF64[i0 + 1], e02z = nodeCoordsF64[i2 + 2] - nodeCoordsF64[i0 + 2];
    const e03x = nodeCoordsF64[i3] - nodeCoordsF64[i0], e03y = nodeCoordsF64[i3 + 1] - nodeCoordsF64[i0 + 1], e03z = nodeCoordsF64[i3 + 2] - nodeCoordsF64[i0 + 2];

    const det6V =
      e01x * (e02y * e03z - e02z * e03y) -
      e01y * (e02x * e03z - e02z * e03x) +
      e01z * (e02x * e03y - e02y * e03x);

    const l01 = Math.hypot(e01x, e01y, e01z), l02 = Math.hypot(e02x, e02y, e02z), l03 = Math.hypot(e03x, e03y, e03z);
    const l12 = edgeLen(nodeCoordsF64, n1, n2), l13 = edgeLen(nodeCoordsF64, n1, n3), l23 = edgeLen(nodeCoordsF64, n2, n3);
    const maxProd = Math.max(l01 * l02 * l03, l01 * l12 * l13, l02 * l12 * l23, l03 * l13 * l23);
    const cornerScaledJac = maxProd > 1e-24 ? (SQRT2 * det6V) / maxProd : 0;

    let effectiveJac = cornerScaledJac;
    let isGaussInverted = false;
    if (elementType === "tet10") {
      const minGDet = minTet10GaussDet(nodeCoordsF64, elementConn, base);
      if (minGDet <= 1e-24) {
        isGaussInverted = true;
        effectiveJac = det6V > 1e-24 ? Math.max(-1, minGDet / det6V) : cornerScaledJac;
        if (effectiveJac >= 0) effectiveJac = -1e-4;
      } else if (det6V > 1e-24) {
        effectiveJac = cornerScaledJac * Math.min(1, minGDet / det6V);
      }
    }

    elementQuality[e] = Math.max(-1, Math.min(1, effectiveJac));
    if (effectiveJac < minScaledJacobian) minScaledJacobian = effectiveJac;
    if (det6V <= 1e-24 || isGaussInverted) { invertedElementCount += 1; maxAspectRatio = Math.max(maxAspectRatio, 1e6); continue; }

    const totalArea =
      triArea(nodeCoordsF64, n0, n1, n2) + triArea(nodeCoordsF64, n0, n1, n3) +
      triArea(nodeCoordsF64, n1, n2, n3) + triArea(nodeCoordsF64, n2, n0, n3);
    const inradius = totalArea > 1e-24 ? (3 * (det6V / 6)) / totalArea : 0;
    const lMax = Math.max(l01, l02, l03, l12, l13, l23);
    const aspectRatio = inradius > 1e-24 ? lMax / (TWO_SQRT6 * inradius) : 1e6;
    if (aspectRatio > maxAspectRatio) maxAspectRatio = aspectRatio;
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

export interface BoundarySkinExtraction {
  boundaryTriIndices: Uint32Array;
  boundaryTriToElement: Uint32Array;
  triKeyToBoundaryIdx: Map<string, number>;
}

export function extractBoundarySkin(elementConn: Int32Array, elementType: "tet4" | "tet10"): BoundarySkinExtraction {
  const stride = elementType === "tet10" ? 10 : 4;
  const elementCount = Math.floor(elementConn.length / stride);
  const faceMap = new Map<string, { a: number; b: number; c: number; elemIdx: number; count: number }>();

  for (let e = 0; e < elementCount; e += 1) {
    const base = e * stride;
    for (let f = 0; f < 4; f += 1) {
      const [la, lb, lc] = TET_LOCAL_FACES[f];
      const a = elementConn[base + la], b = elementConn[base + lb], c = elementConn[base + lc];
      const key = canonicalTriKey(a, b, c);
      const existing = faceMap.get(key);
      if (existing) existing.count += 1;
      else faceMap.set(key, { a, b, c, elemIdx: e, count: 1 });
    }
  }

  let exteriorCount = 0;
  for (const slot of faceMap.values()) if (slot.count === 1) exteriorCount += 1;

  const boundaryTriIndices = new Uint32Array(exteriorCount * 3);
  const boundaryTriToElement = new Uint32Array(exteriorCount);
  const triKeyToBoundaryIdx = new Map<string, number>();

  let triIdx = 0;
  for (const [key, slot] of faceMap) {
    if (slot.count !== 1) continue;
    const base = triIdx * 3;
    boundaryTriIndices[base] = slot.a;
    boundaryTriIndices[base + 1] = slot.b;
    boundaryTriIndices[base + 2] = slot.c;
    boundaryTriToElement[triIdx] = slot.elemIdx;
    triKeyToBoundaryIdx.set(key, triIdx);
    triIdx += 1;
  }
  return { boundaryTriIndices, boundaryTriToElement, triKeyToBoundaryIdx };
}
