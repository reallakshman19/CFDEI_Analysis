import type { MeshBufferPayload, Vec3 } from "@g3d/core-contracts";

export interface StlBounds {
  min: Vec3;
  max: Vec3;
  triangleCount: number;
}

export function computeMeshBoundsAndStl(
  solidName: string,
  mesh?: MeshBufferPayload
): { stlText: string; bounds: StlBounds; resolvedMesh: MeshBufferPayload } {
  const cleanName = solidName.replace(/[^A-Za-z0-9_]/g, "_") || "obstacle";

  // Fallback unit 0.2m cube if no CAD solid is active in scene
  if (!mesh || mesh.indices.length < 3 || mesh.positions.length < 9) {
    const h = 0.1;
    const cubePos = new Float32Array([
      -h,-h,-h, h,-h,-h, h,h,-h, -h,h,-h,
      -h,-h,h,  h,-h,h,  h,h,h,  -h,h,h,
    ]);
    const cubeIdx = new Uint32Array([
      0,2,1, 0,3,2,  4,5,6, 4,6,7,  0,1,5, 0,5,4,
      2,3,7, 2,7,6,  0,4,7, 0,7,3,  1,2,6, 1,6,5,
    ]);
    return computeMeshBoundsAndStl(cleanName, {
      positions: cubePos,
      normals: new Float32Array(cubePos.length),
      indices: cubeIdx,
    });
  }

  const pos = mesh.positions;
  const idx = mesh.indices;
  const triCount = Math.floor(idx.length / 3);
  const lines: string[] = [`solid ${cleanName}`];

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (let t = 0; t < triCount; t += 1) {
    const i0 = idx[t * 3] * 3;
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;
    const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2];
    const bx = pos[i1], by = pos[i1 + 1], bz = pos[i1 + 2];
    const cx = pos[i2], cy = pos[i2 + 1], cz = pos[i2 + 2];

    for (const [x, y, z] of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }

    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nLen = Math.hypot(nx, ny, nz) || 1;

    lines.push(
      `  facet normal ${(nx / nLen).toExponential(6)} ${(ny / nLen).toExponential(6)} ${(nz / nLen).toExponential(6)}`,
      "    outer loop",
      `      vertex ${ax.toExponential(6)} ${ay.toExponential(6)} ${az.toExponential(6)}`,
      `      vertex ${bx.toExponential(6)} ${by.toExponential(6)} ${bz.toExponential(6)}`,
      `      vertex ${cx.toExponential(6)} ${cy.toExponential(6)} ${cz.toExponential(6)}`,
      "    endloop",
      "  endfacet"
    );
  }
  lines.push(`endsolid ${cleanName}\n`);

  return {
    stlText: lines.join("\n"),
    bounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      triangleCount: triCount,
    },
    resolvedMesh: mesh,
  };
}
