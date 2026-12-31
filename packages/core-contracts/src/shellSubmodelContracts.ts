import type { Bs7608WeldClass } from "./dynamicsContracts";
import type { Vec3 } from "./math3d";

export interface TeeSubmodelMeshSpec {
  headerOdMm: number;
  headerWallMm: number;
  headerLengthM: number;
  branchOdMm: number;
  branchWallMm: number;
  branchLengthM: number;
  padThicknessMm?: number;
  padOuterRadiusMm?: number;
  nCirc?: number;
  nRings?: number;
  nBack?: number;
  nEnd?: number;
  nBranch?: number;
}

export interface TeeSubmodelMeshPayload {
  nodeCount: number;
  quadCount: number;
  nodeCoordsF32: Float32Array;
  quadConnU32: Uint32Array;
  elemThicknessM: Float32Array;
  /** 0 = header, 1 = reinforcing pad, 2 = branch */
  elemRegion: Uint8Array;
  weldToeRing: Uint32Array;
  header04tRing: Uint32Array;
  header10tRing: Uint32Array;
  branch04tRing: Uint32Array;
  branch10tRing: Uint32Array;
  headerMeanRadiusM: number;
  branchMeanRadiusM: number;
}

export interface TeeWeldHotspotAngle {
  angleDeg: number;
  header04tMpa: number;
  header10tMpa: number;
  headerHotspotMpa: number;
  branch04tMpa: number;
  branch10tMpa: number;
  branchHotspotMpa: number;
}

export interface TeeSignedStation {
  headerPatch?:{quads:number[][];nodes:{id:number;p:Vec3;u:Vec3;rotation:Vec3}[]};
  shearTerms?:Record<"inner"|"outer",{translation:number;curvature:number;director:number;total:number}>;
  gradients?: Record<"director"|"patch",Record<"membrane"|"bending"|"outer"|"inner",Vec3> & {
    outerGradient:[number,number,number,number];innerGradient:[number,number,number,number]
  }>;
  ring?:NonNullable<TeeSignedStation["gradients"]>["patch"];
  gradientIssue?:string;
  cylinder?:{axial:Vec3;transverse:Vec3;normal:Vec3} &
    Record<"membrane"|"bending"|"outer"|"inner",{mean:Vec3;equal:Vec3;curved:Vec3;corner:Vec3;min:Vec3;max:Vec3}>;
  side:"header"|"branch";angle:number;offset:number;node:number;element:number;axes:Vec3[];
  membrane:Vec3;bending:Vec3;outer:Vec3;inner:Vec3;envelope:number;
}
export interface TeeSubmodelStaticRequest {
  /** Physical moment about the branch cap. Absent preserves the native port signs. */
  rightHand?:boolean;
  /** Optional pressure transfer for explicitly positioned tee stations. */
  borePressure?:true;
  relativeRotation?:true;
  branchAspectLimit?:number;
  weldSubdivisions?:1|2|3;
  stationLayout?: "relocated" | "graded";
  mesh: TeeSubmodelMeshSpec;
  youngsModulusPa: number;
  poissonsRatio: number;
  densityKgM3: number;
  internalPressurePa: number;
  branchMomentNm: Vec3;
}

export interface TeeSubmodelStaticResult {
  weldPatch?:{divisions:number;depth:number;capDivisions:number;transition:number};
  branchBands?:{bands:number;originalMaxMm:number;maxMm:number;pitchMm:number;maxRatio:number};
  boreTransfer?:{headerRadiusM:number;branchRadiusM:number;capN:number;meanCapN:number;
    headerN:Vec3;branchN:Vec3;wallN:Vec3;wallNm:Vec3;stripN:number;balanceN:Vec3;reversed:number};
  appliedCap?:{originM:Vec3;forceN:Vec3;momentNm:Vec3;forcesN:Vec3[];nodes:number[]};
  signed?:{ends?:{side:number;nodes:number;forceN:Vec3;momentNm:Vec3}[];cuts?:{cut:"branch"|"header";nodes:number;forceN:Vec3;momentNm:Vec3;deltaN:Vec3;deltaNm:Vec3;forcePct:number|null;momentPct:number|null}[];cutIssue?:string;stations:TeeSignedStation[];rotationSolve?:"direct"|"pcg";iterations:number|null;residual:number;peakMPa:number;maxDifferenceMPa:number};
  /** Original SI motion for optional local recovery. Never read back from the display mesh. */
  shellMotion?:{p:Float64Array;u:Float64Array;rotation:Float64Array};
  recoveryIssue?:string;
  nodeCount: number;
  quadCount: number;
  dofCount: number;
  barlowHoopMpa: number;
  maxDispMm: number;
  maxVonMisesMpa: number;
  maxHeaderHotspotMpa: number;
  maxBranchHotspotMpa: number;
  governingScf: number;
  saddleHotspotMpa: number;
  crotchHotspotMpa: number;
  polarHotspots: TeeWeldHotspotAngle[];
  nodeCoordsF32: Float32Array;
  quadConnU32: Uint32Array;
  nodalDispF32: Float32Array;
  nodalVonMisesF32: Float32Array;
  elemRegion: Uint8Array;
  weldToeRing: Uint32Array;
}

