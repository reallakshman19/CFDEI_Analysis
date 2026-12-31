import { G3D_SCHEMA_VERSION } from "./version";
import type { PersistedEmpiricalState } from "./empiricalContracts";
import type { EngineeringWorkspaceState } from "./projectCouplingContracts";
import type { DisplayUnit, Transform3D, Vec2, Vec3, Workplane3D } from "./math3d";

export interface EngineeringMaterialProps {
  youngsModulusPa: number;
  poissonsRatio: number;
  densityKgM3: number;
  yieldStrengthPa: number;
  thermalConductivityWmK?: number;
  thermalExpansionCoeff?: number;
  isAnisotropicFdm?: boolean;
  zAxisStrengthFactor?: number;
}

export interface MaterialSpec {
  id: string;
  name: string;
  baseColorHex: string;
  metallic: number;
  roughness: number;
  opacity: number;
  doubleSided?: boolean;
  engineering?: EngineeringMaterialProps;
}

export type TopoEntityKind = "body" | "face" | "edge" | "vertex";

export interface TopoEntityRef {
  nodeId: string;
  kind: TopoEntityKind;
  entityId: number;
  signature?: string;
}

export interface ParametricVariable {
  name: string;
  value: number;
  unit: DisplayUnit | "deg" | "unitless";
  expression?: string;
  description?: string;
}

export type PrimitiveOp =
  | { kind: "box"; size: Vec3; centered?: boolean }
  | { kind: "cylinder"; radiusTop: number; radiusBottom: number; height: number; segments: number }
  | { kind: "sphere"; radius: number; widthSegments: number; heightSegments: number }
  | { kind: "cone"; radius: number; height: number; segments: number }
  | { kind: "torus"; majorRadius: number; minorRadius: number; segments: number }
  | {
      kind: "extrude";
      workplaneId: string;
      outerLoop2d: Vec2[];
      holes2d?: Vec2[][];
      depth: number;
      bevel?: number;
    }
  | {
      kind: "revolve";
      workplaneId: string;
      profile2d: Vec2[];
      angleDeg: number;
      segments: number;
    };

export type ModifierOp =
  | { kind: "fillet"; radius: number; edgeIds?: string[]; topoEdges?: TopoEntityRef[] }
  | { kind: "chamfer"; distance: number; edgeIds?: string[]; topoEdges?: TopoEntityRef[] }
  | { kind: "shell"; thickness: number; openFaceIds?: string[]; openTopoFaces?: TopoEntityRef[] }
  | { kind: "mirror"; planeNormal: Vec3; planeOffset: number }
  | { kind: "linearPattern"; step: Vec3; count: number };

export type BooleanKind = "union" | "subtract" | "intersect";
export type ImportedMeshFormat = "glb" | "stl" | "obj" | "3mf" | "step" | "brep";
export type MetadataMap = Record<string, string | number | boolean>;

export interface PrimitiveNode {
  id: string;
  type: "primitive";
  name: string;
  visible: boolean;
  transform: Transform3D;
  materialId: string;
  op: PrimitiveOp;
  modifiers: ModifierOp[];
  metadata?: MetadataMap;
}

export interface BooleanNode {
  id: string;
  type: "boolean";
  name: string;
  visible: boolean;
  transform: Transform3D;
  materialId: string;
  booleanOp: BooleanKind;
  operandIds: string[];
  modifiers: ModifierOp[];
  metadata?: MetadataMap;
}

export interface ImportedMeshNode {
  id: string;
  type: "imported_mesh";
  name: string;
  visible: boolean;
  transform: Transform3D;
  materialId: string;
  assetHash: string;
  sourceFormat: ImportedMeshFormat;
  metadata?: MetadataMap;
}

export interface GroupNode {
  id: string;
  type: "group";
  name: string;
  visible: boolean;
  transform: Transform3D;
  childIds: string[];
  metadata?: MetadataMap;
}

export type SolidNode = PrimitiveNode | BooleanNode | ImportedMeshNode | GroupNode;

export interface CameraState {
  position: Vec3;
  target: Vec3;
  projection: "perspective" | "orthographic";
}

export type FeaMeshPreset = "draft" | "standard" | "fine" | "custom";
export type FeaMeshFormulation = "solid_tet" | "shell_quad";

