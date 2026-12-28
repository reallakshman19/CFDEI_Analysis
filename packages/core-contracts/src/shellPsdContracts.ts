import type { Bs7608WeldClass } from "./dynamicsContracts";

export interface CylinderShellSpec {
  outerDiameterMm: number;
  wallThicknessMm: number;
  unsupportedLengthM: number;
  youngsModulusPa: number;
  poissonsRatio: number;
  densityKgM3: number;
  /** Maximum circumferential wave number n to evaluate (e.g. 6) */
  maxCircOrder?: number;
  /** Maximum axial half-wave number m to evaluate (e.g. 3) */
  maxAxialOrder?: number;
}

export interface CylinderShellModeEntry {
  circOrderN: number;
  axialOrderM: number;
  frequencyHz: number;
  inAivBand: boolean;
}

export interface CylinderShellModalResult {
  meanRadiusM: number;
  dOverT: number;
  ringFrequencyHz: number;
  modes: CylinderShellModeEntry[];
  aivBandModeCount: number;
}

export interface PsdModeSpec {
  frequencyHz: number;
  dampingRatio: number;
  modalMassKg: number;
  modalParticipation: number;
  modalStressPa: number;
}

export interface PsdAnchorPoint {
  frequencyHz: number;
  psdValue: number;
}

export interface ModalPsdFatigueSpec {
  modes: PsdModeSpec[];
  inputPsd: PsdAnchorPoint[];
  freqMinHz: number;
  freqMaxHz: number;
  numFreqSteps: number;
  weldClass: Bs7608WeldClass;
  scf?: number;
  wallThicknessMm: number;
  exposureHours: number;
}

export interface PsdResponsePoint {
  frequencyHz: number;
  inputPsd: number;
  stressPsdMpa2Hz: number;
}

export interface ModalPsdFatigueResult {
  rmsStressMpa: number;
  peak3SigmaStressMpa: number;
  m0Mpa2: number;
  m1Mpa2Hz: number;
  m2Mpa2Hz2: number;
  m4Mpa2Hz4: number;
  zeroCrossingFreqHz: number;
  peakRateHz: number;
  irregularityFactorGamma: number;
  bandwidthEpsilon: number;
  rayleighDamage: number;
  rayleighLifeHours: number;
  dirlikDamage: number;
  dirlikLifeHours: number;
  passesDirlik: boolean;
  spectrum: PsdResponsePoint[];
}

export interface AivJunctionPsdInput {
  outerDiameterMm: number;
  wallThicknessMm: number;
  unsupportedLengthM: number;
  soundPowerPwlDb: number;
  gasDensityKgM3: number;
  speedOfSoundMs: number;
  dampingRatio: number;
  weldClass: Bs7608WeldClass;
  scf: number;
  exposureHours: number;
}

export interface AivJunctionPsdOutput {
  shellModes: CylinderShellModalResult;
  acousticRmsPressurePa: number;
  acousticPsdVariancePa2?:number;
  acousticTargetVariancePa2?:number;
  modelAuthority?:"analytical-shell-heuristic-fatigue-screen";
  psdFatigue: ModalPsdFatigueResult;
}

export interface HotspotExtrapInput {
  sigma04tMpa: number;
  sigma10tMpa: number;
  sigma09tMpa?: number;
  sigma14tMpa?: number;
}

export interface HotspotExtrapOutput {
  linearHotspotMpa: number;
  quadraticHotspotMpa?: number;
  governingHotspotMpa: number;
}

export interface ShellPsdPort {
  evaluateCylinderShellModes(spec: CylinderShellSpec): CylinderShellModalResult;
  solveModalPsdFatigue(spec: ModalPsdFatigueSpec): ModalPsdFatigueResult;
  evaluateAivJunctionPsd(input: AivJunctionPsdInput): AivJunctionPsdOutput;
  extrapolateHotspotStress(input: HotspotExtrapInput): HotspotExtrapOutput;
}
