import type { FeaStudySpec, Generic3dDocument } from "./sceneModel";
import type { VolumeMeshPayload } from "./simulationPort";

export type J2HardeningSpec =
  | { kind: "perfectly_plastic" }
  | { kind: "linear_isotropic"; tangentModulusPa: number }
  | {
      kind: "voce_saturation";
      linearHPa: number;
      saturationStressPa: number;
      exponentDelta: number;
    };

export interface LoadStepPoint {
  stepIndex: number;
  loadFactor: number;
  maxDispM: number;
  maxVonMisesPa: number;
  maxPeeq: number;
  yieldedGpFraction: number;
  newtonIters: number;
  finalResidualRel: number;
}

export interface PlasticityStudyRequest {
  doc: Generic3dDocument;
  study: FeaStudySpec;
  mesh: VolumeMeshPayload;
  hardening: J2HardeningSpec;
  targetLoadFactor: number;
  numLoadSteps: number;
  asmeRequiredMargin?: number;
}

export interface PlasticityStudyResult {
  dofCount: number;
  reachedTargetLoad: boolean;
  collapseDetected: boolean;
  achievedLoadFactor: number;
  firstYieldLoadFactor?: number;
  maxDisplacementM: number;
  maxVonMisesPa: number;
  maxPeeq: number;
  maxTriaxiality: number;
  asmeLimitLoadPasses: boolean;
  totalNewtonIters: number;
  loadCurve: LoadStepPoint[];
  nodalDispF32: Float32Array;
  nodalVonMisesF32: Float32Array;
  nodalPeeqF32: Float32Array;
  nodalTriaxialityF32: Float32Array;
}

export interface ThickCylinderLimitRequest {
  innerRadiusM: number;
  outerRadiusM: number;
  youngsModulusPa: number;
  poissonsRatio: number;
  yieldStrengthPa: number;
  hardening: J2HardeningSpec;
  designPressurePa: number;
  targetLoadFactor: number;
  numLoadSteps: number;
  radialDivisions?: number;
  asmeRequiredMargin?: number;
}

export interface ThickCylinderLimitResult {
  dofCount: number;
  lameInitialYieldMpa: number;
  hillPlasticCollapseMpa: number;
  achievedPressureMpa: number;
  achievedLoadFactor: number;
  firstYieldPressureMpa?: number;
  maxRadialDispMm: number;
  maxPeeq: number;
  maxTriaxiality: number;
  collapseDetected: boolean;
  asmeLimitLoadPasses: boolean;
  totalNewtonIters: number;
  loadCurve: LoadStepPoint[];
}

export interface AsmeLocalStrainCheck {
  triaxialityRatio: number;
  uniaxialStrainLimit: number;
  localStrainLimit: number;
  formingFactorAlphaSl: number;
  passesLocalFailure: boolean;
}

export interface PlasticityPort {
  cancelAdvancedWasm?():boolean;
  sampleHardeningCurve(
    youngsModulusPa: number,
    yieldStrengthPa: number,
    hardening: J2HardeningSpec,
    maxTotalStrain?: number
  ): Array<{ strain: number; stressMpa: number }>;
  evaluateAsmeLocalStrainLimit(
    triaxialityRatio: number,
    maxPeeq: number,
    materialClass: "carbon_steel" | "stainless_304_316" | "aluminum_6061"
  ): AsmeLocalStrainCheck;
  computeLameHillReference(
    innerRadiusM: number,
    outerRadiusM: number,
    yieldStrengthPa: number
  ): { lameInitialYieldMpa: number; hillPlasticCollapseMpa: number };
  solveThickCylinderLimitLoad(req: ThickCylinderLimitRequest): Promise<ThickCylinderLimitResult>;
  solveMeshPlasticity(req: PlasticityStudyRequest): Promise<PlasticityStudyResult>;
}
