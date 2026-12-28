import type {
  EmpiricalBenchmarkCase,
  EmpiricalBenchmarkReport,
  EmpiricalBenchmarkRow,
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  EmpiricalMethodId,
  EmpiricalResult,
} from "@g3d/core-contracts";
import { evaluateAivAndT27, evaluateFipT26 } from "./aivFipEmpirical";
import { CFDEI_26_FIXTURES, EI_APPENDIX_D_CONTROLS } from "./benchmarkFixturesData";
import { evaluateCavitation, evaluateTransient } from "./cavTransientEmpirical";
import { convertFitUnitMap, evaluateFitEmpirical } from "./fitEmpirical";
import {
  evaluateB313ElbowEmpirical,
  evaluateBs7608Empirical,
  evaluateEiTwT4,
  evaluatePtc193TwEmpirical,
  evaluateSbcEmpirical,
} from "./sbcTwB313Empirical";

export function evaluateEmpiricalMethod(
  method: Exclude<EmpiricalMethodId, "benchmarks">,
  inputs: EmpiricalFieldMap
): EmpiricalResult {
  switch (method) {
    case "fit":
      return evaluateFitEmpirical(inputs);
    case "aiv_t27":
      return evaluateAivAndT27(inputs);
    case "fip_t26":
      return evaluateFipT26(inputs);
    case "cavitation":
      return evaluateCavitation(inputs);
    case "transient":
      return evaluateTransient(inputs);
    case "sbc":
      return evaluateSbcEmpirical(inputs);
    case "thermowell_ei_t4":
      return evaluateEiTwT4(inputs);
    case "thermowell_ptc193":
      return evaluatePtc193TwEmpirical(inputs);
    case "bs7608_fatigue":
      return evaluateBs7608Empirical(inputs);
    case "b313_elbow":
      return evaluateB313ElbowEmpirical(inputs);
  }
}

function compareMetric(
  expected: number | string | null,
  actual: number | string | null | undefined,
  tol?: { absolute?: number; relative?: number }
): { passed: boolean; relErrorPct: number | null } {
  if (expected === null || typeof expected === "string") {
    return { passed: actual === expected, relErrorPct: null };
  }
  if (typeof actual !== "number" || !Number.isFinite(actual)) {
    return { passed: false, relErrorPct: null };
  }
  const absTol = tol?.absolute ?? 1e-12;
  const relTol = tol?.relative ?? 1e-6;
  const delta = Math.abs(actual - expected);
  const limit = Math.max(absTol, relTol * Math.abs(expected));
  const relErrorPct = Math.abs(expected) > 1e-12 ? ((actual - expected) / Math.abs(expected)) * 100 : null;
  return { passed: delta <= limit, relErrorPct };
}

function pickPrimaryMetric(c: EmpiricalBenchmarkCase): string {
  const keys = Object.keys(c.expected);
  const preferred = [
    "standard_lof",
    "advanced_lof",
    "lof",
    "source_pwl_db",
    "joukowsky_dp_pa",
    "dp_valve_max_pa",
    "historical_candidate_lof",
    "state",
    "first_rayleigh_hz",
  ];
  return preferred.find((k) => k in c.expected) ?? keys[0] ?? "lof";
}

export function listAllEmpiricalBenchmarks(includeExtended = true): EmpiricalBenchmarkCase[] {
  return includeExtended ? [...CFDEI_26_FIXTURES, ...EI_APPENDIX_D_CONTROLS] : [...CFDEI_26_FIXTURES];
}

export function runEmpiricalReferenceSuite(includeExtended = true): EmpiricalBenchmarkReport {
  const cases = listAllEmpiricalBenchmarks(includeExtended);
  const rows: EmpiricalBenchmarkRow[] = [];
  let passedCases = 0;

  for (const c of cases) {
    const res = evaluateEmpiricalMethod(c.methodId, c.inputs);
    if (res.errorMessage && res.domainStatus === "input_error") {
      rows.push({
        id: c.id,
        caseId: c.originId,
        method: c.method,
        methodId: c.methodId,
        label: c.label,
        locator: c.locator,
        metric: pickPrimaryMetric(c),
        expected: c.expected[pickPrimaryMetric(c)] ?? null,
        actual: undefined,
        relErrorPct: null,
        passed: false,
        status: "ERROR",
        errorMessage: res.errorMessage,
      });
      continue;
    }

    let casePassed = true;
    const primaryMetric = pickPrimaryMetric(c);
    let primaryRelErr: number | null = null;

    for (const [key, expVal] of Object.entries(c.expected)) {
      const actVal = res.values[key];
      const cmp = compareMetric(expVal, actVal, c.tolerance);
      if (!cmp.passed) casePassed = false;
      if (key === primaryMetric) primaryRelErr = cmp.relErrorPct;
    }

    if (casePassed) passedCases += 1;
    rows.push({
      id: c.id,
      caseId: c.originId,
      method: c.method,
      methodId: c.methodId,
      label: c.label,
      locator: c.locator,
      metric: primaryMetric,
      expected: c.expected[primaryMetric] ?? null,
      published: c.published?.[primaryMetric],
      actual: res.values[primaryMetric],
      relErrorPct: primaryRelErr,
      passed: casePassed,
      status: casePassed ? "PASS" : "FAIL",
    });
  }

  return {
    ranAtIso: new Date().toISOString(),
    totalCases: cases.length,
    passedCases,
    failedCases: cases.length - passedCases,
    rows,
  };
}

export class EmpiricalEngine implements EmpiricalCalculatorPort {
  evaluate(
    method: Exclude<EmpiricalMethodId, "benchmarks">,
    inputs: EmpiricalFieldMap
  ): EmpiricalResult {
    return evaluateEmpiricalMethod(method, inputs);
  }

  convertFitUnits(inputs: EmpiricalFieldMap, to: "SI" | "US"): EmpiricalFieldMap {
    return convertFitUnitMap(inputs, to);
  }

  listBenchmarks(): EmpiricalBenchmarkCase[] {
    return listAllEmpiricalBenchmarks(true);
  }

  runReferenceBatch(): EmpiricalBenchmarkReport {
    return runEmpiricalReferenceSuite(true);
  }
}
