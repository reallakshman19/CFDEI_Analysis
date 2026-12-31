export { ViewportEngine } from "./viewportEngine";
export { CadCameraRig, getStandardViewVectors } from "./cameraRig";
export { CadStudioEnvironment } from "./cadEnvironment";
export { CadMeshLayer, extractTransformFromObject } from "./cadMeshLayer";
export { CadGizmoController } from "./gizmoController";
export { BcGlyphLayer } from "./bcGlyphLayer";
export { FeaRenderLayer } from "./feaRenderLayer";
export { extractFeaHotspots, projectFeaHotspots } from "./feaHotspots";
export type { FeaHotspotAnchor, FeaHotspotPair } from "./feaHotspots";
export { prepareMeshForGpu } from "./meshPrep";
export { generateBenchmarkMeshOffThread } from "./benchmarkClient";
export type { BenchmarkBuildResult } from "./benchmarkMeshWorker";
export { buildFeaSkinBuffers, FEA_POST_WGSL } from "./feaPostProcess";
export type { FeaPostProcessBuffers, FeaScalarFieldKind } from "./feaPostProcess";
export {
  computeRayTriangleBarycentric,
  evaluateFeaProbeAtTriangle,
  mat4Invert,
  packTriIdRgba,
  unpackTriIdRgba,
  unprojectCursorRay,
} from "./feaProbe";
export type { FeaProbeHit } from "./feaProbe";
export {
  computeDeformedPinPosition,
  createPinnedProbeFromHit,
  exportPinnedProbesCsv,
  projectPinnedProbes,
  projectWorldToCss,
} from "./feaPinnedProbes";
export type { PinnedFeaProbe, ProjectedPinnedProbe } from "./feaPinnedProbes";
export type {
  BcGlyphSceneSpec,
  FeaAnimationMode,
  GizmoMode,
  GizmoSpace,
  PickFilterMode,
  PipingDrawCommit,
  PipingDrawOptions,
  PipingDrawPreviewInfo,
  PipingToolMode,
  ProjectedHotspot,
  StandardViewPreset,
  ViewportBackendKind,
  ViewportCallbacks,
  ViewportClipPlane,
  ViewportFeaStyle,
  ViewportFrameStats,
  ViewportMaterialVisual,
  ViewportMeshOptions,
  ViewportPickHit,
  ViewportSelectionHighlight,
} from "./types";

export { parseStlBytes } from "./stlParser";
export type { ParsedStlResult } from "./stlParser";
export { PipingOverlayLayer } from "./pipingOverlayLayer";
export type { PipingPickHit } from "./pipingOverlayLayer";
export { PipingDrawTool, countRenderableTriangles, resolvePipingFocusPoint } from "./pipingDrawTool";
export {
  WORLD_UP_PRESETS,
  derivePipeFrame,
  parseAxisToken,
  resolveOperatorDirection,
} from "./pipingGraphicMath";
export type { PipeFrameBasis, Vec3Tuple } from "./pipingGraphicMath";
export {
  SUPPORT_GRAPHIC_PROTOCOL_SCHEMA,
  compileSupportGraphicIR,
  normalizeRecordGapMm,
} from "./pipingSupportProtocol";
export type { GraphicPrimitive, SupportGraphicIR } from "./pipingSupportProtocol";
export {
  COMPONENT_GRAPHIC_PROTOCOL_SCHEMA,
  classifyComponentProtocol,
  compileComponentGraphicIR,
  validateComponentSpanContinuity,
} from "./pipingComponentProtocol";
export type { ComponentGraphicIR, SpanContinuityResult } from "./pipingComponentProtocol";
export { ShellSubmodelLayer } from "./shellSubmodelLayer";
export type { ShellSubmodelRenderData } from "./shellSubmodelLayer";
export { extractActiveCadMeshFromGroup, MultiPhysicsOverlayLayer } from "./multiPhysicsOverlayLayer";
export { sectionViewer, type SectionScene, type SectionPoint, type SectionViewOptions, type SectionHardwareHints } from "./sectionScene";
