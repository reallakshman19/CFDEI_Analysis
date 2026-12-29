import type { LbmObstaclePreset, MeshBufferPayload } from "@g3d/core-contracts";

export interface VoxelMaskResult {
  mask: Uint8Array;
  solidVoxelCount: number;
  projectedAreaVoxels: number;
}

/**
 * Generates a 3D binary solid mask (nx * ny * nz) for either a parametric benchmark obstacle
 * or an active CAD MeshBufferPayload (via normalized AABB + triangle surface occupancy).
 */
export function buildLbmSolidMask(
  nx: number,
  ny: number,
  nz: number,
  preset: LbmObstaclePreset,
  customMesh?: MeshBufferPayload
): VoxelMaskResult {
  const mask = new Uint8Array(nx * ny * nz);
  const idx = (x: number, y: number, z: number) => (z * ny + y) * nx + x;

  // Top & bottom channel walls (y=0, y=ny-1) and front/back walls (z=0, z=nz-1)
  for (let z = 0; z < nz; z += 1) {
    for (let x = 0; x < nx; x += 1) {
      mask[idx(x, 0, z)] = 1;
      mask[idx(x, ny - 1, z)] = 1;
    }
  }
  if (nz > 3 && preset!=="periodic_channel") {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        mask[idx(x, y, 0)] = 1;
        mask[idx(x, y, nz - 1)] = 1;
      }
    }
  }

  let obstacleVoxels = 0;
  const cx = Math.floor(nx * 0.28);
  const cy = Math.floor(ny * 0.5);
  const rCyl = Math.max(2, Math.floor(ny * 0.16));

  if(preset==="periodic_channel")return {mask,solidVoxelCount:0,projectedAreaVoxels:1};
  if (preset === "active_cad" && customMesh && customMesh.indices.length >= 3) {
    const pos = customMesh.positions;
    const tris = customMesh.indices;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i] < minX) minX = pos[i]; if (pos[i] > maxX) maxX = pos[i];
      if (pos[i + 1] < minY) minY = pos[i + 1]; if (pos[i + 1] > maxY) maxY = pos[i + 1];
      if (pos[i + 2] < minZ) minZ = pos[i + 2]; if (pos[i + 2] > maxZ) maxZ = pos[i + 2];
    }
    const span = Math.max(1e-6, maxX - minX, maxY - minY, maxZ - minZ);
    const targetSpanVoxels = Math.max(4, Math.floor(Math.min(nx * 0.28, ny * 0.42)));
    const scale = targetSpanVoxels / span;
    const midX = 0.5 * (minX + maxX), midY = 0.5 * (minY + maxY), midZ = 0.5 * (minZ + maxZ);
    const cz = Math.floor(nz * 0.5);

    // Rasterize triangle surface points + centroids into voxel mask
    const triCount = Math.floor(tris.length / 3);
    const markWorld = (wx: number, wy: number, wz: number) => {
      const vx = Math.round(cx + (wx - midX) * scale);
      const vy = Math.round(cy + (wy - midY) * scale);
      const vz = Math.round(cz + (wz - midZ) * scale);
      if (vx > 2 && vx < nx - 3 && vy > 1 && vy < ny - 2 && vz >= 0 && vz < nz) {
        const k = idx(vx, vy, vz);
        if (mask[k] === 0) { mask[k] = 2; obstacleVoxels += 1; }
      }
    };

    for (let t = 0; t < triCount; t += 1) {
      const a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
      const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
      const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
      const cxp = pos[c], cyp = pos[c + 1], czp = pos[c + 2];
      markWorld(ax, ay, az);
      markWorld(bx, by, bz);
      markWorld(cxp, cyp, czp);
      markWorld((ax + bx + cxp) / 3, (ay + by + cyp) / 3, (az + bz + czp) / 3);
    }
  } else if (preset === "box") {
    const hw = Math.max(2, Math.floor(rCyl * 1.1));
    const hh = Math.max(2, Math.floor(rCyl * 1.0));
    for (let z = 1; z < Math.max(2, nz - 1); z += 1) {
      for (let y = cy - hh; y <= cy + hh; y += 1) {
        for (let x = cx - hw; x <= cx + hw; x += 1) {
          if (x > 2 && x < nx - 3 && y > 1 && y < ny - 2) {
            mask[idx(x, y, z)] = 2;
            obstacleVoxels += 1;
          }
        }
      }
    }
  } else if (preset === "heatsink_fins") {
    // Base block + 4 vertical cooling fins facing the airstream
    const xStart = cx - Math.max(2, Math.floor(nx * 0.06));
    const xEnd = cx + Math.max(4, Math.floor(nx * 0.14));
    const finCount = 4;
    const finSpanY = Math.max(6, Math.floor(ny * 0.56));
    const yBase = Math.floor((ny - finSpanY) * 0.5);
    for (let z = 1; z < Math.max(2, nz - 1); z += 1) {
      for (let y = yBase; y <= yBase + finSpanY; y += 1) {
        for (let x = xStart; x <= xEnd; x += 1) {
          const isBackplate = x <= xStart + 1;
          const relY = y - yBase;
          const pitch = Math.max(2, Math.floor(finSpanY / (finCount - 1)));
          const isFin = relY % pitch <= 1;
          if ((isBackplate || isFin) && y > 1 && y < ny - 2) {
            mask[idx(x, y, z)] = 2;
            obstacleVoxels += 1;
          }
        }
      }
    }
  } else {
    // Classic bluff cylinder (default)
    for (let z = (nz > 3 ? 1 : 0); z < (nz > 3 ? nz - 1 : nz); z += 1) {
      for (let y = 1; y < ny - 1; y += 1) {
        for (let x = 2; x < nx - 2; x += 1) {
          const dx = x - cx, dy = y - cy;
          if (dx * dx + dy * dy <= rCyl * rCyl) {
            mask[idx(x, y, z)] = 2;
            obstacleVoxels += 1;
          }
        }
      }
    }
  }

  // Compute frontal projected area (YZ plane) of obstacle voxels (mask === 2)
  let projectedAreaVoxels = 0;
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        if (mask[idx(x, y, z)] === 2) {
          projectedAreaVoxels += 1;
          break;
        }
      }
    }
  }

  return { mask, solidVoxelCount: obstacleVoxels, projectedAreaVoxels: Math.max(1, projectedAreaVoxels) };
}
