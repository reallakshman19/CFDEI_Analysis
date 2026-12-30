import type {EquilibriumFlashSource,EquilibriumFlashSettings,EquilibriumFlashResult} from "./equilibriumFlashContracts";
import type {CompressibleCavityControlSpec,CompressibleCavityControlReceipt} from "./compressibleCavityContracts";
import type {PulseTransferControl,TractionImpulseReceipt,PulseBeamReceipt} from "./pulseTransferContracts";
import type {SolidTransientInput,SolidTransientReceipt} from "./solidTransientContracts";
import type {WetStraightPipeSettings,WetStraightPipeReceipt} from "./wetModalContracts";
import type {TractionSamplingComparison,DynamicShellModalReceipt,DynamicGaugeFatigueSettings,DynamicGaugeFatigueReceipt} from "./dynamicFatigueQualificationContracts";
import type {SurfaceTractionHistory,SurfaceTractionDynamicSettings,SurfaceTractionDynamicResult} from "./surfaceTractionHistoryContracts";
import type {SignedWeldGaugeSource,SignedWeldGaugeResult} from "./signedWeldGaugeContracts";
import type {SurfaceTractionSource,SurfaceTractionReceipt,SurfaceTractionShellSettings,SurfaceTractionShellResult} from "./surfaceTractionContracts";
export type AcousticElementSpec =
  | { kind: "pipe"; lengthM: number; innerDiameterMm: number; dampingFactor?: number }
  | { kind: "orifice"; resistancePaSM3: number }
  | { kind: "closed_side_branch"; lengthM: number; innerDiameterMm: number }
  | { kind: "volume_bottle"; volumeM3: number };

export type OutletAcousticBcKind = "open" | "closed" | "anechoic";

export interface AcousticTmmSpec {
  fluidDensityKgM3: number;
  speedOfSoundMs: number;
  linePressurePa: number;
  sourceFlowAmplitudeM3S: number;
  outletBc: OutletAcousticBcKind;
  elements: AcousticElementSpec[];
  freqMinHz: number;
  freqMaxHz: number;
  numFreqSteps: number;
}

export interface AcousticFreqPoint {
  frequencyHz: number;
  maxPulsationPpPa: number;
  maxPulsationPctLine: number;
  api618LimitPct: number;
  maxShakingForceN: number;
}

export interface AcousticTmmResult {
  spectrum: AcousticFreqPoint[];
  acousticModesHz: number[];
  peakFrequencyHz: number;
  peakPulsationPpPa: number;
  peakPulsationPct: number;
  peakShakingForceN: number;
  passesApi618: boolean;
}

export interface WaterHammerMocSpec {
  pipeLengthM: number;
  innerDiameterMm: number;
  wallThicknessMm: number;
  pipeYoungsModulusPa: number;
  fluidDensityKgM3: number;
  fluidBulkModulusPa: number;
  waveSpeedOverrideMs?: number;
  darcyFriction: number;
  reservoirPressurePa: number;
  initialVelocityMs: number;
  valveClosureTimeS: number;
  simulationTimeS: number;
  numReaches: number;
  vaporPressurePa?: number;
}

export interface WaterHammerTimePoint {
  timeS: number;
  valvePressurePa: number;
  midpointPressurePa: number;
  valveVelocityMs: number;
  unbalancedThrustN: number;
}

export interface WaterHammerMocResult {
  waveSpeedMs: number;
  criticalTime2LaS: number;
  joukowskySurgePa: number;
  peakPressurePa: number;
  minPressurePa: number;
  peakThrustN: number;
  cavitationOccurred: boolean;
  dtS: number;
  history: WaterHammerTimePoint[];
}

export interface ModalTransientModeSpec {
  frequencyHz: number;
  dampingRatio: number;
  modalMassKg: number;
  forceParticipation: number;
  dispScale: number;
  stressScalePa: number;
}

export interface ModalTransientSpec {
  modes: ModalTransientModeSpec[];
  dtS: number;
  forceHistoryN: number[];
}

export interface ModalTransientPoint {
  timeS: number;
  forceN: number;
  displacementM: number;
  velocityMs: number;
  stressPa: number;
}

export interface ModalTransientResult {
  peakDisplacementM: number;
  peakVelocityMs: number;
  peakStressPa: number;
  staticEquivDisplacementM: number;
  dynamicAmplificationFactor: number;
  history: ModalTransientPoint[];
}

export interface PipeSpanModalSpec {
  spanLengthM: number;
  outerDiameterMm: number;
  wallThicknessMm: number;
  bendRadiusM?: number;
  youngsModulusPa: number;
  poissonsRatio: number;
  metalDensityKgM3: number;
  fluidDensityKgM3: number;
  insulationMassKgM?: number;
  boundaryType: "cantilever" | "pinned_pinned" | "fixed_fixed" | "fixed_pinned";
}

export interface PipeSpanModalResult {
  mode1Hz: number;
  mode2Hz: number;
  mode3Hz: number;
  massPerMeterKgM: number;
  fluidMassRatio: number;
  timoshenkoShearFactor: number;
  b313CharacteristicH?: number;
  b313FlexibilityK?: number;
  b313SifInPlane?: number;
  b313SifOutOfPlane?: number;
}