export interface ShellModalBandMode {
  modeIndex: number;
  frequencyHz: number;
  omegaRadS: number;
  residualNorm: number;
}

export interface TeeModalBandRequest {
  mesh: TeeSubmodelMeshSpec;
  youngsModulusPa: number;
  poissonsRatio: number;
  densityKgM3: number;
  freqMinHz: number;
  freqMaxHz: number;
  modesPerShift?: number;
  numShifts?: number;
}

export interface TeeModalBandResult {
  dofCount: number;
  totalMassKg: number;
  converged: boolean;
  modes: ShellModalBandMode[];
  modeShapesF32: Float32Array;
}

export interface Iec60534AcousticSpec {
  p1Pa: number;
  p2Pa: number;
  massFlowKgS: number;
  tempK: number;
  molecularWeight: number;
  gamma?: number;
  flFactor?: number;
  fdModifier?: number;
  pipeIdMm: number;
  upstreamAttenuationDb?: number;
}

export interface IecBandPoint {
  centerFreqHz: number;
  bandwidthHz: number;
  bandPwlDb: number;
  wallPressurePsdPa2Hz: number;
  cutOnModeCount: number;
}

export interface DuctCutOnMode {
  circM: number;
  radialN: number;
  besselZero: number;
  cutOnFreqHz: number;
}

export interface Iec60534SpectrumResult {
  regime: number;
  pressureRatioP1P2: number;
  gasDensityDownstreamKgM3: number;
  speedOfSoundMs: number;
  mechanicalStreamPowerW: number;
  acousticEfficiency: number;
  totalInternalPwlDb: number;
  peakFrequencyHz: number;
  totalWallRmsPressurePa: number;
  cutOnModes: DuctCutOnMode[];
  bands: IecBandPoint[];
}

export interface TeeAiv3dPsdRequest {
  mesh: TeeSubmodelMeshSpec;
  acoustic: Iec60534AcousticSpec;
  youngsModulusPa: number;
  poissonsRatio: number;
  densityKgM3: number;
  dampingRatio: number;
  weldClass: Bs7608WeldClass;
  scf?: number;
  exposureHours: number;
  freqMinHz: number;
  freqMaxHz: number;
  modesPerShift?: number;
  numShifts?: number;
}

export interface TeeAivPolarFatigueAngle {
  angleDeg: number;
  headerRms04tMpa: number;
  headerRms10tMpa: number;
  headerHotspotRmsMpa: number;
  headerDirlikLifeHours: number;
  branchRms04tMpa: number;
  branchRms10tMpa: number;
  branchHotspotRmsMpa: number;
  branchDirlikLifeHours: number;
}

export interface TeeAivPsdFreqPoint {
  frequencyHz: number;
  wallPressurePsdPa2Hz: number;
  governingHotspotPsdMpa2Hz: number;
}

export interface TeeAiv3dPsdResult {
  nodeCount: number;
  quadCount: number;
  dofCount: number;
  extractedModeCount: number;
  modeFrequenciesHz: number[];
  iecSpectrum: Iec60534SpectrumResult;
  maxNodalRmsVmMpa: number;
  governingHeaderHotspotRmsMpa: number;
  governingBranchHotspotRmsMpa: number;
  governingHotspotAngleDeg: number;
  governingDirlikLifeHours: number;
  governingRayleighLifeHours: number;
  governingDirlikDamage: number;
  passesDirlik: boolean;
  polarFatigue: TeeAivPolarFatigueAngle[];
  governingPsdCurve: TeeAivPsdFreqPoint[];
  nodeCoordsF32: Float32Array;
  quadConnU32: Uint32Array;
  nodalRmsVmPaF32: Float32Array;
  elemRegion: Uint8Array;
  weldToeRing: Uint32Array;
}

export interface TeeSubmodelPort {
  cancelAdvancedWasm?():boolean;
  buildPreviewMesh(spec: TeeSubmodelMeshSpec): TeeSubmodelMeshPayload;
  computeIec60534Spectrum(spec: Iec60534AcousticSpec): Iec60534SpectrumResult;
  solveStaticSubmodel(req: TeeSubmodelStaticRequest): Promise<TeeSubmodelStaticResult>;
  solveModalBand(req: TeeModalBandRequest): Promise<TeeModalBandResult>;
  solveTeeAiv3dPsd(req: TeeAiv3dPsdRequest): Promise<TeeAiv3dPsdResult>;
}

export type StripOptions={
  harmonics:number; order:number; reach:number; neighbours:number; tolerance:number; maxSteps:number;
};
export type StripJob={
  deck:TeeSubmodelStaticRequest; options:StripOptions;
  motion:NonNullable<TeeSubmodelStaticResult["shellMotion"]>;
  quads:Uint32Array; regions:Uint8Array;
  stations:Pick<TeeSignedStation,"node"|"element"|"side"|"angle"|"offset">[];
};
export type StripReading={
  gauge:string; node:number; element:number; face:"outer"|"inner"; pointM:Vec3;
  dTuA:number; dAuT:number; shearMPa:number;
};
export type StripResult={
  rows:StripReading[]; buried:string[]; iterations:number; residual:number; converged:boolean;
  shearModulusMPa:number; headerReachM:number; branchReachM:number; freeDofs:number;
};
