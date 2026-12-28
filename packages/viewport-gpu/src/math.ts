import type { Transform3D, Vec3 } from "@g3d/core-contracts";

export function hexToRgba(hex: string, opacity = 1): [number, number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean.split("").map((c) => c + c).join("")
      : clean.padEnd(6, "0");
  const num = Number.parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(num)) return [0.62, 0.66, 0.71, opacity];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255, opacity];
}

export function mat4Identity(out = new Float32Array(16)): Float32Array {
  out.fill(0);
  out[0] = 1;
  out[5] = 1;
  out[10] = 1;
  out[15] = 1;
  return out;
}

export function mat4Multiply(
  a: Float32Array,
  b: Float32Array,
  out = new Float32Array(16)
): Float32Array {
  for (let col = 0; col < 4; col += 1) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

export function mat4FromTransform(t: Transform3D, out = new Float32Array(16)): Float32Array {
  const [px, py, pz] = t.position;
  const [qx, qy, qz, qw] = t.rotation;
  const [sx, sy, sz] = t.scale;

  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
  const xx = qx * x2, xy = qx * y2, xz = qx * z2;
  const yy = qy * y2, yz = qy * z2, zz = qz * z2;
  const wx = qw * x2, wy = qw * y2, wz = qw * z2;

  out[0] = (1 - (yy + zz)) * sx;
  out[1] = (xy + wz) * sx;
  out[2] = (xz - wy) * sx;
  out[3] = 0;

  out[4] = (xy - wz) * sy;
  out[5] = (1 - (xx + zz)) * sy;
  out[6] = (yz + wx) * sy;
  out[7] = 0;

  out[8] = (xz + wy) * sz;
  out[9] = (yz - wx) * sz;
  out[10] = (1 - (xx + yy)) * sz;
  out[11] = 0;

  out[12] = px;
  out[13] = py;
  out[14] = pz;
  out[15] = 1;
  return out;
}

export function mat4NormalFromModel(m: Float32Array, out = new Float32Array(16)): Float32Array {
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[4], a11 = m[5], a12 = m[6];
  const a20 = m[8], a21 = m[9], a22 = m[10];

  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;

  let det = a00 * b01 + a01 * b11 + a02 * b21;
  if (Math.abs(det) < 1e-12) return mat4Identity(out);
  det = 1 / det;

  out.fill(0);
  out[0] = b01 * det;
  out[4] = b11 * det;
  out[8] = b21 * det;
  out[1] = (-a22 * a01 + a02 * a21) * det;
  out[5] = (a22 * a00 - a02 * a20) * det;
  out[9] = (-a21 * a00 + a01 * a20) * det;
  out[2] = (a12 * a01 - a02 * a11) * det;
  out[6] = (-a12 * a00 + a02 * a10) * det;
  out[10] = (a11 * a00 - a01 * a10) * det;
  out[15] = 1;
  return out;
}

export function mat4LookAt(
  eye: Vec3,
  target: Vec3,
  up: Vec3 = [0, 1, 0],
  out = new Float32Array(16)
): Float32Array {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz);
  if (len < 1e-9) { zz = 1; len = 1; }
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz);
  if (len < 1e-9) { xx = 1; xy = 0; xz = 0; } else { xx /= len; xy /= len; xz /= len; }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx; out[4] = xy; out[8] = xz; out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[1] = yx; out[5] = yy; out[9] = yz; out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[2] = zx; out[6] = zy; out[10] = zz; out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[3] = 0;  out[7] = 0;  out[11] = 0;  out[15] = 1;
  return out;
}

export function mat4Perspective(
  fovYRad: number,
  aspect: number,
  near: number,
  far: number,
  depthZeroToOne: boolean,
  out = new Float32Array(16)
): Float32Array {
  out.fill(0);
  const f = 1 / Math.tan(fovYRad * 0.5);
  const nf = 1 / (near - far);
  out[0] = f / Math.max(aspect, 1e-4);
  out[5] = f;
  out[11] = -1;
  if (depthZeroToOne) {
    out[10] = far * nf;
    out[14] = far * near * nf;
  } else {
    out[10] = (far + near) * nf;
    out[14] = 2 * far * near * nf;
  }
  return out;
}

export function unpackPickRgba(
  r: number,
  g: number,
  b: number,
  a: number
): { bodySlot: number; faceId: number } | null {
  const packed = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  if (packed === 0) return null;
  const bodySlot = (packed >>> 20) & 0xfff;
  if (bodySlot === 0) return null;
  const faceId = packed & 0xfffff;
  return { bodySlot, faceId };
}
