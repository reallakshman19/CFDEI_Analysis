import type {
  EmpiricalBenchmarkCase,
  EmpiricalBenchmarkReport,
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  EmpiricalFieldValue,
  EmpiricalMethodId,
  EmpiricalResult,
  PersistedEmpiricalState,
  PipingNetworkSpec,
} from "@g3d/core-contracts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EMPIRICAL_METHODS, INITIAL_EMPIRICAL_INPUTS } from "./empiricalFieldDefs";
import { exportEmpiricalHtmlFile, exportEmpiricalJsonFile } from "./empiricalReportExport";
import { buildEmpirical3dPreview } from "./empiricalToPipingPreview";

export function buildDefaultStandaloneEmpiricalState(): PersistedEmpiricalState {
  const inputsByMethod = {} as PersistedEmpiricalState["inputsByMethod"];
  for (const m of EMPIRICAL_METHODS) {
    inputsByMethod[m.id] = { ...INITIAL_EMPIRICAL_INPUTS[m.id] };
  }
  return {
    version: 1,
    activeMethod: "fit",
    inputsByMethod,
    updatedIso: new Date().toISOString(),
  };
}

export function evaluateAllEmpiricalMethods(
  engine: EmpiricalCalculatorPort | undefined,
  inputsByMethod: PersistedEmpiricalState["inputsByMethod"]
): Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalResult>> {
  if (!engine) return {};
  const out: Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalResult>> = {};
  for (const m of EMPIRICAL_METHODS) {
    out[m.id] = engine.evaluate(m.id, inputsByMethod[m.id] ?? {});
  }
  return out;
}

function hydrateEmpiricalState(saved?: PersistedEmpiricalState): PersistedEmpiricalState {
  const defaults = buildDefaultStandaloneEmpiricalState();
  if (!saved || saved.version !== 1 || !saved.inputsByMethod) return defaults;
  return {
    ...defaults,
    ...saved,
    inputsByMethod: { ...defaults.inputsByMethod, ...saved.inputsByMethod },
  };
}

export interface EmpiricalHandoffSeed {
  method: Exclude<EmpiricalMethodId, "benchmarks">;
  inputs: EmpiricalFieldMap;
  nonce: number;
}

export interface UseEmpiricalPersistenceHandle {
  state: PersistedEmpiricalState;
  resultsByMethod: Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalResult>>;
  batchReport: EmpiricalBenchmarkReport | null;
  benchmarks: EmpiricalBenchmarkCase[];
  setActiveMethod: (id: EmpiricalMethodId) => void;
  updateField: (method: Exclude<EmpiricalMethodId, "benchmarks">, key: string, value: EmpiricalFieldValue) => void;
  convertFitUnits: (to: "SI" | "US") => void;
  runBatch: () => void;
  loadBenchmarkCase: (benchmarkId: string) => void;
  loadExternalCase: (method: Exclude<EmpiricalMethodId, "benchmarks">, inputs: EmpiricalFieldMap) => void;
  resetAll: () => void;
  importJsonText: (jsonText: string) => void;
  exportHtmlReport: () => void;
  exportJsonReport: () => void;
  buildPipingNetworkForTransfer: () => PipingNetworkSpec;
}

