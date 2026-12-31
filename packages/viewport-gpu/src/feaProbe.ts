import type { FeaResultPayload, Vec3, VolumeMeshPayload } from "@g3d/core-contracts";

export interface FeaProbeHit {
  boundaryTriIndex: number;
  elementId: number;
  worldPos: Vec3;
  vonMisesPa: number;
  displacementVecM: Vec3;
  displacementMagM: number;
  safetyFactor: number;
  elementQuality: number;
  barycentric: [number, number, number];
}

export function packTriIdRgba(triIndex: number): [number, number, number, number] {
  const id = (triIndex + 1) >>> 0;
  return [(id >>> 24) & 0xff, (id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff];
}

export function unpackTriIdRgba(r: number, g: number, b: number, a: number): number | null {
  const packed = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  return packed === 0 ? null : packed - 1;
}

export function mat4Invert(m: Float32Array, out = new Float32Array(16)): Float32Array | null {
  const a00 = m[0],  a01 = m[1],  a02 = m[2],  a03 = m[3];
  const a10 = m[4],  a11 = m[5],  a12 = m[6],  a13 = m[7];
  const a20 = m[8],  a21 = m[9],  a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-18) return null;
  const inv = 1 / det;

  out[0]  = (a11 * b11 - a12 * b10 + a13 * b09) * inv;
  out[1]  = (a02 * b10 - a01 * b11 - a03 * b09) * inv;
  out[2]  = (a31 * b05 - a32 * b04 + a33 * b03) * inv;
  out[3]  = (a22 * b04 - a21 * b05 - a23 * b03) * inv;
  out[4]  = (a12 * b08 - a10 * b11 - a13 * b07) * inv;
  out[5]  = (a00 * b11 - a02 * b08 + a03 * b07) * inv;
  out[6]  = (a32 * b02 - a30 * b05 - a33 * b01) * inv;
  out[7]  = (a20 * b05 - a22 * b02 + a23 * b01) * inv;
  out[8]  = (a10 * b10 - a11 * b08 + a13 * b06) * inv;
  out[9]  = (a01 * b08 - a00 * b10 - a03 * b06) * inv;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * inv;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * inv;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * inv;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * inv;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * inv;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * inv;
  return out;
}

function unprojectNdc(invViewProj: Float32Array, x: number, y: number, z: number): Vec3 {
  const rx = invViewProj[0] * x + invViewProj[4] * y + invViewProj[8] * z + invViewProj[12];
  const ry = invViewProj[1] * x + invViewProj[5] * y + invViewProj[9] * z + invViewProj[13];
  const rz = invViewProj[2] * x + invViewProj[6] * y + invViewProj[10] * z + invViewProj[14];
  const rw = invViewProj[3] * x + invViewProj[7] * y + invViewProj[11] * z + invViewProj[15];
  const invW = Math.abs(rw) > 1e-12 ? 1 / rw : 1;
  return [rx * invW, ry * invW, rz * invW];
}

export function unprojectCursorRay(
  cssX: number,
  cssY: number,
  cssWidth: number,
  cssHeight: number,
  viewProj: Float32Array,
  depthZeroToOne: boolean
): { origin: Vec3; dir: Vec3 } | null {
  const inv = mat4Invert(viewProj);
  if (!inv) return null;

  const ndcX = (cssX / Math.max(1, cssWidth)) * 2 - 1;
  const ndcY = 1 - (cssY / Math.max(1, cssHeight)) * 2;
  const nearZ = depthZeroToOne ? 0 : -1;

  const pNear = unprojectNdc(inv, ndcX, ndcY, nearZ);
  const pFar = unprojectNdc(inv, ndcX, ndcY, 1);

  const dx = pFar[0] - pNear[0], dy = pFar[1] - pNear[1], dz = pFar[2] - pNear[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-12) return null;
  return { origin: pNear, dir: [dx / len, dy / len, dz / len] };
}