export interface FeaLocalRefinementZone {
  id: string;
  target: TopoEntityRef;
  label?: string;
  sizeM: number;
  transitionDistM?: number;
}

export interface FeaMeshSettings {
  preset: FeaMeshPreset;
  formulation?: FeaMeshFormulation;
  shellThicknessM?: number;
  elementOrder: 1 | 2;
  curvatureRefinement: boolean;
  maxElementSizeM?: number;
  minElementSizeM?: number;
  defeatureBelowM?: number;
  curvaturePointsPer2Pi?: number;
  growthRate?: number;
  thinWallLayers?: number;
  optimizeQuality?: boolean;
  localRefinements?: FeaLocalRefinementZone[];
}

export type FeaConstraint =
  | { id: string; kind: "fixed"; targets: TopoEntityRef[] }
  | { id: string; kind: "sliding"; targets: TopoEntityRef[]; normalOverride?: Vec3 }
  | {
      id: string;
      kind: "cylindrical";
      targets: TopoEntityRef[];
      axisOrigin: Vec3;
      axisDir: Vec3;
      fixAxial: boolean;
      fixTangential: boolean;
    }
  | {
      id: string;
      kind: "prescribed";
      targets: TopoEntityRef[];
      direction: Vec3;
      valueM: number;
    }
  | { id: string; kind: "elastic"; targets: TopoEntityRef[]; stiffnessNm3: number };

export type FeaLoad =
  | { id: string; kind: "force"; targets: TopoEntityRef[]; vectorN: Vec3 }
  | { id: string; kind: "pressure"; targets: TopoEntityRef[]; pressurePa: number }
  | { id: string; kind: "gravity"; accelerationMs2: Vec3 };

export type ThermalBoundaryCondition =
  | { id: string; kind: "fixed_temp"; targets: TopoEntityRef[]; temperatureC: number }
  | { id: string; kind: "convection"; targets: TopoEntityRef[]; hWm2K: number; ambientTempC: number }
  | { id: string; kind: "heat_flux"; targets: TopoEntityRef[]; fluxWm2: number };

export type FeaAnalysisType =
  | "linear_static"
  | "modal"
  | "thermal_steady"
  | "coupled_thermal_static";

export interface ModalStudySettings {
  numModes: number;
  shiftOmegaSq?: number;
}

export interface ThermalStudySettings {
  referenceTempC: number;
  volumetricHeatWm3?: number;
  boundaries: ThermalBoundaryCondition[];
}

export interface FeaStudySpec {
  id: string;
  name: string;
  analysisType: FeaAnalysisType;
  targetNodeIds: string[];
  meshSettings: FeaMeshSettings;
  constraints: FeaConstraint[];
  loads: FeaLoad[];
  modalSettings?: ModalStudySettings;
  thermalSettings?: ThermalStudySettings;
  cachedMeshAssetHash?: string;
  cachedResultAssetHash?: string;
}

export interface Generic3dMetadata {
  empiricalState?: PersistedEmpiricalState;
  [key: string]: unknown;
}

export interface Generic3dDocument {
  schemaVersion: typeof G3D_SCHEMA_VERSION;
  id: string;
  name: string;
  createdIso: string;
  modifiedIso: string;
  displayUnit: DisplayUnit;
  upAxisExportDefault: "Y_UP" | "Z_UP";
  workplanes: Record<string, Workplane3D>;
  materials: Record<string, MaterialSpec>;
  nodes: Record<string, SolidNode>;
  rootNodeIds: string[];
  activeCamera?: CameraState;
  parameters?: Record<string, ParametricVariable>;
  studies?: Record<string, FeaStudySpec>;
  metadata?: Generic3dMetadata;
  engineering?: EngineeringWorkspaceState;
}

export const DEFAULT_WORKPLANE_XZ_ID = "wp_world_xz";
export const DEFAULT_WORKPLANE_XY_ID = "wp_world_xy";
export const DEFAULT_MATERIAL_ID = "mat_default_neutral";

