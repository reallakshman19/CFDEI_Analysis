import { postWorkerMessage, type MeshBufferPayload, type WorkerRequest, type WorkerResponse } from "@g3d/core-contracts";

export interface BenchmarkBuildRequest {
  targetTriangles: number;
  sizeMeters?: number;
}

export interface BenchmarkBuildResult {
  mesh: MeshBufferPayload;
  buildTimeMs: number;
  triangleCount: number;
}

function buildSubdividedBox(targetTriangles: number, size: number): MeshBufferPayload {
  const n = Math.max(1, Math.ceil(Math.sqrt(targetTriangles / 12)));
  const vertsPerFace = (n + 1) * (n + 1);
  const trisPerFace = n * n * 2;
  const positions = new Float32Array(vertsPerFace * 6 * 3);
  const normals = new Float32Array(vertsPerFace * 6 * 3);
  const indices = new Uint32Array(trisPerFace * 6 * 3);
  const faceGroupIds = new Uint32Array(trisPerFace * 6);

  const half = size * 0.5;
  const faces: Array<{ id: number; n: [number, number, number]; u: [number, number, number]; v: [number, number, number] }> = [
    { id: 1, n: [0, 0, 1],  u: [1, 0, 0],  v: [0, 1, 0] },
    { id: 2, n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
    { id: 3, n: [1, 0, 0],  u: [0, 0, -1], v: [0, 1, 0] },
    { id: 4, n: [-1, 0, 0], u: [0, 0, 1],  v: [0, 1, 0] },
    { id: 5, n: [0, 1, 0],  u: [1, 0, 0],  v: [0, 0, -1] },
    { id: 6, n: [0, -1, 0], u: [1, 0, 0],  v: [0, 0, 1] },
  ];

  let vOffset = 0, tOffset = 0;
  for (const face of faces) {
    const faceVertStart = vOffset;
    for (let j = 0; j <= n; j += 1) {
      const tv = (j / n) * 2 - 1;
      for (let i = 0; i <= n; i += 1) {
        const tu = (i / n) * 2 - 1;
        const p3 = vOffset * 3;
        positions[p3]     = (face.n[0] + face.u[0] * tu + face.v[0] * tv) * half;
        positions[p3 + 1] = (face.n[1] + face.u[1] * tu + face.v[1] * tv) * half;
        positions[p3 + 2] = (face.n[2] + face.u[2] * tu + face.v[2] * tv) * half;
        normals[p3] = face.n[0]; normals[p3 + 1] = face.n[1]; normals[p3 + 2] = face.n[2];
        vOffset += 1;
      }
    }
    const row = n + 1;
    for (let j = 0; j < n; j += 1) {
      for (let i = 0; i < n; i += 1) {
        const a = faceVertStart + j * row + i, b = a + 1, c = a + row, d = c + 1;
        const i0 = tOffset * 3;
        indices[i0] = a; indices[i0 + 1] = b; indices[i0 + 2] = d;
        faceGroupIds[tOffset++] = face.id;
        const i1 = tOffset * 3;
        indices[i1] = a; indices[i1 + 1] = d; indices[i1 + 2] = c;
        faceGroupIds[tOffset++] = face.id;
      }
    }
  }

  const h = half;
  const edgePositions = new Float32Array([
    -h,-h,-h, h,-h,-h,  h,-h,-h, h,-h,h,  h,-h,h, -h,-h,h,  -h,-h,h, -h,-h,-h,
    -h,h,-h,  h,h,-h,   h,h,-h,  h,h,h,   h,h,h,  -h,h,h,   -h,h,h,  -h,h,-h,
    -h,-h,-h, -h,h,-h,  h,-h,-h, h,h,-h,  h,-h,h, h,h,h,    -h,-h,h, -h,h,h,
  ]);
  const edgeGroupIds = new Uint32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  return { positions, normals, indices, faceGroupIds, edgePositions, edgeGroupIds };
}

self.onmessage = (ev: MessageEvent<WorkerRequest<"buildBenchmark", BenchmarkBuildRequest>>) => {
  const { reqId, payload } = ev.data;
  const t0 = performance.now();
  const mesh = buildSubdividedBox(payload.targetTriangles || 1_000_000, payload.sizeMeters ?? 2.0);
  const response: WorkerResponse<BenchmarkBuildResult> = {
    reqId, kind: "response", ok: true,
    result: { mesh, buildTimeMs: performance.now() - t0, triangleCount: mesh.indices.length / 3 },
  };
  postWorkerMessage(response, [
    mesh.positions.buffer as ArrayBuffer, mesh.normals.buffer as ArrayBuffer, mesh.indices.buffer as ArrayBuffer,
    mesh.faceGroupIds!.buffer as ArrayBuffer, mesh.edgePositions!.buffer as ArrayBuffer, mesh.edgeGroupIds!.buffer as ArrayBuffer,
  ]);
};
