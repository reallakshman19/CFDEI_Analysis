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
  reservoirPressurePa: number; // gauge Pa; atmosphere 101325 Pa absolute
  initialVelocityMs: number;
  valveClosureTimeS: number;
  simulationTimeS: number;
  numReaches: number;
  vaporPressurePa?: number; // absolute Pa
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
  pressureDatum:string;
  vaporFloorGaugePa:number;
  requestedDurationS:number;
  actualDurationS:number;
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
  dynamicAmplificationFactor: number|null;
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
  solveAcousticTmm(spec: AcousticTmmSpec): AcousticTmmResult;
  solveWaterHammerMoc(spec: WaterHammerMocSpec): WaterHammerMocResult;
  solveWaterHammerMocWasm?(spec:WaterHammerMocSpec):Promise<WaterHammerMocResult>;
  solveModalTransient(spec: ModalTransientSpec): ModalTransientResult;
  evaluatePipeSpanModal(spec: PipeSpanModalSpec): PipeSpanModalResult;
}