export function createDefaultDocument(name = "Untitled 3D Project", id?: string): Generic3dDocument {
  const now = new Date().toISOString();
  const docId = id ?? `doc_${Date.now().toString(36)}`;
  return {
    schemaVersion: G3D_SCHEMA_VERSION,
    id: docId,
    name,
    createdIso: now,
    modifiedIso: now,
    displayUnit: "mm",
    upAxisExportDefault: "Z_UP",
    workplanes: {
      [DEFAULT_WORKPLANE_XZ_ID]: {
        id: DEFAULT_WORKPLANE_XZ_ID,
        name: "Ground Plane (XZ)",
        origin: [0, 0, 0],
        normal: [0, 1, 0],
        xAxis: [1, 0, 0],
      },
      [DEFAULT_WORKPLANE_XY_ID]: {
        id: DEFAULT_WORKPLANE_XY_ID,
        name: "Front Plane (XY)",
        origin: [0, 0, 0],
        normal: [0, 0, 1],
        xAxis: [1, 0, 0],
      },
    },
    materials: {
      [DEFAULT_MATERIAL_ID]: {
        id: DEFAULT_MATERIAL_ID,
        name: "6061-T6 Aluminum",
        baseColorHex: "#9aa5b1",
        metallic: 0.35,
        roughness: 0.45,
        opacity: 1,
        engineering: {
          youngsModulusPa: 68.9e9,
          poissonsRatio: 0.33,
          densityKgM3: 2700,
          yieldStrengthPa: 276e6,
          thermalConductivityWmK: 167,
          thermalExpansionCoeff: 23.1e-6,
        },
      },
    },
    nodes: {},
    rootNodeIds: [],
    activeCamera: {
      position: [4, 3, 4],
      target: [0, 0, 0],
      projection: "perspective",
    },
  };
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteTuple(value: unknown, length: number): boolean {
  return (
    Array.isArray(value) &&
    value.length === length &&
    value.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

export function validateDocument(
  input: unknown
): { ok: true; doc: Generic3dDocument } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isObjectRecord(input)) return { ok: false, errors: ["Document root must be a JSON object."] };
  if (input.schemaVersion !== G3D_SCHEMA_VERSION) {
    errors.push(`Unsupported schemaVersion: ${String(input.schemaVersion)}. Expected ${G3D_SCHEMA_VERSION}.`);
  }
  if (typeof input.id !== "string" || input.id.length === 0) errors.push("Document id must be a non-empty string.");
  if (typeof input.name !== "string") errors.push("Document name must be a string.");
  if (!["mm", "cm", "m", "in"].includes(String(input.displayUnit))) errors.push(`Invalid displayUnit: ${String(input.displayUnit)}.`);
  if (!["Y_UP", "Z_UP"].includes(String(input.upAxisExportDefault))) errors.push(`Invalid upAxisExportDefault: ${String(input.upAxisExportDefault)}.`);
  if (!isObjectRecord(input.workplanes)) errors.push("workplanes must be a record.");
  if (!isObjectRecord(input.materials)) errors.push("materials must be a record.");
  if (!isObjectRecord(input.nodes)) errors.push("nodes must be a record.");
  if (!Array.isArray(input.rootNodeIds)) errors.push("rootNodeIds must be an array.");
  if (input.metadata !== undefined && !isObjectRecord(input.metadata)) errors.push("metadata must be an object.");

  if (isObjectRecord(input.nodes)) {
    for (const [nodeId, rawNode] of Object.entries(input.nodes)) {
      if (!isObjectRecord(rawNode)) { errors.push(`Node ${nodeId} must be an object.`); continue; }
      if (rawNode.id !== nodeId) errors.push(`Node key ${nodeId} does not match node.id ${String(rawNode.id)}.`);
      if (!isObjectRecord(rawNode.transform)) errors.push(`Node ${nodeId} is missing transform.`);
      else {
        if (!isFiniteTuple(rawNode.transform.position, 3)) errors.push(`Node ${nodeId} has invalid transform.position.`);
        if (!isFiniteTuple(rawNode.transform.rotation, 4)) errors.push(`Node ${nodeId} has invalid transform.rotation.`);
        if (!isFiniteTuple(rawNode.transform.scale, 3)) errors.push(`Node ${nodeId} has invalid transform.scale.`);
      }
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, doc: input as unknown as Generic3dDocument };
}
