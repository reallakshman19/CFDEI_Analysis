import type { Vec3 } from "./math3d";

export type PipingNodeKind =
  | "anchor"
  | "guide"
  | "elbow"
  | "tee"
  | "reducer"
  | "valve"
  | "psv"
  | "flange"
  | "dead_leg"
  | "sbc"
  | "free";

export type PipingSupportClass = "stiff" | "medium_stiff" | "medium" | "flexible";

export type BranchWeldType =
  | "unreinforced_stub"
  | "weldolet"
  | "forged_tee"
  | "full_encirclement_saddle";

export type FluidPhase = "gas" | "liquid" | "two_phase";
export type LofBand = "low" | "medium" | "high" | "unassessed";
export type EiFailureMechanism = "FIT" | "AIV" | "CAV" | "HFAE" | "SBC" | "TW";

export interface AcousticSourceSpec {
  /** Upstream absolute pressure P1 (Pa) */
  p1Pa: number;
  /** Downstream absolute pressure P2 (Pa) */
  p2Pa: number;
  /** Mass flow rate W (kg/s) */
  massFlowKgS: number;
  /** Upstream gas temperature T1 (K) */
  tempK: number;
  /** Gas molecular weight MW (kg/kmol, e.g. 18-29 for natural gas/air) */
  molecularWeight: number;
  /** Ratio of specific heats k = Cp/Cv (default 1.3) */
  gamma?: number;
  /** Valve low-noise trim attenuation (dB) subtracted from Carucci-Mueller source PWL */
  lowNoiseTrimDb?: number;
  /** Explicit EI source factor; absent legacy value is provisional. */
  sonicFactor?: "nonsonic" | "sonic" | "upper_estimate";
  /** Optional valve pressure recovery factor FL for liquid cavitation (default 0.7) */
  flFactor?: number;
  /** Fluid vapor pressure Pv (Pa) for liquid cavitation screening */
  vaporPressurePa?: number;
  /** Explicit host pipe segment ID for downstream tailpipe properties */
  hostSegmentId?: string;
}

export interface SbcAttachmentSpec {
  /** Nominal small-bore branch OD (mm), typically <= 60.3 mm (2") */
  branchOdMm: number;
  /** Branch wall thickness (mm) */
  branchWallMm: number;
  /** Cantilevered overhang length from mainline OD to valve CG (m) */
  overhangLengthM: number;
  /** Cantilevered mass of valve, flange, and instrument (kg) */
  cantileverMassKg: number;
  /** True if braced in two orthogonal planes back to mainline */
  bracedTwoPlanes: boolean;
  /** Weld detail: socket-weld has higher fatigue notch severity than butt-weld */
  socketWelded: boolean;
  /** Explicit host segment ID on mainline run */
  hostSegmentId?: string;
  /** Screening mode: simplified physical cantilever or EI Table 3 / GS 09 matrix */
  mode?: "cantilever" | "ei_matrix" | "source_scores";
  sourceGeometryScore?: number;
  sourceLocationScore?: number;
  fittingType?: string;
  branchLengthBand?: string;
  valveCount?: string;
  parentScheduleSbc?: string;
  sbcNominalDia?: string;
  locationOnParent?: string;
  mainLofOverride?: number;
}

export interface DeadLegSpec {
  /** Closed side-branch length L from mainline ID to blind/valve face (m) */
  lengthM: number;
  /** Branch internal diameter d (mm) */
  branchIdMm: number;
  /** True if branch entrance edge is chamfered/rounded (reduces lock-in factor) */
  chamferedEntrance?: boolean;
  /** Explicit host mainline segment ID (prevents downstream header aliasing) */
  hostSegmentId?: string;
}

export interface PipingThermowellSpec {
  tag?: string;
  shape: "straight" | "tapered" | "stepped";
  lengthMm: number;
  rootOdMm: number;
  tipOdMm: number;
  boreMm: number;
  reducedLengthMm?: number;
  gussets?: boolean;
  youngPa?: number;
  solidDensityKgM3?: number;
  designVelocityMs?: number;
  hostSegmentId?: string;
}