export function useEmpiricalPersistence(
  engine?: EmpiricalCalculatorPort,
  savedDocState?: PersistedEmpiricalState,
  onPersistState?: (next: PersistedEmpiricalState) => void,
  handoffSeed?: EmpiricalHandoffSeed | null
): UseEmpiricalPersistenceHandle {
  const [state, setState] = useState<PersistedEmpiricalState>(() => hydrateEmpiricalState(savedDocState));

  useEffect(() => {
    if (savedDocState && savedDocState.version === 1 && savedDocState.updatedIso !== state.updatedIso) {
      setState(hydrateEmpiricalState(savedDocState));
    }
  }, [savedDocState]);

  const applyAndPersist = useCallback(
    (updater: (prev: PersistedEmpiricalState) => PersistedEmpiricalState) => {
      setState((prev) => {
        const next = updater(prev);
        onPersistState?.(next);
        return next;
      });
    },
    [onPersistState]
  );

  useEffect(() => {
    if (!handoffSeed) return;
    applyAndPersist((prev) => ({
      ...prev,
      activeMethod: handoffSeed.method,
      inputsByMethod: {
        ...prev.inputsByMethod,
        [handoffSeed.method]: { ...prev.inputsByMethod[handoffSeed.method], ...handoffSeed.inputs },
      },
      updatedIso: new Date().toISOString(),
    }));
  }, [handoffSeed?.nonce]);

  const resultsByMethod = useMemo(
    () => evaluateAllEmpiricalMethods(engine, state.inputsByMethod),
    [engine, state.inputsByMethod]
  );

  const benchmarks = useMemo(() => (engine ? engine.listBenchmarks() : []), [engine]);
  const [batchReport, setBatchReport] = useState<EmpiricalBenchmarkReport | null>(
    () => state.lastBatchReport ?? (engine ? engine.runReferenceBatch() : null)
  );

  const setActiveMethod = useCallback((id: EmpiricalMethodId) => {
    applyAndPersist((prev) => ({ ...prev, activeMethod: id, updatedIso: new Date().toISOString() }));
  }, [applyAndPersist]);

  const updateField = useCallback(
    (method: Exclude<EmpiricalMethodId, "benchmarks">, key: string, value: EmpiricalFieldValue) => {
      applyAndPersist((prev) => ({
        ...prev,
        inputsByMethod: {
          ...prev.inputsByMethod,
          [method]: { ...prev.inputsByMethod[method], [key]: value },
        },
        updatedIso: new Date().toISOString(),
      }));
    },
    [applyAndPersist]
  );

  const convertFitUnits = useCallback(
    (to: "SI" | "US") => {
      applyAndPersist((prev) => {
        const cur = prev.inputsByMethod.fit;
        const converted = engine ? engine.convertFitUnits(cur, to) : { ...cur, units: to };
        return {
          ...prev,
          inputsByMethod: { ...prev.inputsByMethod, fit: converted },
          updatedIso: new Date().toISOString(),
        };
      });
    },
    [applyAndPersist, engine]
  );

  const runBatch = useCallback(() => {
    if (!engine) return;
    const report = engine.runReferenceBatch();
    setBatchReport(report);
    applyAndPersist((prev) => ({
      ...prev,
      activeMethod: "benchmarks",
      lastBatchReport: report,
      updatedIso: new Date().toISOString(),
    }));
  }, [applyAndPersist, engine]);

  const loadExternalCase = useCallback((method: Exclude<EmpiricalMethodId, "benchmarks">, inputs: EmpiricalFieldMap) => {
    applyAndPersist(prev => ({...prev, activeMethod:method, inputsByMethod:{...prev.inputsByMethod,[method]:{...inputs}},updatedIso:new Date().toISOString()}));
  }, [applyAndPersist]);
  const loadBenchmarkCase = useCallback(
    (benchmarkId: string) => {
      const match = benchmarks.find((b) => b.id === benchmarkId);
      if (!match) return;
      applyAndPersist((prev) => ({
        ...prev,
        activeMethod: match.methodId,
        inputsByMethod: { ...prev.inputsByMethod, [match.methodId]: { ...match.inputs } },
        updatedIso: new Date().toISOString(),
      }));
    },
    [applyAndPersist, benchmarks]
  );

  const resetAll = useCallback(() => {
    const fresh = buildDefaultStandaloneEmpiricalState();
    setState(fresh);
    onPersistState?.(fresh);
    if (engine) setBatchReport(engine.runReferenceBatch());
  }, [engine, onPersistState]);

  const importJsonText = useCallback((jsonText: string) => {
    const parsed = JSON.parse(jsonText) as PersistedEmpiricalState;
    if (parsed?.version !== 1 || !parsed.inputsByMethod) throw new Error("Invalid Empirical JSON state");
    const next = hydrateEmpiricalState(parsed);
    setState(next);
    onPersistState?.(next);
    if (parsed.lastBatchReport) setBatchReport(parsed.lastBatchReport);
  }, [onPersistState]);

  const exportHtmlReport = useCallback(() => {
    exportEmpiricalHtmlFile({ ...state, resultsByMethod, lastBatchReport: batchReport ?? undefined }, batchReport);
  }, [batchReport, resultsByMethod, state]);

  const exportJsonReport = useCallback(() => {
    exportEmpiricalJsonFile({ ...state, resultsByMethod, lastBatchReport: batchReport ?? undefined });
  }, [batchReport, resultsByMethod, state]);

  const buildPipingNetworkForTransfer = useCallback((): PipingNetworkSpec => {
    const cur = state.activeMethod;
    const mInputs = cur === "benchmarks" ? {} : state.inputsByMethod[cur];
    const mRes = cur === "benchmarks" ? undefined : resultsByMethod[cur];
    return buildEmpirical3dPreview(cur, mInputs, mRes).network;
  }, [resultsByMethod, state.activeMethod, state.inputsByMethod]);

  return {
    state,
    resultsByMethod,
    batchReport,
    benchmarks,
    setActiveMethod,
    updateField,
    convertFitUnits,
    runBatch,
    loadBenchmarkCase,
    loadExternalCase,
    resetAll,
    importJsonText,
    exportHtmlReport,
    exportJsonReport,
    buildPipingNetworkForTransfer,
  };
}
