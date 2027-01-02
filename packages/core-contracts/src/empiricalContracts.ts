export type EmpiricalMethodId =
  | "fit"
  | "aiv_t27"
  | "fip_t26"
  | "cavitation"
  | "transient"
  | "sbc"
  | "thermowell_ei_t4"
  | "thermowell_ptc193"
  | "bs7608_fatigue"
  | "b313_elbow"
  | "benchmarks";

export type EmpiricalFieldValue = string | number | boolean | undefined;
export type EmpiricalFieldMap = Record<string, EmpiricalFieldValue>;

export type EmpiricalDomainStatus =
  | "in_domain"
  | "review_required"
  | "out_of_domain"
  | "input_error";

export type EmpiricalLofBand = "VERY_HIGH" | "HIGH" | "MEDIUM" | "LOW" | "UNASSESSED";

export interface EmpiricalSeries {
  label: string;
  x: number[];
  y: number[];
  xLabel?: string;
  yLabel?: string;
  thresholdY?: number;
  thresholdLabel?: string;
}

export interface EmpiricalResult {
  methodId: EmpiricalWorkspaceTabId;
  domainStatus: EmpiricalDomainStatus;
  lof: number | null;
  band: EmpiricalLofBand;
  values: Record<string, number | string | null>;
  warnings: string[];
  series?: EmpiricalSeries[];
  errorMessage?: string;
  basisNote?: string;
}

export type BenchmarkSourceMethod =
  | "FIT"
  | "FIT_SUPPORT"
  | "FIP_EI"
  | "TW_EI"
  | "AIV"
  | "CAV_FLASH"
  | "TRANS"
  | "SBC";

export interface EmpiricalBenchmarkCase {
  id: string;
  method: BenchmarkSourceMethod;
  methodId: Exclude<EmpiricalMethodId, "benchmarks">;
  label: string;
  source: string;
  edition?: string;
  locator?: string;
  originId?: string;
  inputs: EmpiricalFieldMap;
  expected: Record<string, number | string | null>;
  published?: Record<string, number>;
  tolerance?: { absolute?: number; relative?: number };
}

export interface EmpiricalBenchmarkRow {
  id: string;
  caseId?: string;
  method: BenchmarkSourceMethod;
  methodId: Exclude<EmpiricalMethodId, "benchmarks">;
  label: string;
  locator?: string;
  metric: string;
  expected: number | string | null;
  published?: number;
  actual: number | string | null | undefined;
  relErrorPct: number | null;
  passed: boolean;
  status: "PASS" | "FAIL" | "ERROR";
  errorMessage?: string;
}

export interface EmpiricalBenchmarkReport {
  ranAtIso: string;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  rows: EmpiricalBenchmarkRow[];
}

export type EmpiricalCoreMethodId = Exclude<EmpiricalMethodId, "benchmarks">;
export type EmpiricalWorkspaceTabId = EmpiricalMethodId | "mechanical" | "multiphase_slug";
export type EmpiricalEditorFamily = "route_branch" | "appendage_section" | "joint_detail";
export type EmpiricalFieldSource = "model" | "database" | "preset" | "override" | "user" | "missing";

export interface EmpiricalFieldProvenance {
  source: EmpiricalFieldSource;
  detail?: string;
  unit?: string;
  refId?: string;
}

export interface EmpiricalSignedSnapshot {
  revision: number;
  inputDigest: string;
  evaluatedAtIso: string;
  linkedModelId: string | null;
  linkedModelRevision: number | null;
  inputs?: EmpiricalFieldMap;
  segmentId?: string;
  stale?: boolean;
  result: EmpiricalResult;
}

export interface EmpiricalTemplateRecord {
  schemaVersion: "cfdei-template/1";
  id: string;
  name: string;
  immutable: boolean;
  blank?: boolean;
  family: EmpiricalEditorFamily;
  method: Exclude<EmpiricalWorkspaceTabId, "benchmarks">;
  source: string;
  edition?: string;
  notes?: string;
  createdIso: string;
  updatedIso: string;
  linkedToModel: boolean;
  linkedModelId?: string | null;
  linkedModelName?: string | null;
  linkedModelRevision?: number | null;
  nodeOrSegmentRef?: string | null;
  attachmentNodeRef?: string | null;
  parameters: EmpiricalFieldMap;
  parameterBounds?: Record<string, {min:number; max:number; step:number}>;
  parameterUnits?: Record<string, string>;
  provenance: Record<string, EmpiricalFieldProvenance>;
  overrides: Record<string, boolean>;
  sourceParameters?: EmpiricalFieldMap;
  physicalReference?: {
    modelId:string; revision:number; segmentId:string; start:string; end:string;
    ports:{id:string;name:string;positionM:number[];supports:unknown[]}[];
    attachmentNodeId?:string; axis:number[]; serviceInputs?:Record<string,string>;
  };
  geometrySeed?: Record<string, number | string | boolean>;
  calculationRevision: number;
  inputDigest: string;
  latestSnapshot?: EmpiricalSignedSnapshot | null;
  history?: EmpiricalSignedSnapshot[];
}

export interface PersistedEmpiricalState {
  version: 1;
  activeMethod: EmpiricalMethodId;
  activeWorkspaceTab?: EmpiricalWorkspaceTabId;
  inputsByMethod: Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalFieldMap>;
  mechanismInputs?: Partial<Record<"mechanical" | "multiphase_slug", EmpiricalFieldMap>>;
  resultsByMethod?: Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalResult>>;
  mechanismResults?: Partial<Record<"mechanical" | "multiphase_slug", EmpiricalResult>>;
  templates?: EmpiricalTemplateRecord[];
  activeTemplateByTab?: Partial<Record<Exclude<EmpiricalWorkspaceTabId, "benchmarks">, string>>;
  fieldSources?: Record<string,Record<string,EmpiricalFieldProvenance>>;
  fieldOverrides?: Record<string,Record<string,boolean>>;
  linkIds?: Record<string,string>;
  segmentIds?: Record<string,string>;
  attachmentIds?: Record<string,string>;
  receivedSeed?:number;
  linkModeByTab?: Partial<Record<Exclude<EmpiricalWorkspaceTabId, "benchmarks">, boolean>>;
  linkedModelRevisionByTab?: Partial<Record<Exclude<EmpiricalWorkspaceTabId, "benchmarks">, number | null>>;
  snapshotsByTab?: Partial<Record<Exclude<EmpiricalWorkspaceTabId, "benchmarks">, EmpiricalSignedSnapshot[]>>;
  lastBatchReport?: EmpiricalBenchmarkReport;
  updatedIso: string;
}

export interface EmpiricalCalculatorPort {
  evaluate(
    method: Exclude<EmpiricalMethodId, "benchmarks">,
    inputs: EmpiricalFieldMap
  ): EmpiricalResult;
  convertFitUnits(inputs: EmpiricalFieldMap, to: "SI" | "US"): EmpiricalFieldMap;
  listBenchmarks(): EmpiricalBenchmarkCase[];
  runReferenceBatch(): EmpiricalBenchmarkReport;
}
