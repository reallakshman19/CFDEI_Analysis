import type {
  FeaResultPayload,
  FeaStudySpec,
  Generic3dDocument,
  ModalResultPayload,
  ModifierOp,
  PrimitiveOp,
  ThermalResultPayload,
  Vec3,
  VolumeMeshPayload,
} from "@g3d/core-contracts";
import type { FeaScalarFieldKind, ViewportFeaStyle } from "@g3d/viewport-gpu";
import type { FeaDisplayControls } from "./FeaLegendHud";
import type { ModifierCreateKind, PrimitiveCreateKind } from "./StudioRibbon";

export function makeDefaultPrimitiveOp(kind: PrimitiveCreateKind): PrimitiveOp {
  if (kind === "cylinder") return { kind: "cylinder", radiusTop: 0.25, radiusBottom: 0.25, height: 0.8, segments: 32 };
  if (kind === "sphere") return { kind: "sphere", radius: 0.35, widthSegments: 32, heightSegments: 24 };
  if (kind === "cone") return { kind: "cone", radius: 0.3, height: 0.7, segments: 32 };
  if (kind === "torus") return { kind: "torus", majorRadius: 0.4, minorRadius: 0.12, segments: 32 };
  return { kind: "box", size: [0.6, 0.4, 0.4], centered: true };
}

export function makeDefaultModifier(kind: ModifierCreateKind): ModifierOp {
  if (kind === "fillet") return { kind: "fillet", radius: 0.015 };
  if (kind === "chamfer") return { kind: "chamfer", distance: 0.015 };
  if (kind === "shell") return { kind: "shell", thickness: 0.02 };
  if (kind === "mirror") return { kind: "mirror", planeNormal: [1, 0, 0], planeOffset: 0 };
  return { kind: "linearPattern", step: [0.3, 0, 0], count: 3 };
}

