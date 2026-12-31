import type {
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  EmpiricalMethodId,
  EmpiricalResult,
  EmpiricalTemplateRecord,
  PersistedEmpiricalState,
} from "@g3d/core-contracts";
import { EMPIRICAL_METHODS, INITIAL_EMPIRICAL_INPUTS } from "./empiricalFieldDefs";
import { INITIAL_MECHANISM_INPUTS } from "./empiricalWorkspaceCatalog";
import { createStarterTemplates } from "./empiricalTemplates";

const STORAGE_KEY = "cfdei.empirical.state.v2";

export function cloneInputsRecord(): Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalFieldMap> {
  const out = {} as Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalFieldMap>;
  for (const m of EMPIRICAL_METHODS) out[m.id] = { ...INITIAL_EMPIRICAL_INPUTS[m.id] };
  return out;
}

export function buildDefaultStandaloneEmpiricalState(): PersistedEmpiricalState {
  return {
    version: 1,
    activeMethod: "fit",
    activeWorkspaceTab: "fit",
    inputsByMethod: cloneInputsRecord(),
    mechanismInputs: {
      mechanical: { ...INITIAL_MECHANISM_INPUTS.mechanical },
      multiphase_slug: { ...INITIAL_MECHANISM_INPUTS.multiphase_slug },
    },
    updatedIso: new Date().toISOString(),
  };
}

export function evaluateAllEmpiricalMethods(
  engine: EmpiricalCalculatorPort,
  inputsByMethod: Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalFieldMap>
): Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalResult> {
  const out = {} as Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalResult>;
  for (const m of EMPIRICAL_METHODS) {
    out[m.id] = engine.evaluate(m.id, inputsByMethod[m.id] ?? INITIAL_EMPIRICAL_INPUTS[m.id]);
  }
  return out;
}

export function loadStandaloneEmpiricalState(): PersistedEmpiricalState {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedEmpiricalState;
        if (parsed && parsed.version === 1 && parsed.inputsByMethod) return parsed;
      }
    }
  } catch { /* fallback */ }
  return buildDefaultStandaloneEmpiricalState();
}

export function saveStandaloneEmpiricalState(state: PersistedEmpiricalState): boolean {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    }
  } catch { return false; }
  return false;
}

export function seedInitialTemplates(saved?: EmpiricalTemplateRecord[]): EmpiricalTemplateRecord[] {
  const starters = createStarterTemplates();
  if (!saved || saved.length === 0) return starters;
  return [...starters, ...saved.filter((t) => !t.immutable)];
}
