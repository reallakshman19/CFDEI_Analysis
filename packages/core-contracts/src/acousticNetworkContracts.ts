import type { Vec3 } from "./math3d";

export type AcousticNetBcKind = "internal" | "open" | "closed" | "anechoic";

export interface AcousticNetNodeSpec {
  id: string;
  positionM: Vec3;
  bcKind: AcousticNetBcKind;
  anechoicIdMm?: number;
  bottleVolumeM3?: number;
  deadLeg?: [lengthM: number, innerDiameterMm: number];
}

export interface AcousticNetPipeSpec {
  id: string;
  startNode: number;
  endNode: number;
  innerDiameterMm: number;
  lengthOverrideM?: number;
  dampingFactor?: number;
}

export interface AcousticNetOrificeSpec {
  id: string;
  startNode: number;
  endNode: number;
  resistancePaSM3: number;
  inertanceKgM4?: number;
}

export interface AcousticHarmonicSourceSpec {
  nodeIndex: number;
  qReM3s: number;
  qImM3s: number;
}

export interface AcousticNetworkSpec {
  fluidDensityKgM3: number;
  speedOfSoundMs: number;
  kinematicViscosityM2s?: number;
  linePressurePa: number;
  nodes: AcousticNetNodeSpec[];
  pipes: AcousticNetPipeSpec[];
  orifices?: AcousticNetOrificeSpec[];
  sources: AcousticHarmonicSourceSpec[];
  freqMinHz: number;
  freqMaxHz: number;
  numFreqSteps: number;
  discreteFreqsHz?: number[];
}

export interface AcousticReachPeakForce {
  pipeId: string;
  peakFrequencyHz: number;
  peakForceN: number;
  peakForceVecN: Vec3;
}

export interface AcousticNodePeakResult {
  nodeId: string;
  peakFrequencyHz: number;
  peakPulsationPpPa: number;
  peakPulsationPct: number;
  api618LimitPctAtPeak: number;
  passesApi618: boolean;
}

export interface AcousticNetworkSweepPoint {
  frequencyHz: number;
  maxPulsationPpPa: number;
  maxPulsationPct: number;
  api618LimitPct: number;
  maxShakingForceN: number;
  nodePpPa: number[];
}

export interface AcousticNetworkResult {
  nodeCount: number;
  pipeCount: number;
  peakFrequencyHz: number;
  peakPulsationPpPa: number;
  peakPulsationPct: number;
  peakShakingForceN: number;
  passesApi618: boolean;
  acousticModesHz: number[];
  nodePeaks: AcousticNodePeakResult[];
  reachPeakForces: AcousticReachPeakForce[];
  spectrum: AcousticNetworkSweepPoint[];
}

export interface CompressorCylinderSpec {
  rpm: number;
  boreMm: number;
  strokeMm: number;
  rodDiameterMm: number;
  conrodLengthMm: number;
  doubleActing: boolean;
  clearanceFraction: number;
  pressureRatio: number;
  gamma: number;
  throwPhasesDeg: number[];
  maxHarmonicOrder: number;
}

export interface CompressorHarmonicOrder {
  order: number;
  frequencyHz: number;
  qReM3s: number;
  qImM3s: number;
  amplitudeM3s: number;
}

export interface CompressorHarmonicResult {
  fundamentalHz: number;
  meanDischargeFlowM3s: number;
  volumetricEfficiency: number;
  harmonics: CompressorHarmonicOrder[];
}

export interface Api618SpeedSweepSpec {
  network: AcousticNetworkSpec;
  compressor: CompressorCylinderSpec;
  injectionNodeIndex: number;
  rpmMin: number;
  rpmMax: number;
  numRpmSteps: number;
}

export interface Api618RpmPoint {
  rpm: number;
  fundamentalHz: number;
  governingOrder: number;
  governingFreqHz: number;
  rssPulsationPct: number;
  maxOrderPulsationPct: number;
  api618LimitPct: number;
  maxShakingForceN: number;
  passesApi618: boolean;
}

export interface Api618SpeedSweepResult {
  worstRpm: number;
  worstOrder: number;
  worstPulsationPct: number;
  worstShakingForceN: number;
  passesAllSpeeds: boolean;
  criticalRpms: number[];
  sweep: Api618RpmPoint[];
}

export interface AcousticNetworkPort {
  solveReviewedBranchedAcoustic?(input:ReviewedBranchedAcousticInput):ReviewedBranchedAcousticResult;
  cancelAdvancedWasm?():boolean;
  synthesizeCompressorHarmonics(spec: CompressorCylinderSpec): CompressorHarmonicResult;
  solveNetworkFastTs(spec: AcousticNetworkSpec): AcousticNetworkResult;
  solveNetworkWasm(spec: AcousticNetworkSpec): Promise<AcousticNetworkResult>;
  solveApi618SpeedSweepFastTs(spec: Api618SpeedSweepSpec): Api618SpeedSweepResult;
  solveApi618SpeedSweepWasm(spec: Api618SpeedSweepSpec): Promise<Api618SpeedSweepResult>;
}

export interface ReviewedBranchedAcousticInput {
  sourceId:string;
  network:AcousticNetworkSpec;
  frequencyHz:number;
  reviewedPhysicalCapNodeIds:string[];
  sourceReviewed:boolean;
}
export interface ReviewedBranchedAcousticResult {
  method:"PIPE_ONLY_COHERENT_ACOUSTIC_ADMITTANCE";
  status:"HOLD_TOTAL_STRUCTURAL_TRANSFER";
  input:ReviewedBranchedAcousticInput;
  sourceKey:string;
  nodePressures:{nodeId:string;realPa:number;imagPa:number}[];
  capSources:{nodeId:string;pipeId:string;positionM:Vec3;forceRealN:Vec3;forceImagN:Vec3}[];
  maxRelativeFlowResidual:number;
}
