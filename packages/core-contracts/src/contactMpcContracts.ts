export interface BoltedFlangeSubmodelSpec {
  innerRadiusM: number;
  outerRadiusM: number;
  gasketOuterRadiusM: number;
  boltCircleRadiusM: number;
  flangeThicknessM: number;
  numBolts: number;
  boltPreloadN: number;
  boltStiffnessNm: number;
  gasketStiffnessNm3: number;
  internalPressurePa: number;
  externalAxialTensionN: number;
  minGasketSeatingMpa: number;
}

export interface RadialContactProfilePoint {
  radiusMm: number;
  contactPressureMpa: number;
  axialGapMm: number;
}

export interface BoltedFlangeSubmodelResult {
  dofCount: number;
  converged: boolean;
  boltPreloadKn: number;
  boltOperatingKn: number;
  pryingIncreasePct: number;
  gasketAvgPressureMpa: number;
  gasketMinPressureMpa: number;
  gasketMaxPressureMpa: number;
  gasketLiftoffFraction: number;
  maxFlangeVmMpa: number;
  passesLeakTightness: boolean;
  radialProfile: RadialContactProfilePoint[];
}

export interface PipeShoeContactSpec {
  shoeLengthM: number;
  shoeWidthM: number;
  shoeHeightM: number;
  frictionMu: number;
  verticalLoadN: number;
  lateralLoadN: number;
  pipeLateralStiffnessNm: number;
}

export interface PipeShoeContactResult {
  dofCount: number;
  converged: boolean;
  stateLabel: "STICK" | "SLIDING" | "LIFT_OFF";
  normalReactionKn: number;
  frictionReactionKn: number;
  frictionResultantMagnitudeKn?: number;
  frictionResultantKn?: [number,number,number];
  grossNodalFrictionKn?: number;
  coulombBreakawayKn: number;
  maxLateralDispMm: number;
  maxLiftoffGapMm: number;
  maxPenetrationMm: number;
  maxVonMisesMpa: number;
}

export interface AsmePcc1BoltCheck {
  totalBoltAreaMm2: number;
  gasketAreaMm2: number;
  hydrostaticEndForceKn: number;
  initialGasketStressMpa: number;
  operatingGasketStressMpa: number;
  boltTensileStressMpa: number;
  jointStiffnessFactorC: number;
  estimatedOperatingBoltKn: number;
}

export interface ContactMpcPort {
  evaluateAsmePcc1Estimate(spec: BoltedFlangeSubmodelSpec, boltRootDiameterMm: number): AsmePcc1BoltCheck;
  evaluateShoeBreakawayEstimate(spec: PipeShoeContactSpec): {
    predictedState: "STICK" | "SLIDING" | "LIFT_OFF";
    breakawayForceKn: number;
    netDrivingForceKn: number;
  };
  solveBoltedFlangeSubmodel(spec: BoltedFlangeSubmodelSpec): Promise<BoltedFlangeSubmodelResult>;
  solvePipeShoeSubmodel(spec: PipeShoeContactSpec): Promise<PipeShoeContactResult>;
}