export interface PipingSourceSupport {
  sourceId: string;
  sourceKind: string;
  sourceHostSegmentId: string;
  sourceStationMm: number;
  sourceStoredUp?: string;
  sourceRestraint: Record<string, unknown>;
}

export type PipingComponentClass =
  | "PIPE"
  | "FLANGE"
  | "VALVE"
  | "REDUCER"
  | "OLET"
  | "TEE"
  | "ELBOW"
  | "RIGID";

export interface PipingSupportRecordSpec {
  id: string;
  tag?: string;
  family: string;
  axis?: string;
  sign?: string;
  gapMm?: number;
  springResolved?: boolean;
  hostSegmentId?: string;
  sourceAttrs?: Record<string, unknown>;
}

export interface PipingComponentGraphicSpec {
  subtype?: string;
  endPrep?: string;
  flangeOdMm?: number;
  flangeThicknessMm?: number;
  flangeHubBaseOdMm?: number;
  flangeHubEndOdMm?: number;
  flangeBoltCount?: number;
  flangeBoltCircleMm?: number;
  flangeBoltHoleMm?: number;
  flangeMatingFace?: "EP1" | "EP2" | "CENTER";
  flangeVisualKind?: string;
  cpPointM?: Vec3;
  valveOverallHeightMm?: number;
  valveHandwheelDiaMm?: number;
  flowDirection?: "FORWARD" | "REVERSE";
  operatorDir?: Vec3;
  smallOdMm?: number;
  startBoreMm?: number;
  endBoreMm?: number;
  isEccentric?: boolean;
  offsetXMm?: number;
  offsetYMm?: number;
  bendRadiusMm?: number;
  rawType?: string;
  sourcePortRole?:string;
  headerOdMm?:number;headerWallMm?:number;branchOdMm?:number;branchWallMm?:number;
}

export interface PipingNodeSpec {
  id: string;
  label: string;
  positionM: Vec3;
  kind: PipingNodeKind;
  /** Original restraint rows, not equivalent to the screening node kind. */
  sourceSupports?: PipingSourceSupport[];
  supportClass?: PipingSupportClass;
  weldType?: BranchWeldType;
  /** Branch OD (mm) at tees/stub-ins for d/D AIV severity factor */
  branchOdMm?: number;
  /** Normalized GraphicMappingProtocol.v1 support/restraint records attached at this node */
  supports?: PipingSupportRecordSpec[];
  /** Explicit CAD component metadata for node-resident valves/flanges */
  componentGraphic?: PipingComponentGraphicSpec;
  acousticSource?: AcousticSourceSpec;
  sbc?: SbcAttachmentSpec;
  deadLeg?: DeadLegSpec;
  thermowell?: PipingThermowellSpec;
}

/** Explicit source attributes. No defaults or selected catalog values are invented. */
export interface PipingStructuralSource {
  sourceComponentId:string;
  material?:string;
  metalDensityKgM3?:number;
  installedTempC?:number;
  operatingTempC?:number;
  corrosionAllowanceMm?:number;
  insulationThicknessMm?:number;
  insulationDensityKgM3?:number;
  componentDryMassKg?:number;
}

export interface PipingSegmentSpec {
  id: string;
  label: string;
  startNodeId: string;
  endNodeId: string;
  npsLabel: string;
  schedule: string;
  outerDiameterMm: number;
  wallThicknessMm: number;
  fluidPhase: FluidPhase;
  fluidDensityKgM3: number;
  fluidVelocityMs: number;
  speedOfSoundMs: number;
  /** Optional dynamic viscosity (Pa*s) for EI Table T2-2 gas viscosity factor FVF = sqrt(mu / 1e-3). */
  fluidViscosityPaS?: number;
  operatingPressurePa: number;
  supportClass: PipingSupportClass;
  /** Geometry-only exchanges retain provisional process/support inputs until reviewed. */
  fitInputBasis?: "provisional" | "reviewed";
  /** Optional CAD component class for flange/valve/reducer segments (defaults to PIPE) */
  componentClass?: PipingComponentClass;
  /** Explicit CAD component graphic dimensions & subtype metadata */
  componentGraphic?: PipingComponentGraphicSpec;
  structuralSource?:PipingStructuralSource;
  sourceRigidOffset?:{hostComponentId:string;hostSegmentId:string;stationMm:number;rootAnchorId:string;offsetMm:number};
}