export function computeMeshBounds(mesh: VolumeMeshPayload): { min: Vec3; max: Vec3 } {
  const c = mesh.nodeCoordsF64;
  if (c.length < 3) return { min: [0, 0, 0], max: [1, 1, 1] };
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < c.length; i += 3) {
    const x = c[i], y = c[i + 1], z = c[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

/**
 * Extracts a flat per-node Float32Array for the active post-processing scalar field
 * so Rust `slice_tet_mesh_by_plane` slices the exact field currently shown on-screen.
 */
export function extractActiveScalarArray(
  mesh: VolumeMeshPayload,
  result: FeaResultPayload,
  field: FeaScalarFieldKind
): Float32Array {
  const nodeCount = Math.floor(mesh.nodeCoordsF64.length / 3);
  if (field === "von_mises") return result.nodalVonMisesPaF32;
  if (field === "safety_factor") return result.nodalSafetyFactorF32;
  if (field === "shell_membrane_vm" && result.nodalShellMembraneVmPaF32) return result.nodalShellMembraneVmPaF32;
  if (field === "shell_bending_vm" && result.nodalShellBendingVmPaF32) return result.nodalShellBendingVmPaF32;
  if (field === "tresca" && result.nodalTrescaPaF32) return result.nodalTrescaPaF32;
  if (field === "stress_error" && result.nodalStressErrorPaF32) return result.nodalStressErrorPaF32;

  const out = new Float32Array(nodeCount);
  if (field === "displacement") {
    const u = result.nodalDisplacementF32;
    for (let i = 0; i < nodeCount; i += 1) {
      out[i] = Math.hypot(u[i * 3] ?? 0, u[i * 3 + 1] ?? 0, u[i * 3 + 2] ?? 0);
    }
    return out;
  }
  if (field === "max_principal" && result.nodalPrincipalsPaF32) {
    for (let i = 0; i < nodeCount; i += 1) out[i] = result.nodalPrincipalsPaF32[i * 3] ?? 0;
    return out;
  }
  throw new Error(`Scalar field ${field} not available for this formulation.`);
}

export function buildStaticViewportStyle(
  doc: Generic3dDocument,
  controls: FeaDisplayControls,
  result: FeaResultPayload
): ViewportFeaStyle {
  const mat = Object.values(doc.materials).find((m) => m.engineering)?.engineering;
  const effectiveYield =
    (mat?.yieldStrengthPa ?? 250e6) * (mat?.isAnisotropicFdm ? (mat.zAxisStrengthFactor ?? 0.65) : 1);
  const isInverted = controls.field === "safety_factor" || controls.field === "element_quality";
  const maxVal =
    controls.field === "von_mises" ? Math.max(result.maxVonMisesPa, 1)
    : controls.field === "displacement" ? Math.max(result.maxDisplacementM, 1e-9)
    : controls.field === "max_principal" ? Math.max(result.maxPrincipalPa ?? result.maxVonMisesPa, 1)
    : controls.field === "shell_membrane_vm" ? (result.nodalShellMembraneVmPaF32?.reduce((a,b)=>Math.max(a,b),1)??1)
    : controls.field === "shell_bending_vm" ? (result.nodalShellBendingVmPaF32?.reduce((a,b)=>Math.max(a,b),1)??1)
    : controls.field === "tresca" ? (result.nodalTrescaPaF32?.reduce((a,b)=>Math.max(a,b),1)??1)
    : controls.field === "stress_error" ? Math.max(result.equilibriumAudit?.maxStressDiscontinuityPa ?? 1, 1)
    : controls.field === "safety_factor" ? Math.min(10, Math.max(result.minSafetyFactor * 2, 4)) : 1;

  return {
    field: controls.field,
    minVal: controls.field === "safety_factor" ? result.minSafetyFactor : 0,
    maxVal,
    deformScale: controls.deformScale,
    isoBands: controls.isoBands,
    yieldThresholdPa: controls.showYieldExceedance && controls.field === "von_mises" ? effectiveYield : 0,
    invertColormap: isInverted,
    showUndeformedEdges: true,
    showMeshWireframe: controls.showMeshWireframe,
    showHotspots: controls.showHotspots,
  };
}

export function buildModalOverlay(
  studyId: string,
  modal: ModalResultPayload,
  modeIdx: number
): { result: FeaResultPayload; style: ViewportFeaStyle } {
  const dof = modal.translationDofCount??modal.dofCount;
  const slice = modal.modeShapesF32.subarray(modeIdx * dof, (modeIdx + 1) * dof);
  const nodeCount = Math.floor(dof / 3);
  const mag = new Float32Array(nodeCount);
  let maxM = 0;
  for (let i = 0; i < nodeCount; i += 1) {
    const m = Math.hypot(slice[i * 3], slice[i * 3 + 1], slice[i * 3 + 2]);
    mag[i] = m;
    if (m > maxM) maxM = m;
  }
  const result: FeaResultPayload = {
    studyId, solverUsed: "rust_faer_cholesky", dofCount: dof, solveTimeMs: 0,
    nodalDisplacementF32: slice, nodalVonMisesPaF32: mag,
    nodalSafetyFactorF32: new Float32Array(nodeCount).fill(99.9),
    maxDisplacementM: maxM || 1, maxVonMisesPa: maxM || 1, minSafetyFactor: 99.9,
    reactionForceN: [0, 0, 0], warnings: [],
  };
  const style: ViewportFeaStyle = {
    field: "displacement", minVal: 0, maxVal: maxM || 1,
    deformScale: maxM > 1e-12 ? 0.12 / maxM : 1,
    isoBands: 10, yieldThresholdPa: 0, invertColormap: false,
    showUndeformedEdges: true, showHotspots: false,
  };
  return { result, style };
}

export function buildThermalOverlay(
  studyId: string,
  thermal: ThermalResultPayload
): { result: FeaResultPayload; style: ViewportFeaStyle } {
  const result: FeaResultPayload = {
    studyId, solverUsed: "rust_faer_cholesky", dofCount: thermal.nodeCount * 3, solveTimeMs: 0,
    nodalDisplacementF32: new Float32Array(thermal.nodeCount * 3),
    nodalVonMisesPaF32: thermal.nodalTempF32,
    nodalSafetyFactorF32: new Float32Array(thermal.nodeCount).fill(99.9),
    maxDisplacementM: 0, maxVonMisesPa: thermal.maxTemp, minSafetyFactor: 99.9,
    reactionForceN: [0, 0, 0], warnings: [],
  };
  const style: ViewportFeaStyle = {
    field: "von_mises", minVal: thermal.minTemp, maxVal: Math.max(thermal.maxTemp, thermal.minTemp + 1e-3),
    deformScale: 0, isoBands: 12, yieldThresholdPa: 0, invertColormap: false,
    showUndeformedEdges: true, showHotspots: true,
  };
  return { result, style };
}

export function buildMeshPreviewOverlay(
  studyId: string,
  mesh: VolumeMeshPayload
): { result: FeaResultPayload; style: ViewportFeaStyle } {
  const nodeCount = Math.floor(mesh.nodeCoordsF64.length / 3);
  const result: FeaResultPayload = {
    studyId,
    solverUsed: "rust_faer_cholesky",
    dofCount: nodeCount * 3,
    solveTimeMs: 0,
    nodalDisplacementF32: new Float32Array(nodeCount * 3),
    nodalVonMisesPaF32: new Float32Array(nodeCount),
    nodalSafetyFactorF32: new Float32Array(nodeCount).fill(1),
    maxDisplacementM: 0,
    maxVonMisesPa: 0,
    minSafetyFactor: mesh.qualityStats.minScaledJacobian,
    reactionForceN: [0, 0, 0],
    warnings: [],
  };
  const style: ViewportFeaStyle = {
    field: "element_quality",
    minVal: 0,
    maxVal: 1,
    deformScale: 0,
    isoBands: 0,
    yieldThresholdPa: 0,
    invertColormap: true,
    showUndeformedEdges: true,
    showMeshWireframe: true,
    showHotspots: false,
  };
  return { result, style };
}

export function computeMeshInputSignature(doc: Generic3dDocument, study: FeaStudySpec): string {
  const targetIds = study.targetNodeIds.length > 0 ? study.targetNodeIds : doc.rootNodeIds.slice(-1);
  const visited = new Set<string>();
  const stack = [...targetIds];
  const nodeSnap: Record<string, unknown> = {};
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const n = doc.nodes[id];
    if (!n) continue;
    nodeSnap[id] = n;
    if (n.type === "boolean") stack.push(...n.operandIds);
    else if (n.type === "group") stack.push(...n.childIds);
  }
  const faceRefs=[...study.constraints.flatMap(c=>c.targets),...study.loads.flatMap(l=>l.kind==="gravity"?[]:l.targets),...(study.thermalSettings?.boundaries??[]).flatMap(t=>t.targets)]; return JSON.stringify({ targetIds, nodeSnap, meshSettings: study.meshSettings, faceRefs });
}
