import type { DisplayUnit, Mat4, Vec3 } from "./math3d";
import type { MeshBufferPayload } from "./basePayloads";
import type { CameraState, MaterialSpec, MetadataMap } from "./sceneModel";

export interface ExportMeshNode {
  nodeId: string;
  name: string;
  parentId: string | null;
  worldMatrix: Mat4; // Column-major 4x4 Float64 matrix in Y-up meters
  material: MaterialSpec;
  mesh: MeshBufferPayload;
  metadata?: MetadataMap;
}

export interface ExportScenePayload {
  documentName: string;
  displayUnit: DisplayUnit;
  nodes: ExportMeshNode[];
  camera?: CameraState;
}

export interface GlbExportOptions {
  format: "glb";
  binary: true;
  embedMetadataExtras: boolean;
  coordinateUnit: "m"; // glTF 2.0 mandates Y-up meters
  optimizeQuantization?: boolean;
}

export interface DwfExportOptions {
  format: "dwf";
  container: "dwf" | "dwfx";
  cadUpAxis: "Z_UP" | "Y_UP";
  outputUnit: DisplayUnit;
  includeEdgeWireframe: boolean;
  includeOrthographicViews?: boolean;
  sectionPlanes?: Array<{ normal: Vec3; constant: number }>;
  compressionLevel: 0 | 6 | 9;
}

export interface ExportAuditReport {
  nodeCount: number;
  triangleCount: number;
  nonManifoldNodeIds: string[];
  zeroVolumeNodeIds: string[];
  warnings: string[];
  byteLength: number;
  elapsedMs: number;
}

export interface ExportResult {
  filename: string;
  mimeType: "model/gltf-binary" | "model/vnd.dwf";
  bytes: Uint8Array;
  audit: ExportAuditReport;
}

export interface ExportPort {
  exportGlb(
    scene: ExportScenePayload,
    options: GlbExportOptions,
    onProgress?: (pct: number) => void
  ): Promise<ExportResult>;
  exportDwf(
    scene: ExportScenePayload,
    options: DwfExportOptions,
    onProgress?: (pct: number) => void
  ): Promise<ExportResult>;
}
