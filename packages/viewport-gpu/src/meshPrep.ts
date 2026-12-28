import type { MeshBufferPayload } from "@g3d/core-contracts";
import type { PreparedGpuMesh } from "./types";

const UNASSIGNED = 0xffffffff;

export function prepareMeshForGpu(mesh: MeshBufferPayload): PreparedGpuMesh {
  const vertexCount = Math.floor(mesh.positions.length / 3);
  const triangleCount = Math.floor(mesh.indices.length / 3);
  const edgeVertexCount = mesh.edgePositions ? Math.floor(mesh.edgePositions.length / 3) : 0;

  if (!mesh.faceGroupIds || mesh.faceGroupIds.length !== triangleCount) {
    return {
      positions: mesh.positions,
      normals: mesh.normals,
      vertexFaceIds: new Uint32Array(vertexCount),
      indices: mesh.indices,
      triangleCount,
      edgePositions: mesh.edgePositions,
      edgeVertexCount,
    };
  }

  const vertexFaceIds = new Uint32Array(vertexCount);
  vertexFaceIds.fill(UNASSIGNED);

  let needsUnshare = false;
  const { indices, faceGroupIds } = mesh;

  for (let t = 0; t < triangleCount; t += 1) {
    const fg = faceGroupIds[t] & 0xfffff;
    const base = t * 3;
    for (let k = 0; k < 3; k += 1) {
      const vi = indices[base + k];
      const existing = vertexFaceIds[vi];
      if (existing === UNASSIGNED) {
        vertexFaceIds[vi] = fg;
      } else if (existing !== fg) {
        needsUnshare = true;
        break;
      }
    }
    if (needsUnshare) break;
  }

  if (!needsUnshare) {
    for (let i = 0; i < vertexCount; i += 1) {
      if (vertexFaceIds[i] === UNASSIGNED) vertexFaceIds[i] = 0;
    }
    return {
      positions: mesh.positions,
      normals: mesh.normals,
      vertexFaceIds,
      indices: mesh.indices,
      triangleCount,
      edgePositions: mesh.edgePositions,
      edgeVertexCount,
    };
  }

  const expandedCount = triangleCount * 3;
  const outPos = new Float32Array(expandedCount * 3);
  const outNorm = new Float32Array(expandedCount * 3);
  const outFaceIds = new Uint32Array(expandedCount);
  const outIdx = new Uint32Array(expandedCount);

  for (let t = 0; t < triangleCount; t += 1) {
    const fg = faceGroupIds[t] & 0xfffff;
    const triBase = t * 3;
    for (let k = 0; k < 3; k += 1) {
      const dst = triBase + k;
      const src = indices[dst] * 3;
      const dst3 = dst * 3;
      outPos[dst3] = mesh.positions[src];
      outPos[dst3 + 1] = mesh.positions[src + 1];
      outPos[dst3 + 2] = mesh.positions[src + 2];
      outNorm[dst3] = mesh.normals[src];
      outNorm[dst3 + 1] = mesh.normals[src + 1];
      outNorm[dst3 + 2] = mesh.normals[src + 2];
      outFaceIds[dst] = fg;
      outIdx[dst] = dst;
    }
  }

  return {
    positions: outPos,
    normals: outNorm,
    vertexFaceIds: outFaceIds,
    indices: outIdx,
    triangleCount,
    edgePositions: mesh.edgePositions,
    edgeVertexCount,
  };
}
