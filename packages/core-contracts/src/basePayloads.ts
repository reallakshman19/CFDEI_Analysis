import type { Vec3 } from "./math3d";

export interface MeshBufferPayload {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  uvs?: Float32Array;
  faceGroupIds?: Uint32Array;
  edgePositions?: Float32Array;
  edgeGroupIds?: Uint32Array;
}

export interface ModalModeSummary {
  residualNorm?:number;
  modeIndex: number;
  frequencyHz: number;
  omegaRadS: number;
  participationFactors: Vec3;
  effectiveMassKg: Vec3;
  effectiveMassRatio: Vec3;
}
