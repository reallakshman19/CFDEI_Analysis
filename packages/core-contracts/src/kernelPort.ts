import type { Vec3 } from "./math3d";
import type { MeshBufferPayload } from "./basePayloads";
import type { Generic3dDocument } from "./sceneModel";

export type { MeshBufferPayload };

export type AnalyticSurfaceKind =
  | "plane"
  | "cylinder"
  | "cone"
  | "sphere"
  | "torus"
  | "bspline"
  | "other";

export interface FaceTopologyRecord {
  faceId: number;
  surfaceKind: AnalyticSurfaceKind;
  areaM2: number;
  centroid: Vec3;
  normalHint?: Vec3;
  signature?: string;
}

export interface EdgeTopologyRecord {
  edgeId: number;
  lengthM: number;
  isClosed: boolean;
  adjacentFaceIds: number[];
  signature?: string;
}

export interface TopologyMapPayload {
  faces: FaceTopologyRecord[];
  edges: EdgeTopologyRecord[];
}

export interface SolidInvariants {
  watertight: boolean;
  manifold: boolean;
  triangleCount: number;
  volumeM3: number;
  surfaceAreaM2: number;
  boundsMin: Vec3;
  boundsMax: Vec3;
}

export interface SolidKernelCapabilities {
  kernelId: "occt" | "manifold" | "sculta" | string;
  license: "LGPL-2.1" | "Apache-2.0" | "MIT" | "GPL-3.0";
  supportsAnalyticFillet: boolean;
  supportsShell: boolean;
  supportsScriptNode: boolean;
  supportsBRepExport?: boolean;
  supportsStepExchange?: boolean;
  supportsClashCheck?: boolean;
}

export interface EvaluateNodeResult {
  mesh: MeshBufferPayload;
  invariants: SolidInvariants;
  contentHash: string;
  topology?: TopologyMapPayload;
  brepBytes?: Uint8Array;
}

export interface ClashPairResult {
  nodeA: string;
  nodeB: string;
  classification: "clear" | "touching" | "interference";
  minDistanceM: number;
  interferenceVolumeM3?: number;
}

export interface SolidKernelPort {
  readonly capabilities: SolidKernelCapabilities;
  init(): Promise<void>;
  evaluateNode(
    doc: Generic3dDocument,
    nodeId: string,
    signal?: AbortSignal
  ): Promise<EvaluateNodeResult>;
  exportBRep?(
    doc: Generic3dDocument,
    nodeId: string,
    format: "brep" | "step",
    signal?: AbortSignal
  ): Promise<Uint8Array>;
  checkClashes?(
    doc: Generic3dDocument,
    nodeIds: string[],
    signal?: AbortSignal
  ): Promise<ClashPairResult[]>;
  dispose(): Promise<void>;
}
