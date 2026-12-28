import type { MeshBufferPayload, PrimitiveNode } from "@g3d/core-contracts";

export function buildBoxPreviewMesh(node: PrimitiveNode): MeshBufferPayload {
  const [sx, sy, sz] = node.op.kind === "box" ? node.op.size : [1, 1, 1];
  const centered = node.op.kind === "box" ? (node.op.centered ?? true) : true;
  const x0 = centered ? -sx * 0.5 : 0, x1 = centered ? sx * 0.5 : sx;
  const y0 = centered ? -sy * 0.5 : 0, y1 = centered ? sy * 0.5 : sy;
  const z0 = centered ? -sz * 0.5 : 0, z1 = centered ? sz * 0.5 : sz;

  const positions = new Float32Array([
    x0,y0,z1, x1,y0,z1, x1,y1,z1, x0,y1,z1,
    x1,y0,z0, x0,y0,z0, x0,y1,z0, x1,y1,z0,
    x1,y0,z1, x1,y0,z0, x1,y1,z0, x1,y1,z1,
    x0,y0,z0, x0,y0,z1, x0,y1,z1, x0,y1,z0,
    x0,y1,z1, x1,y1,z1, x1,y1,z0, x0,y1,z0,
    x0,y0,z0, x1,y0,z0, x1,y0,z1, x0,y0,z1,
  ]);
  const normals = new Float32Array([
    0,0,1, 0,0,1, 0,0,1, 0,0,1,
    0,0,-1, 0,0,-1, 0,0,-1, 0,0,-1,
    1,0,0, 1,0,0, 1,0,0, 1,0,0,
    -1,0,0, -1,0,0, -1,0,0, -1,0,0,
    0,1,0, 0,1,0, 0,1,0, 0,1,0,
    0,-1,0, 0,-1,0, 0,-1,0, 0,-1,0,
  ]);
  const indices = new Uint32Array([
    0,1,2, 0,2,3,  4,5,6, 4,6,7,  8,9,10, 8,10,11,
    12,13,14, 12,14,15,  16,17,18, 16,18,19,  20,21,22, 20,22,23,
  ]);
  const faceGroupIds = new Uint32Array([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
  const edgePositions = new Float32Array([
    x0,y0,z0, x1,y0,z0,  x1,y0,z0, x1,y0,z1,  x1,y0,z1, x0,y0,z1,  x0,y0,z1, x0,y0,z0,
    x0,y1,z0, x1,y1,z0,  x1,y1,z0, x1,y1,z1,  x1,y1,z1, x0,y1,z1,  x0,y1,z1, x0,y1,z0,
    x0,y0,z0, x0,y1,z0,  x1,y0,z0, x1,y1,z0,  x1,y0,z1, x1,y1,z1,  x0,y0,z1, x0,y1,z1,
  ]);
  return { positions, normals, indices, faceGroupIds, edgePositions };
}
