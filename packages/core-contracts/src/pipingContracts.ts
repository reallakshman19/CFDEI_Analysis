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

export type FluidPhase = "gas" | "liquid" | "two_phase" | "unknown";
export type LofBand = "low" | "medium" | "high";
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
  mode?: "cantilever" | "ei_matrix";
  fittingType?: string;
  branchLengthBand?: string;
  valveCount?: string;
  parentScheduleSbc?: string;
  sbcNominalDia?: string;
  locationOnParent?: string;
  mainLofOverride?: number;
}

export interface DeadLegSpec {
  /** Explicit attachment bore/length are not derived from the mainline host geometry. Legacy materialized branch records keep their existing geometry tracking. */
  geometryAuthority?: "EXPLICIT_ATTACHMENT" | "MATERIALIZED_SEGMENT";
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
  localGuide?: {up: Vec3; stiffnessNmm:number; restId:string};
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
  smallWallMm?: number;
  startBoreMm?: number;
  endBoreMm?: number;
  isEccentric?: boolean;
  offsetXMm?: number;
  offsetYMm?: number;
  bendRadiusMm?: number;
  rawType?: string;
}

export interface PipingNodeSpec {
  installed?: import("./installedPiping").InstalledPart;
  id: string;
  label: string;
  positionM: Vec3;
  sourceAnchorIds?: string[];
  kind: PipingNodeKind;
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

export interface PipingSegmentSpec {
  sectionSource?: string;
  sectionHistory?: string[];
  id: string;
  label: string;
  startNodeId: string;
  endNodeId: string;
  sourceBinding?: { componentId: string; segmentId: string; startAnchorId: string; endAnchorId: string; startStationMm?: number; endStationMm?: number };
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
  /** Optional CAD component class for flange/valve/reducer segments (defaults to PIPE) */
  componentClass?: PipingComponentClass;
  /** Explicit CAD component graphic dimensions & subtype metadata */
  componentGraphic?: PipingComponentGraphicSpec;
}

export interface PipingNetworkSpec {
  routeTemplates?: {name:string;reference:string;command:string;section:Omit<PipingSegmentSpec,"id"|"label"|"startNodeId"|"endNodeId">}[];
  massChanges?: {id:string;label:string;kg:string;cgMm:string[];source?:string;reason:string}[];
  /** Draft engineering inputs only. A fresh review is required after reopening or editing. */
  assemblyInputs?: Record<string,string>;
  installedFlowInputs?: Record<string,string>;
  sourceXml?: string;
  lineClass?: { nps: string; schedule: string; grade?: string; tempC?: number; ratingClass?: 150 | 300 | 600 | 900; designPressureBar?: number };
  id: string;
  name: string;
  description?: string;
  nodes: PipingNodeSpec[];
  segments: PipingSegmentSpec[];
  uxmlMeta?: import("./uxmlContracts").UxmlDocumentMeta;
  structuralSource?: import("./pipeStressSourceEvidence").PipingStructuralSource;
}

export interface SegmentScreeningResult {
  segmentId: string;
  lengthM: number;
  innerDiameterMm: number;
  dOverT: number;
  kineticEnergyPa: number; // rho * v^2
  machNumber: number;
  fvParameter: number;
  fitLof: number;
  fitBand: LofBand;
  notes: string[];
}

export interface NodeScreeningResult {
  nodeId: string;
  /** Local or attenuated AIV internal sound power level (dB re 1e-12 W) */
  aivPwlDb: number;
  aivLimitDb: number;
  aivLof: number;
  cavitationSigma?: number;
  cavitationLof: number;
  deadLegFreqHz?: number;
  deadLegStrouhal?: number;
  deadLegLof: number;
  deadLegT26Lof?: number;
  deadLegT26Ratio?: number;
  sbcNaturalFreqHz?: number;
  sbcLof: number;
  twMountedHz?: number;
  twFreqRatio?: number;
  twLof?: number;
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
