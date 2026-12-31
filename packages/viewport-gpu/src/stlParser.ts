import type { MeshBufferPayload } from "@g3d/core-contracts";

export interface ParsedStlResult {
  mesh: MeshBufferPayload;
  triangleCount: number;
  format: "binary" | "ascii";
}

function computeFaceNormal(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number
): [number, number, number] {
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  return len > 1e-12 ? [nx / len, ny / len, nz / len] : [0, 1, 0];
}

function isBinaryStl(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 84) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triCount = view.getUint32(80, true);
  const expectedBytes = 84 + triCount * 50;
  if (expectedBytes === bytes.byteLength) return true;
  // Fallback heuristic: check if header starts with "solid" and contains "facet"
  const head = new TextDecoder("ascii").decode(bytes.subarray(0, Math.min(256, bytes.byteLength)));
  return !(head.trimStart().startsWith("solid") && head.includes("facet"));
}

export function parseStlBytes(bytes: Uint8Array, unitScaleToMeters = 0.001): ParsedStlResult {
  if (!bytes || bytes.byteLength < 15) {
    throw new Error("STL file is empty or too short.");
  }

  if (isBinaryStl(bytes)) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const triCount = view.getUint32(80, true);
    if (triCount === 0 || 84 + triCount * 50 > bytes.byteLength) {
      throw new Error(`Invalid or truncated binary STL (declared ${triCount} triangles, ${bytes.byteLength} bytes).`);
    }

    const positions = new Float32Array(triCount * 9);
    const normals = new Float32Array(triCount * 9);
    const indices = new Uint32Array(triCount * 3);
    const faceGroupIds = new Uint32Array(triCount);

    let offset = 84;
    for (let t = 0; t < triCount; t += 1) {
      const fnx = view.getFloat32(offset, true);
      const fny = view.getFloat32(offset + 4, true);
      const fnz = view.getFloat32(offset + 8, true);
      offset += 12;

      const ax = view.getFloat32(offset, true) * unitScaleToMeters;
      const ay = view.getFloat32(offset + 4, true) * unitScaleToMeters;
      const az = view.getFloat32(offset + 8, true) * unitScaleToMeters;
      const bx = view.getFloat32(offset + 12, true) * unitScaleToMeters;
      const by = view.getFloat32(offset + 16, true) * unitScaleToMeters;
      const bz = view.getFloat32(offset + 20, true) * unitScaleToMeters;
      const cx = view.getFloat32(offset + 24, true) * unitScaleToMeters;
      const cy = view.getFloat32(offset + 28, true) * unitScaleToMeters;
      const cz = view.getFloat32(offset + 32, true) * unitScaleToMeters;
      offset += 38; // 36 bytes vertices + 2 bytes attribute byte count

      const nLen = Math.hypot(fnx, fny, fnz);
      const [nx, ny, nz] =
        nLen > 1e-6 ? [fnx / nLen, fny / nLen, fnz / nLen] : computeFaceNormal(ax, ay, az, bx, by, bz, cx, cy, cz);

      const base = t * 9;
      positions[base] = ax; positions[base + 1] = ay; positions[base + 2] = az;
      positions[base + 3] = bx; positions[base + 4] = by; positions[base + 5] = bz;
      positions[base + 6] = cx; positions[base + 7] = cy; positions[base + 8] = cz;

      for (let k = 0; k < 3; k += 1) {
        normals[base + k * 3] = nx;
        normals[base + k * 3 + 1] = ny;
        normals[base + k * 3 + 2] = nz;
        indices[t * 3 + k] = t * 3 + k;
      }
      faceGroupIds[t] = 1;
    }

    return { mesh: { positions, normals, indices, faceGroupIds }, triangleCount: triCount, format: "binary" };
  }

  // ASCII STL parser
  const text = new TextDecoder("utf-8").decode(bytes);
  const vertRe = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;
  const rawVerts: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = vertRe.exec(text)) !== null) {
    rawVerts.push(
      Number(match[1]) * unitScaleToMeters,
      Number(match[2]) * unitScaleToMeters,
      Number(match[3]) * unitScaleToMeters
    );
  }
  const triCount = Math.floor(rawVerts.length / 9);
  if (triCount === 0) throw new Error("ASCII STL contains no valid triangle facets.");

  const positions = new Float32Array(triCount * 9);
  const normals = new Float32Array(triCount * 9);
  const indices = new Uint32Array(triCount * 3);
  const faceGroupIds = new Uint32Array(triCount);

  for (let t = 0; t < triCount; t += 1) {
    const b = t * 9;
    const ax = rawVerts[b], ay = rawVerts[b + 1], az = rawVerts[b + 2];
    const bx = rawVerts[b + 3], by = rawVerts[b + 4], bz = rawVerts[b + 5];
    const cx = rawVerts[b + 6], cy = rawVerts[b + 7], cz = rawVerts[b + 8];
    const [nx, ny, nz] = computeFaceNormal(ax, ay, az, bx, by, bz, cx, cy, cz);

    for (let k = 0; k < 9; k += 1) positions[b + k] = rawVerts[b + k];
    for (let k = 0; k < 3; k += 1) {
      normals[b + k * 3] = nx;
      normals[b + k * 3 + 1] = ny;
      normals[b + k * 3 + 2] = nz;
      indices[t * 3 + k] = t * 3 + k;
    }
    faceGroupIds[t] = 1;
  }

  return { mesh: { positions, normals, indices, faceGroupIds }, triangleCount: triCount, format: "ascii" };
}