export interface PipingNetworkSpec {
  id: string;
  name: string;
  description?: string;
  nodes: PipingNodeSpec[];
  segments: PipingSegmentSpec[];
  uxmlMeta?: import("./uxmlContracts").UxmlDocumentMeta;
}

export interface SegmentScreeningResult {
  segmentId: string;
  lengthM: number;
  innerDiameterMm: number;
  dOverT: number;
  kineticEnergyPa: number; // rho * v^2
  machNumber: number;
  fvParameter: number;
  fitLof: number | null;
  fitStatus: "assessed" | "provisional" | "held";
  fitBand: LofBand;
  notes: string[];
}

export interface NodeScreeningResult {
  nodeId: string;
  /** Local or attenuated AIV internal sound power level (dB re 1e-12 W) */
  aivPwlDb: number;
  aivLimitDb: number;
  aivLof: number;
  aivStatus?: "diagnostic" | "held" | "not_applicable";
  aivSourceStatus?: "assessed" | "provisional" | "no_excitation" | "held";
  aivSourceNote?: string;
  aivSourcePwlDb?: number | null;
  cavitationSigma?: number;
  cavitationLof: number | null;
  cavitationStatus?: "diagnostic" | "held";
  cavitationRegime?: string;
  deadLegFreqHz?: number;
  deadLegStrouhal?: number;
  deadLegLof: number;
  deadLegT26Lof?: number;
  deadLegT26Ratio?: number;
  deadLegT26Status?: "assessed" | "held";
  deadLegT26Reason?: string;
  deadLegQwLof?: number;
  sbcNaturalFreqHz?: number;
  sbcLof: number | null;
  sbcStatus?: "assessed"|"diagnostic"|"held";
  twMountedHz?: number;
  twFreqRatio?: number;
  twLof?: number | null;
  twStatus?: "assessed"|"held";
  governingMechanism: EiFailureMechanism;
  governingLof: number;
  governingBand: LofBand;
  recommendations: string[];
}

export interface PipingScreeningReport {
  networkId: string;
  networkName: string;
  evaluatedIso: string;
  maxLof: number;
  governingBand: LofBand;
  governingMechanism: EiFailureMechanism;
  highRiskCount: number;
  mediumRiskCount: number;
  fitUnassessedCount: number;
  fitProvisionalCount: number;
  segmentResults: Record<string, SegmentScreeningResult>;
  nodeResults: Record<string, NodeScreeningResult>;
  summaryFindings: string[];
}

export interface PipeScheduleInfo {
  nps: string;
  odMm: number;
  wallsMm: Record<string, number>;
}

export interface AivNetworkPathRow {
  sourceNodeId: string;
  sourceLabel: string;
  targetNodeId: string;
  targetLabel: string;
  hops: number;
  pathLengthM: number;
  lOverD: number;
  sourcePwlDb: number;
  arrivingPwlDb: number;
  limitDb: number;
  marginDb: number;
  aivLof: number;
  band: LofBand;
}

export interface PipingScreeningPort {
  evaluateNetwork(spec: PipingNetworkSpec): PipingScreeningReport;
  parsePcf(pcfText: string, name?: string): PipingNetworkSpec;
  parseEit?: (eitText: string, name?: string) => import("./eitContracts").EitProjectData;
  parseUxml?: (uxmlText: string, name?: string) => import("./uxmlContracts").UxmlParseResult;
  exportUxml?: (spec: PipingNetworkSpec) => string;
  listPipeSchedules?: () => readonly PipeScheduleInfo[];
  traceAivPaths?: (spec: PipingNetworkSpec) => AivNetworkPathRow[];
}
