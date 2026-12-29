import type { Vec3 } from "./math3d";

export type SurgeNodeKind =
  | "junction"
  | "reservoir"
  | "valve"
  | "dead_end"
  | "pump_trip"
  | "surge_vessel"
  | "air_valve"
  | "relief_valve";

export interface PumpTripSpec {
  suctionPressurePa: number;
  ratedHeadM: number;
  shutoffHeadM: number;
  ratedFlowM3s: number;
  ratedRpm: number;
  inertiaKgM2: number;
  tripTimeS: number;
  hasCheckValve: boolean;
  useSuter4Quadrant?: boolean;
}

export interface AirValveSpec {
  inflowOrificeMm: number;
  outflowOrificeMm: number;
  cd?: number;
}

export interface ReliefValveSpec {
  setPressurePa: number;
  fullOpenPressurePa: number;
  fullOpenFlowM3s: number;
}

export interface SurgeVesselSpec {
  initialGasVolumeM3: number;
  polytropicExponent: number;
  orificeLossCoeff: number;
}

export interface TimedValveSpec {
  downstreamPressurePa: number;
  closeStartS: number;
  closeDurationS: number;
  closureExponent?: number;
}

export interface SurgeNetNodeSpec {
  id: string;
  positionM: Vec3;
  kind: SurgeNodeKind;
  reservoirPressurePa?: number;
  reservoirStepPressurePa?: number;
  valve?: TimedValveSpec;
  pump?: PumpTripSpec;
  surgeVessel?: SurgeVesselSpec;
  airValve?: AirValveSpec;
  reliefValve?: ReliefValveSpec;
}

export interface SurgeNetPipeSpec {
  id: string;
  startNode: number;
  endNode: number;
  innerDiameterMm: number;
  wallThicknessMm: number;
  lengthOverrideM?: number;
  darcyFriction: number;
  initialFlowM3s: number;
  waveSpeedOverrideMs?: number;
  hasCheckValve?: boolean;
  checkValveSlamVelMs?: number;
}

export interface SurgeNetworkSpec {
  fluidDensityKgM3: number;
  fluidBulkModulusPa: number;
  pipeYoungsModulusPa: number;
  vaporPressurePa: number;
  initialRefPressurePa: number;
  simulationTimeS: number;
  minReachesShortestPipe: number;
  enableDvcm: boolean;
  nodes: SurgeNetNodeSpec[];
  pipes: SurgeNetPipeSpec[];
}

export interface SurgeTimeSample {
  timeS: number;
  maxNetworkPressurePa: number;
  minNetworkPressurePa: number;
  totalVaporCavityLiters: number;
  maxBendThrustN: number;
  pumpSpeedRatio: number;
  surgeVesselGasVolM3: number;
  nodePressuresPa: number[];
  nodePressureTractionN: Vec3[]; // signed pressure-only diagnostic, not total fitting forces
}

export interface SurgeNodeEnvelope {
  nodeId: string;
  maxPressurePa: number;
  minPressurePa: number;
  maxVaporCavityLiters: number;
  peakUnbalancedForceN: number;
  peakForceVecN: Vec3;
  cavitated: boolean;
}

export interface SurgeReachEnvelope {
  pipeId: string;
  waveSpeedMs: number;
  nominalWaveSpeedMs:number;
  waveSpeedAdjustmentPct:number;
  numReaches: number;
  maxPressurePa: number;
  minPressurePa: number;
  peakAxialThrustN: number;
  checkValveSlammed: boolean;
}

export interface SurgeNetworkResult {
  nodeCount: number;
  pipeCount: number;
  dtS: number;
  totalSteps: number;
  peakPressurePa: number;
  minPressurePa: number;
  maxVaporCavityLiters: number;
  peakBendThrustN: number;
  cavitationOccurred: boolean;
  nodeEnvelopes: SurgeNodeEnvelope[];
  reachEnvelopes: SurgeReachEnvelope[];
  history: SurgeTimeSample[];
}

export interface SurgeNetworkPort {
  solveSurgeNetworkFastTs(spec: SurgeNetworkSpec): SurgeNetworkResult;
  solveSurgeNetworkWasm(spec: SurgeNetworkSpec): Promise<SurgeNetworkResult>;
}
