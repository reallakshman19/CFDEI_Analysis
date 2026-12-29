import type { Vec3 } from "./math3d";
import type { ModalModeSummary } from "./basePayloads";

export type Bs7608WeldClass = "B" | "C" | "D" | "E" | "F" | "F2" | "G" | "W";

export type HarmonicExcitationSpec =
  | { kind: "base_acceleration"; direction: Vec3; amplitudeMs2: number }
  | { kind: "base_velocity"; direction: Vec3; amplitudeMs: number }
  | { kind: "nodal_force"; nodeIndices: number[]; forceAmplitudeN: Vec3 };

export interface ModalHarmonicSettings {
  excitation: HarmonicExcitationSpec;
  numModes: number;
  dampingRatio: number;
  freqMinHz: number;
  freqMaxHz: number;
  numFreqSteps: number;
  probeNodeIndex?: number;
}

export interface HarmonicFrequencyPoint {
  frequencyHz: number;
  maxDispM: number;
  probeDispM: number;
  probePhaseDeg: number;
  maxVonMisesPa: number;
}

export interface ModalHarmonicResultPayload {
  dofCount: number;
  modes: ModalModeSummary[];
  frf: HarmonicFrequencyPoint[];
  peakFrequencyHz: number;
  peakDispM: number;
  peakVonMisesPa: number;
  peakNodeIndex: number;
  peakDispF32: Float32Array;
  peakVonMisesF32: Float32Array;
}

export interface WeldFatigueSpec {
  weldClass: Bs7608WeldClass;
  cyclicStressAmplitudePa: number;
  scf?: number;
  frequencyHz: number;
  wallThicknessMm: number;
  designLifeYears?: number;
}

export interface WeldFatigueResult {
  weldClass: Bs7608WeldClass;
  stressRangeMpa: number;
  thicknessFactor: number;
  effectiveStressRangeMpa: number;
  enduranceLimitMpa: number;
  infiniteLife: boolean;
  allowableCycles: number;
  fatigueLifeHours: number;
  fatigueLifeYears: number;
  damageRatioAtDesignLife: number;
  passes: boolean;
}

export interface ThermowellSpec {
  insertionLengthM: number;
  rootOdMm: number;
  tipOdMm: number;
  boreIdMm: number;
  youngsModulusPa: number;
  metalDensityKgM3: number;
  fluidVelocityMs: number;
  fluidDensityKgM3: number;
  fluidViscosityPaS: number;
  dampingRatio?: number;
}

export interface ThermowellEvalResult {
  reynoldsNumber: number;
  strouhalNumber: number;
  wakeFrequencyHz: number;
  naturalFreqInAirHz: number;
  naturalFreqInFluidHz: number;
  frequencyRatioFsFn: number;
  scrantonNumber: number;
  inLineResonanceRisk: boolean;
  transverseResonanceRisk: boolean;
  steadyDragStressMpa: number;
  passesFrequencyLimit: boolean;
  summary: string;
}

export interface SbcHarmonicInput {
  branchOdMm: number;
  branchWallMm: number;
  overhangLengthM: number;
  cantileverMassKg: number;
  bracedTwoPlanes: boolean;
  weldClass: Bs7608WeldClass;
  scf: number;
  mainlineVelocityRmsMmS: number;
  dampingRatio: number;
  freqMinHz: number;
  freqMaxHz: number;
  designLifeYears: number;
}

export interface SbcHarmonicOutput {
  naturalFreqHz: number;
  frf: Array<{ frequencyHz: number; tipDispMm: number; rootStressMpa: number }>;
  peakFrequencyHz: number;
  peakTipDispMm: number;
  peakRootStressAmpMpa: number;
  fatigue: WeldFatigueResult;
}

export interface DynamicsCheckPort {
  evaluateReviewableFatigue?(spec:ReviewableFatigueSpec):ReviewableFatigueResult;
  solveLocalAppendageFe?(spec:LocalAppendageFeSpec):LocalAppendageFeResult;
  evaluateSbcHarmonic(input: SbcHarmonicInput): SbcHarmonicOutput;
  evaluateWeldFatigue(spec: WeldFatigueSpec): WeldFatigueResult;
  evaluateThermowell(spec: ThermowellSpec): ThermowellEvalResult;
}

export interface LocalAppendageFeSpec {
  sourceId:string;
  lengthM:number;
  odMm:number;
  boreMm:number;
  modulusPa:number;
  metalDensityKgM3:number;
  containedDensityKgM3:number;
  externalDensityKgM3:number;
  externalAddedMassCoefficient:number;
  tipMassKg:number;
  /** Signed transverse uniform force per length, from reviewed source. */
  lineForceNPerM:number;
  elements:number;
}
export interface LocalAppendageFeResult {
  method:"STRAIGHT_UNIFORM_CANTILEVER_BEAM_FE";
  source:LocalAppendageFeSpec;
  status:"COMPUTED_NOT_QUALIFIED";
  metalKgM:number;
  containedKgM:number;
  externalAddedKgM:number;
  dryFrequencyHz:number;
  wetFrequencyHz:number;
  wetEigenResidual:number;
  staticTipM:number;
  signedRootMomentNm:number;
  signedRootStressPa:number;
  stations:{stationM:number;staticDeflectionM:number;wetModeShape:number}[];
}

export interface FatigueStressBlock {
  sourceId:string;
  repetitions:number;
  /** Reviewed combined, signed scalar structural stress history at the same hotspot and direction. */
  samples:{timeS:number;stressMpa:number}[];
}
export interface ReviewableFatigueSpec {
  hotspotId:string;
  signedStressDefinition:string;
  curveSourceId:string;
  /** Explicit S-N curve: N=Nref*(Sref / stress range)^slope. No assumed endurance/mean correction. */
  referenceRangeMpa:number;
  referenceCycles:number;
  slope:number;
  /** Reviewed mutually exclusive event exposures. Simultaneous sources must already be coherently combined. */
  nonOverlappingEventsConfirmed:boolean;
  blocks:FatigueStressBlock[];
}
export interface ReviewableFatigueResult {
  method:"SIGNED_HISTORY_OPEN_RECORD_RAINFLOW_MINER";
  source:ReviewableFatigueSpec;
  status:"COMPUTED_NOT_QUALIFIED";
  totalDamage:number;
  blockResults:{sourceId:string;cycles:number;damage:number;counted:{rangeMpa:number;meanMpa:number;cycles:number;damage:number}[]}[];
}