export interface FluidDynamicsPort {
 solvePressureControlledFlash?(source:EquilibriumFlashSource,settings:EquilibriumFlashSettings):EquilibriumFlashResult;
 solveCompressibleCavityControl?(spec:CompressibleCavityControlSpec):Promise<CompressibleCavityControlReceipt>;
 createPulseTransferControl?(orientation:1|-1,originX:number,steps:number):PulseTransferControl;
 auditTractionImpulse?(history:SurfaceTractionHistory):TractionImpulseReceipt;
 solvePulseBeamControl?(orientation:1|-1,steps:number):PulseBeamReceipt;
 extrapolateSignedWeldGauge?(spec:SignedWeldGaugeSource):SignedWeldGaugeResult;
 transferSurfaceTraction?(spec:SurfaceTractionSource):SurfaceTractionReceipt;
 solveSurfaceTractionShell?(spec:SurfaceTractionSource,settings:SurfaceTractionShellSettings):Promise<SurfaceTractionShellResult>;
 solveSurfaceTractionDynamic?(history:SurfaceTractionHistory,settings:SurfaceTractionDynamicSettings):Promise<SurfaceTractionDynamicResult>;
 compareTractionSampling?(history:SurfaceTractionHistory):TractionSamplingComparison;
 solveSolidTransient?(input:SolidTransientInput):Promise<SolidTransientReceipt>;
 solveWetStraightPipeModal?(settings:WetStraightPipeSettings):Promise<WetStraightPipeReceipt>;
 solveDynamicShellModal?(history:SurfaceTractionHistory,settings:SurfaceTractionDynamicSettings):Promise<DynamicShellModalReceipt>;
 evaluateDynamicGaugeFatigue?(result:SurfaceTractionDynamicResult,settings:DynamicGaugeFatigueSettings):DynamicGaugeFatigueReceipt;
  reviewPressureField?(spec:ReviewedPressureFieldSpec):ReviewedPressureFieldResult;
  solveReviewedForceSpectrum?(spec:ReviewedForceHistorySpec):ReviewedForceSpectrumResult;
  solveElbowPlugMomentum?(spec:ElbowPlugMomentumSpec):ElbowPlugMomentumResult;
  solveAcousticTmm(spec: AcousticTmmSpec): AcousticTmmResult;
  solveWaterHammerMoc(spec: WaterHammerMocSpec): WaterHammerMocResult;
  solveModalTransient(spec: ModalTransientSpec): ModalTransientResult;
  evaluatePipeSpanModal(spec: PipeSpanModalSpec): PipeSpanModalResult;
}

export type HorizontalTangent="+X"|"-X"|"+Z"|"-Z";
export interface ElbowPlugMomentumSpec {
  sourceId:string;
  innerDiameterMm:number;
  centerlineRadiusM:number;
  liquidDensityKgM3:number;
  gasDensityKgM3:number;
  plugVelocityMs:number;
  plugLengthM:number;
  inletTangent:HorizontalTangent;
  outletTangent:HorizontalTangent;
  sampleCount:number;
}
export interface ElbowPlugMomentumResult {
  method:"PRESCRIBED_NO_SLIP_PLUG_MOMENTUM";
  source:ElbowPlugMomentumSpec;
  status:"HOLD_TOTAL_FORCE_AND_STRUCTURAL_TRANSFER";
  bendLengthM:number;
  samples:{timeS:number;liquidArcLengthM:number;momentumForceN:[number,number,number];excessOverGasN:[number,number,number]}[];
}

export interface ReviewedForceHistorySpec {
  sourceId:string;
  frameId:string;
  pointOrPatchId:string;
  antiAliasAndFullRecordReviewed:boolean;
  samples:{timeS:number;forceN:[number,number,number]}[];
  /** Exact power-of-two segment length; whole synchronized source must be retained. */
  segmentSamples:number;
  /** 0 or half segment, for a whole-record Welch partition. */
  overlapSamples:number;
}
export interface ReviewedForceSpectrumResult {
  method:"SYNCHRONOUS_SIGNED_WELCH_FORCE_CSD";
  status:"HOLD_STRUCTURAL_TRANSFER";
  source:ReviewedForceHistorySpec;
  sampleRateHz:number;
  frequencyResolutionHz:number;
  segmentCount:number;
  /** Mean-square response of demeaned windowed records, normalized by window energy. */
  windowedVarianceN2:[number,number,number];
  integratedAutoPsdN2:[number,number,number];
  relativeParsevalError:number;
  /** Cross convention Sij = Xi conjugate(Xj), one-sided; cross terms XY/XZ/YZ. */
  bins:{frequencyHz:number;autoN2Hz:[number,number,number];crossRealN2Hz:[number,number,number];crossImagN2Hz:[number,number,number];coherence:[number|null,number|null,number|null]}[];
}

export interface ReviewedPressureFieldSpec {
  sourceId:string;
  meshId:string;
  fieldName:"p"|"pAbsolute";
  basis:"KINEMATIC_GAUGE_M2S2"|"DYNAMIC_GAUGE_PA"|"ABSOLUTE_PA";
  referenceAbsolutePa?:number;
  densityKgM3?:number;
  vaporPressurePa:number;
  temperatureK:number;
  pressureUncertaintyPa:number;
  fullFieldAndDatumReviewed:boolean;
  expectedCellCount:number;
  cells:{cellId:string;positionM:[number,number,number];volumeM3:number;pressure:number}[];
}
export interface ReviewedPressureFieldResult {
  method:"SPATIAL_ABSOLUTE_PRESSURE_VAPOR_DIAGNOSTIC";
  status:"HOLD_PHASE_CHANGE_MODEL"|"REVIEW_SATURATION_UNCERTAINTY"|"NO_SUBSATURATION_IN_REVIEWED_CELLS_ONLY";
  source:ReviewedPressureFieldSpec;
  minAbsolutePa:number;
  minCellId:string;
  minPositionM:[number,number,number];
  totalVolumeM3:number;
  subsaturationVolumeM3:number;
  nearSaturationVolumeM3:number;
  cells:{cellId:string;positionM:[number,number,number];absolutePa:number;marginPa:number;class:"BELOW"|"UNCERTAIN"|"ABOVE"}[];
}
