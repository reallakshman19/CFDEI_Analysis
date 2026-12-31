import type {
  CameraState,
  FeaConstraint,
  FeaLoad,
  MeshBufferPayload,
  TopologyMapPayload,
  Transform3D,
  Vec3,
  VolumeMeshPayload,
} from "@g3d/core-contracts";
import type { FeaScalarFieldKind } from "./feaPostProcess";
import type { FeaProbeHit } from "./feaProbe";
import type { PipingPickHit } from "./pipingOverlayLayer";

export interface PreparedGpuMesh {
  positions: Float32Array;
  normals: Float32Array;
  vertexFaceIds: Uint32Array;
  indices: Uint32Array;
  triangleCount: number;
  edgePositions?: Float32Array;
  edgeVertexCount: number;
}

export interface FeaHotspotAnchor {
  kind: "max" | "min";
  nodeIndex: number;
  value: number;
  undeformedPos: Vec3;
  displacementVecM: Vec3;
}

export interface FeaHotspotPair {
  max: FeaHotspotAnchor;
  min: FeaHotspotAnchor;
}

export interface PinnedFeaProbe {
  id: string;
  label: string;
  boundaryTriIndex: number;
  elementId: number;
  barycentric: [number, number, number];
  undeformedPos: Vec3;
  displacementVecM: Vec3;
  displacementMagM: number;
  vonMisesPa: number;
  safetyFactor: number;
  elementQuality: number;
}

export interface ProjectedPinnedProbe {
  probe: PinnedFeaProbe;
  deformedPos: Vec3;
  cssX: number;
  cssY: number;
  visible: boolean;
  clipped: boolean;
}

export type ViewportBackendKind = "three-webgl2" | "webgpu" | "webgl2";
export type StandardViewPreset = "iso" | "front" | "back" | "left" | "right" | "top" | "bottom";
export type GizmoMode = "off" | "translate" | "rotate" | "scale";
export type GizmoSpace = "world" | "local";
export type PickFilterMode = "face" | "edge" | "body";
export type FeaAnimationMode = "off" | "static_ramp" | "modal_harmonic";
export type PipingToolMode = "select" | "draw" | "move_node";

export interface PipingDrawOptions {
  fromNodeId: string | null;
  outerDiameterMm: number;
  gridSnapM: number;
  planeMode: "horizontal" | "vertical";
  axisLock: "auto" | "X" | "Y" | "Z" | "free";
}

export interface PipingDrawPreviewInfo {
  active: boolean;
  startM: Vec3;
  endM: Vec3;
  deltaM: Vec3;
  lengthM: number;
  axisLabel: string;
  snapNodeId: string | null;
  snapNodeLabel: string | null;
}

export interface PipingDrawCommit {
  fromNodeId: string | null;
  startM: Vec3;
  endM: Vec3;
  deltaM: Vec3;
  snapNodeId: string | null;
}

export interface ViewportMaterialVisual {
  baseColorHex: string;
  opacity?: number;
  metallic?: number;
  roughness?: number;
}

export interface ViewportMeshOptions {
  transform: Transform3D;
  material?: ViewportMaterialVisual;
  visible?: boolean;
  topology?: TopologyMapPayload;
}

export interface ViewportPickHit {
  nodeId: string;
  /** Persistent 1-based B-Rep faceId (0 if body/edge-only hit) */
  faceId: number;
  /** Persistent 1-based B-Rep edgeId when hovering/clicking an edge */
  edgeId?: number;
  worldPoint?: Vec3;
  worldNormal?: Vec3;
}

export interface ViewportSelectionHighlight {
  selectedNodeId: string | null;
  selectedFaceId: number;
  selectedEdgeId: number;
  hoveredNodeId: string | null;
  hoveredFaceId: number;
  hoveredEdgeId: number;
}

export interface ViewportClipPlane {
  enabled: boolean;
  normal: Vec3;
  offset: number;
}

export interface ViewportFeaStyle {
  field: FeaScalarFieldKind;
  minVal: number;
  maxVal: number;
  deformScale: number;
  isoBands: number;
  yieldThresholdPa: number;
  invertColormap: boolean;
  showUndeformedEdges: boolean;
  showMeshWireframe?: boolean;
  showHotspots?: boolean;
}

export interface ViewportFrameStats {
  backend: ViewportBackendKind;
  fps: number;
  frameTimeMs: number;
  triangleCount: number;
  meshCount: number;
  lastPickMs: number;
  projection: "perspective" | "orthographic";
}

export interface ProjectedHotspot {
  kind: "max" | "min";
  value: number;
  nodeIndex: number;
  cssX: number;
  cssY: number;
  visible: boolean;
}

export interface BcGlyphSceneSpec {
  constraints: readonly FeaConstraint[];
  loads: readonly FeaLoad[];
  faceLookup: ReadonlyMap<string, { centroid: Vec3; normal: Vec3; areaM2: number }>;
  modelRadiusM: number;
}

export interface ViewportCallbacks {
  onContextLost?: (lost:boolean)=>void;
  onCameraCommit?: (camera: CameraState) => void;
  /** Fired every rendered frame with inverse camera quaternion [x,y,z,w] for zero-React ViewCube sync */
  onCameraOrientation?: (invQuat: [number, number, number, number], projection: "perspective" | "orthographic") => void;
  onHoverChange?: (hit: ViewportPickHit | null) => void;
  onHoverWorldPoint?: (pt: Vec3 | null) => void;
  onPickClick?: (hit: ViewportPickHit | null, additive: boolean) => void;
  onTransformTransient?: (nodeId: string, transform: Transform3D) => void;
  onTransformCommit?: (nodeId: string, transform: Transform3D) => void;
  onFeaProbe?: (hit: FeaProbeHit | null, cssX: number, cssY: number) => void;
  onFeaPinClick?: (hit: FeaProbeHit, mesh: VolumeMeshPayload) => void;
  onPinnedProbesProject?: (projected: ProjectedPinnedProbe[]) => void;
  onHotspotsProject?: (hotspots: ProjectedHotspot[]) => void;
  onPipingPickClick?: (hit: PipingPickHit | null) => void;
  onPipingDrawPreview?: (info: PipingDrawPreviewInfo | null) => void;
  onPipingDrawCommit?: (commit: PipingDrawCommit) => void;
  onPipingNodeMoveCommit?: (nodeId: string, positionM: Vec3) => void;
  onStats?: (stats: ViewportFrameStats) => void;
}

export type ViewportMeshInput = MeshBufferPayload;

export type { PipingPickHit };
