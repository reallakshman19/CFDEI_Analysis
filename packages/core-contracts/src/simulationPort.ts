import type { Vec3 } from "./math3d";
import type {ModalHarmonicSettings,ModalHarmonicResultPayload} from "./dynamicsContracts";
import type { ModalModeSummary } from "./basePayloads";
import type { FeaMeshSettings, FeaStudySpec, Generic3dDocument } from "./sceneModel";
import type { WorkerCancelToken, WorkerProgress } from "./workerRpc";

export interface ElementQualityStats {
  elementCount: number;
  nodeCount: number;
  minScaledJacobian: number;
  maxAspectRatio: number;
  invertedElementCount: number;
}

export interface PhysicalGroupSet {
  tag: number;
  name: string;
  dim: 0 | 1 | 2 | 3;
  nodeIndices: Uint32Array;
  boundaryTriIds?: Uint32Array;
  surfaceTris?: Uint32Array;
  nodesPerSurfaceTri?: 3 | 6;
  averageNormal?: Vec3;
}

export interface VolumeMeshPayload {
  nodeCoordsF64: Float64Array;
  elementConn: Int32Array;
  elementType: "tet4" | "tet10" | "quad4";
  shellThicknessM?: number;
  boundaryTriIndices: Uint32Array;
  boundaryTriToElement: Uint32Array;
  elementQuality: Float32Array;
  physicalGroups: PhysicalGroupSet[];
  qualityStats: ElementQualityStats;
}

export interface MesherPort {
  init(): Promise<void>;
  generateVolumeMesh(
    brepBytes: Uint8Array,
    settings: FeaMeshSettings,
    faceTagMap: Record<number, string>,
    onProgress?: (event: WorkerProgress) => void,
    cancel?: WorkerCancelToken
  ): Promise<VolumeMeshPayload>;
  dispose(): Promise<void>;
}

export interface FeaAuditWarning {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  affectedEntityIds?: number[];
}

export interface EquilibriumAuditSummary {
  totalAppliedForceN: Vec3;
  totalReactionForceN: Vec3;
  forceBalanceRelError: number;
  totalAppliedMomentNm: Vec3;
  totalReactionMomentNm: Vec3;
  momentBalanceRelError: number;
  maxStressDiscontinuityPa?: number;
  meanStressDiscontinuityRatio?: number;
}

export interface FeaResultPayload {
  studyId: string;
  solverUsed: "rust_faer_cholesky" | "direct_ldlt" | "pcg_amg" | "pcg_jacobi";
  dofCount: number;
  nnzLower?: number;
  solveTimeMs: number;
  nodalDisplacementF32: Float32Array;
  nodalStressTensorPaF32?: Float32Array;
  nodalPrincipalsPaF32?: Float32Array;
  nodalVonMisesPaF32: Float32Array;
  nodalTrescaPaF32?: Float32Array;
  nodalShellMembraneVmPaF32?: Float32Array;
  nodalShellBendingVmPaF32?: Float32Array;
  formulation?: "tet4"|"tet10"|"mitc4_6dof";
  nodalSafetyFactorF32: Float32Array;
  nodalStressErrorPaF32?: Float32Array;
  maxDisplacementM: number;
  maxVonMisesPa: number;
  maxPrincipalPa?: number;
  minPrincipalPa?: number;
  minSafetyFactor: number;
  reactionForceN: Vec3;
  equilibriumAudit?: EquilibriumAuditSummary;
  warnings: FeaAuditWarning[];
}

export interface VolumetricSlicePayload {
  basePositionsF32: Float32Array;
  displacementsF32: Float32Array;
  scalarsF32: Float32Array;
  triElementIds: Uint32Array;
  triangleCount: number;
  cutAreaM2: number;
  minScalar: number;
  maxScalar: number;
}

export interface StressLinearizationSample {
  distanceM: number;
  position: Vec3;
  insideSolid: boolean;
  stressTensorPa: [number, number, number, number, number, number];
  vonMisesPa: number;
  trescaPa: number;
  principalsPa: Vec3;
}

export interface StressLinearizationPayload {
  pointA: Vec3;
  pointB: Vec3;
  thicknessM: number;
  samples: StressLinearizationSample[];
  membraneTensorPa: [number, number, number, number, number, number];
  bendingTensorPa: [number, number, number, number, number, number];
  membraneVonMisesPa: number;
  membraneTrescaPa: number;
  bendingVonMisesPa: number;
  membranePlusBendingAVonMisesPa: number;
  membranePlusBendingBVonMisesPa: number;
  peakAVonMisesPa: number;
  peakBVonMisesPa: number;
}

export type { ModalModeSummary };

export interface ModalResultPayload {
    formulation?:"tet4"|"tet10"|"mitc4_6dof";
    translationDofCount?:number;
  dofCount: number;
  totalMassKg: number;
  iterations: number;
  converged: boolean;
  modes: ModalModeSummary[];
  modeShapesF32: Float32Array;
}

export interface ThermalResultPayload {
  nodeCount: number;
  nodalTempF32: Float32Array;
  nodalTempF64: Float64Array;
  nodalFluxVecF32: Float32Array;
  nodalFluxMagF32: Float32Array;
  minTemp: number;
  maxTemp: number;
  maxFluxWm2: number;
  totalHeatInW: number;
  totalHeatOutW: number;
  energyBalanceRelError: number;
}

export interface FeaSolverPort {
  init(): Promise<void>;
  estimateMemoryBytes(mesh: VolumeMeshPayload): {
    dofCount: number;
    recommendedSolver: "direct_ldlt" | "pcg_amg";
    estimatedPeakBytes: number;
  };
  solveStudy(
    doc: Generic3dDocument,
    study: FeaStudySpec,
    mesh: VolumeMeshPayload,
    onProgress?: (event: WorkerProgress) => void,
    cancel?: WorkerCancelToken,
    thermalFieldF64?: Float64Array
  ): Promise<FeaResultPayload>;
  solveModal?(
    doc: Generic3dDocument,
    study: FeaStudySpec,
    mesh: VolumeMeshPayload,
    onProgress?: (event: WorkerProgress) => void,
    cancel?: WorkerCancelToken
  ): Promise<ModalResultPayload>;
  solveHarmonic?(doc:Generic3dDocument,study:FeaStudySpec,mesh:VolumeMeshPayload,settings:ModalHarmonicSettings):Promise<ModalHarmonicResultPayload>;
  solveThermal?(
    doc: Generic3dDocument,
    study: FeaStudySpec,
    mesh: VolumeMeshPayload,
    onProgress?: (event: WorkerProgress) => void,
    cancel?: WorkerCancelToken
  ): Promise<ThermalResultPayload>;
  sliceVolumeMesh?(
    mesh: VolumeMeshPayload,
    result: FeaResultPayload,
    scalarArray: Float32Array,
    planeNormal: Vec3,
    planeOffset: number
  ): Promise<VolumetricSlicePayload>;
  linearizeStress?(
    mesh: VolumeMeshPayload,
    result: FeaResultPayload,
    pointA: Vec3,
    pointB: Vec3,
    numSamples?: number
  ): Promise<StressLinearizationPayload>;
  dispose(): Promise<void>;
}