export function computeRayTriangleBarycentric(
  origin: Vec3,
  dir: Vec3,
  p0: Vec3,
  p1: Vec3,
  p2: Vec3
): [number, number, number] {
  const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
  const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];

  const hx = dir[1] * e2z - dir[2] * e2y;
  const hy = dir[2] * e2x - dir[0] * e2z;
  const hz = dir[0] * e2y - dir[1] * e2x;

  const det = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(det) < 1e-12) return [1 / 3, 1 / 3, 1 / 3];

  const invDet = 1 / det;
  const sx = origin[0] - p0[0], sy = origin[1] - p0[1], sz = origin[2] - p0[2];
  const u = (sx * hx + sy * hy + sz * hz) * invDet;

  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) * invDet;

  const w0 = Math.max(0, 1 - u - v);
  const w1 = Math.max(0, u);
  const w2 = Math.max(0, v);
  const sum = w0 + w1 + w2;
  if (sum <= 1e-12) return [1 / 3, 1 / 3, 1 / 3];
  return [w0 / sum, w1 / sum, w2 / sum];
}

export function evaluateFeaProbeAtTriangle(
  boundaryTriIndex: number,
  rayOrigin: Vec3,
  rayDir: Vec3,
  mesh: VolumeMeshPayload,
  result: FeaResultPayload,
  deformScale: number
): FeaProbeHit | null {
  const base = boundaryTriIndex * 3;
  if (base < 0 || base + 2 >= mesh.boundaryTriIndices.length) return null;

  const n0 = mesh.boundaryTriIndices[base];
  const n1 = mesh.boundaryTriIndices[base + 1];
  const n2 = mesh.boundaryTriIndices[base + 2];

  const deformedPos = (n: number): Vec3 => {
    const i3 = n * 3;
    return [
      mesh.nodeCoordsF64[i3] + result.nodalDisplacementF32[i3] * deformScale,
      mesh.nodeCoordsF64[i3 + 1] + result.nodalDisplacementF32[i3 + 1] * deformScale,
      mesh.nodeCoordsF64[i3 + 2] + result.nodalDisplacementF32[i3 + 2] * deformScale,
    ];
  };

  const p0 = deformedPos(n0), p1 = deformedPos(n1), p2 = deformedPos(n2);
  const [w0, w1, w2] = computeRayTriangleBarycentric(rayOrigin, rayDir, p0, p1, p2);

  const worldPos: Vec3 = [
    w0 * p0[0] + w1 * p1[0] + w2 * p2[0],
    w0 * p0[1] + w1 * p1[1] + w2 * p2[1],
    w0 * p0[2] + w1 * p1[2] + w2 * p2[2],
  ];

  const ux =
    w0 * result.nodalDisplacementF32[n0 * 3] +
    w1 * result.nodalDisplacementF32[n1 * 3] +
    w2 * result.nodalDisplacementF32[n2 * 3];
  const uy =
    w0 * result.nodalDisplacementF32[n0 * 3 + 1] +
    w1 * result.nodalDisplacementF32[n1 * 3 + 1] +
    w2 * result.nodalDisplacementF32[n2 * 3 + 1];
  const uz =
    w0 * result.nodalDisplacementF32[n0 * 3 + 2] +
    w1 * result.nodalDisplacementF32[n1 * 3 + 2] +
    w2 * result.nodalDisplacementF32[n2 * 3 + 2];

  const vonMisesPa =
    w0 * result.nodalVonMisesPaF32[n0] +
    w1 * result.nodalVonMisesPaF32[n1] +
    w2 * result.nodalVonMisesPaF32[n2];
  const safetyFactor =
    w0 * result.nodalSafetyFactorF32[n0] +
    w1 * result.nodalSafetyFactorF32[n1] +
    w2 * result.nodalSafetyFactorF32[n2];

  const elementId = mesh.boundaryTriToElement[boundaryTriIndex] ?? 0;
  const elementQuality = mesh.elementQuality[elementId] ?? 0;

  return {
    boundaryTriIndex,
    elementId,
    worldPos,
    vonMisesPa,
    displacementVecM: [ux, uy, uz],
    displacementMagM: Math.hypot(ux, uy, uz),
    safetyFactor,
    elementQuality,
    barycentric: [w0, w1, w2],
  };
}
