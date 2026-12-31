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
  methodId: EmpiricalMethodId;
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

export interface PersistedEmpiricalState {
  version: 1;
  activeMethod: EmpiricalMethodId;
  inputsByMethod: Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalFieldMap>;
  resultsByMethod?: Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalResult>>;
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
