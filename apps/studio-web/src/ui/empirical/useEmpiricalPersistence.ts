import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  EmpiricalBenchmarkReport,
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  EmpiricalFieldProvenance,
  EmpiricalMethodId,
  EmpiricalResult,
  EmpiricalSignedSnapshot,
  EmpiricalTemplateRecord,
  EmpiricalWorkspaceTabId,
  EngineeringUnitSystem,
  PersistedEmpiricalState,
  PipingNetworkSpec,
} from "@g3d/core-contracts";
import { EMPIRICAL_METHODS, INITIAL_EMPIRICAL_INPUTS } from "./empiricalFieldDefs";
import {
  INITIAL_MECHANISM_INPUTS,
  WORKSPACE_CATALOG,
  applyLinkedModelToMethod,
  buildBlankInputsForMethod,
  buildProvenanceMap,
  computeInputDigest,
  evaluateWorkspaceMethod,
} from "./empiricalModelBridge";
import {
  buildDefaultStandaloneEmpiricalState,
  cloneInputsRecord,
  evaluateAllEmpiricalMethods,
  loadStandaloneEmpiricalState,
  saveStandaloneEmpiricalState,
  seedInitialTemplates,
} from "./empiricalStateStorage";
import {
  cloneTemplateForEdit,
  createBlankTemplate,
  deleteTemplateRecord,
  parseImportedEmpiricalPayload,
  renameTemplateRecord,
  saveSnapshotToTemplate,
  serializeTemplateLibrary,
} from "./empiricalTemplates";
import { type HistoryStack, normalizeCoupledGeometry, pushHistory, stepRedo, stepUndo } from "./parametric2dCore";

export { buildDefaultStandaloneEmpiricalState, evaluateAllEmpiricalMethods, loadStandaloneEmpiricalState, saveStandaloneEmpiricalState };

export type ActiveWorkspaceTab = EmpiricalWorkspaceTabId;
export interface EmpiricalHandoffSeed {
  method?: EmpiricalMethodId;
  inputs?: Partial<EmpiricalFieldMap>;
  nonce: number;
}
type MethodKey = Exclude<EmpiricalWorkspaceTabId, "benchmarks">;

export interface LinkedPipingContext {
  network?: PipingNetworkSpec | null;
  revision?: number;
  asmeMaterialId?: string;
  designTempC?: number;
  unitSystem?: EngineeringUnitSystem;
}

export function useEmpiricalPersistence(
  engine: EmpiricalCalculatorPort | undefined,
  savedState: PersistedEmpiricalState | undefined,
  handoffSeed: EmpiricalHandoffSeed | null | undefined,
  onPersistState: ((state: PersistedEmpiricalState) => void) | undefined,
  linkedCtx?: LinkedPipingContext
) {
  const initial = useMemo(() => savedState ?? loadStandaloneEmpiricalState(), [savedState]);
  const [activeTab, setActiveTab] = useState<ActiveWorkspaceTab>(initial.activeWorkspaceTab ?? initial.activeMethod ?? "fit");
  const [inputsByTab, setInputsByTab] = useState<Record<MethodKey, EmpiricalFieldMap>>(() => ({
    ...cloneInputsRecord(),
    ...(initial.inputsByMethod ?? {}),
    mechanical: { ...INITIAL_MECHANISM_INPUTS.mechanical, ...(initial.mechanismInputs?.mechanical ?? {}) },
    multiphase_slug: { ...INITIAL_MECHANISM_INPUTS.multiphase_slug, ...(initial.mechanismInputs?.multiphase_slug ?? {}) },
  }));
  const [templates, setTemplates] = useState<EmpiricalTemplateRecord[]>(() => seedInitialTemplates(initial.templates));
  const [activeTemplateByTab, setActiveTemplateByTab] = useState<Partial<Record<MethodKey, string>>>(() => {
    const map: Partial<Record<MethodKey, string>> = { ...(initial.activeTemplateByTab ?? {}) };
    for (const k of Object.keys(WORKSPACE_CATALOG) as MethodKey[]) if (!map[k]) map[k] = `starter_${k}`;
    return map;
  });
  const [provenanceByTab, setProvenanceByTab] = useState<Record<MethodKey, Record<string, EmpiricalFieldProvenance>>>(() => {
    const out = {} as Record<MethodKey, Record<string, EmpiricalFieldProvenance>>;
    for (const k of Object.keys(WORKSPACE_CATALOG) as MethodKey[]) {
      const valMap = k === "mechanical" || k === "multiphase_slug"
        ? (initial.mechanismInputs?.[k] ?? INITIAL_MECHANISM_INPUTS[k])
        : (initial.inputsByMethod?.[k as Exclude<EmpiricalMethodId, "benchmarks">] ?? INITIAL_EMPIRICAL_INPUTS[k as Exclude<EmpiricalMethodId, "benchmarks">]);
      out[k] = buildProvenanceMap(valMap, "preset", "Starter");
    }
    return out;
  });
  const [overridesByTab, setOverridesByTab] = useState<Partial<Record<MethodKey, Record<string, boolean>>>>({});
  const [linkedByTab, setLinkedByTab] = useState<Partial<Record<MethodKey, boolean>>>(() => initial.linkModeByTab ?? {});
  const [linkedRevByTab, setLinkedRevByTab] = useState<Partial<Record<MethodKey, number | null>>>(() => initial.linkedModelRevisionByTab ?? {});
  const [snapshotsByTab, setSnapshotsByTab] = useState<Partial<Record<MethodKey, EmpiricalSignedSnapshot[]>>>(() => initial.snapshotsByTab ?? {});
  const [historyByTab, setHistoryByTab] = useState<Partial<Record<MethodKey, HistoryStack<EmpiricalFieldMap>>>>({});
  const [undoOpenByTab, setUndoOpenByTab] = useState<Partial<Record<MethodKey, { templateId: string; inputs: EmpiricalFieldMap }>>>({});
  const [batchReport, setBatchReport] = useState<EmpiricalBenchmarkReport | undefined>(initial.lastBatchReport);

  useEffect(() => {
    if (!handoffSeed || !handoffSeed.method) return;
    setActiveTab(handoffSeed.method);
    if (handoffSeed.inputs && handoffSeed.method !== "benchmarks") {
      const m = handoffSeed.method;
      setInputsByTab((p) => ({ ...p, [m]: { ...p[m], ...handoffSeed.inputs } }));
    }
  }, [handoffSeed?.nonce]);

  const persistSnapshot = useCallback((
    nextTab: ActiveWorkspaceTab,
    nextInputs: Record<MethodKey, EmpiricalFieldMap>,
    nextTpls: EmpiricalTemplateRecord[],
    nextActiveTpl: Partial<Record<MethodKey, string>>,
    nextLinked: Partial<Record<MethodKey, boolean>>,
    nextLinkedRev: Partial<Record<MethodKey, number | null>>,
    nextSnaps: Partial<Record<MethodKey, EmpiricalSignedSnapshot[]>>,
    nextBatch?: EmpiricalBenchmarkReport
  ) => {
    const coreInputs = {} as Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalFieldMap>;
    const coreResults: Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalResult>> = {};
    for (const m of EMPIRICAL_METHODS) {
      coreInputs[m.id] = nextInputs[m.id];
      const latest = nextSnaps[m.id]?.[0]?.result;
      if (latest) coreResults[m.id] = latest;
    }
    const persisted: PersistedEmpiricalState = {
      version: 1,
      activeMethod: nextTab === "mechanical" || nextTab === "multiphase_slug" ? "fit" : nextTab,
      activeWorkspaceTab: nextTab,
      inputsByMethod: coreInputs,
      mechanismInputs: { mechanical: nextInputs.mechanical, multiphase_slug: nextInputs.multiphase_slug },
      resultsByMethod: coreResults,
      mechanismResults: { mechanical: nextSnaps.mechanical?.[0]?.result, multiphase_slug: nextSnaps.multiphase_slug?.[0]?.result },
      templates: nextTpls.filter((t) => !t.immutable),
      activeTemplateByTab: nextActiveTpl,
      linkModeByTab: nextLinked,
      linkedModelRevisionByTab: nextLinkedRev,
      snapshotsByTab: nextSnaps,
      lastBatchReport: nextBatch ?? batchReport,
      updatedIso: new Date().toISOString(),
    };
    saveStandaloneEmpiricalState(persisted);
    onPersistState?.(persisted);
  }, [batchReport, onPersistState]);

  const updateField = useCallback((tab: MethodKey, key: string, value: number | string | boolean, recordUndo = true) => {
    setInputsByTab((prevAll) => {
      const prev = prevAll[tab];
      const normalized = normalizeCoupledGeometry(tab, prev, key, value);
      if (recordUndo) setHistoryByTab((h) => ({ ...h, [tab]: pushHistory(h[tab] ?? { past: [], future: [] }, prev) }));
      const nextAll = { ...prevAll, [tab]: normalized };
      const isLinked = Boolean(linkedByTab[tab]);
      setOverridesByTab((o) => (isLinked ? { ...o, [tab]: { ...(o[tab] ?? {}), [key]: true } } : o));
      setProvenanceByTab((p) => ({
        ...p,
        [tab]: { ...p[tab], [key]: { source: isLinked ? "override" : "user", detail: isLinked ? "User override" : "Direct input" } },
      }));
      persistSnapshot(activeTab, nextAll, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab);
      return nextAll;
    });
  }, [activeTab, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const applyDragPatch = useCallback((tab: MethodKey, patch: EmpiricalFieldMap) => {
    setInputsByTab((prevAll) => {
      let cur = prevAll[tab];
      for (const [k, v] of Object.entries(patch)) {
        if (v !== undefined) cur = normalizeCoupledGeometry(tab, cur, k, v);
      }
      const isLinked = Boolean(linkedByTab[tab]);
      setProvenanceByTab((p) => {
        const tp = { ...p[tab] };
        for (const k of Object.keys(patch)) tp[k] = { source: isLinked ? "override" : "user", detail: "2D drag" };
        return { ...p, [tab]: tp };
      });
      if (isLinked) {
        setOverridesByTab((o) => {
          const to = { ...(o[tab] ?? {}) };
          for (const k of Object.keys(patch)) to[k] = true;
          return { ...o, [tab]: to };
        });
      }
      return { ...prevAll, [tab]: cur };
    });
  }, [linkedByTab]);

  const commitDragGesture = useCallback((tab: MethodKey, before: EmpiricalFieldMap, after: EmpiricalFieldMap) => {
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      setHistoryByTab((h) => ({ ...h, [tab]: pushHistory(h[tab] ?? { past: [], future: [] }, before) }));
    }
    persistSnapshot(activeTab, inputsByTab, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab);
  }, [activeTab, inputsByTab, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const undoTab = useCallback((tab: MethodKey) => {
    const res = stepUndo(historyByTab[tab] ?? { past: [], future: [] }, inputsByTab[tab]);
    if (!res) return;
    setHistoryByTab((h) => ({ ...h, [tab]: res.stack }));
    const nextAll = { ...inputsByTab, [tab]: res.value };
    setInputsByTab(nextAll);
    persistSnapshot(activeTab, nextAll, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab);
  }, [historyByTab, inputsByTab, activeTab, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const redoTab = useCallback((tab: MethodKey) => {
    const res = stepRedo(historyByTab[tab] ?? { past: [], future: [] }, inputsByTab[tab]);
    if (!res) return;
    setHistoryByTab((h) => ({ ...h, [tab]: res.stack }));
    const nextAll = { ...inputsByTab, [tab]: res.value };
    setInputsByTab(nextAll);
    persistSnapshot(activeTab, nextAll, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab);
  }, [historyByTab, inputsByTab, activeTab, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const runTabCalculation = useCallback((tab: MethodKey) => {
    const inp = inputsByTab[tab];
    const result = evaluateWorkspaceMethod(tab, inp, engine);
    const linked = Boolean(linkedByTab[tab]);
    const rev = linked ? (linkedCtx?.revision ?? null) : null;
    const modId = linked ? (linkedCtx?.network?.id ?? null) : null;
    const prevList = snapshotsByTab[tab] ?? [];
    const snap: EmpiricalSignedSnapshot = {
      revision: (prevList[0]?.revision ?? 0) + 1,
      inputDigest: computeInputDigest(tab, inp, modId, rev),
      evaluatedAtIso: new Date().toISOString(),
      linkedModelId: modId,
      linkedModelRevision: rev,
      stale: false,
      result,
    };
    const nextSnaps = { ...snapshotsByTab, [tab]: [snap, ...prevList].slice(0, 20) };
    setSnapshotsByTab(nextSnaps);
    const tplId = activeTemplateByTab[tab];
    const nextTpls = templates.map((t) => (t.id === tplId && !t.immutable ? saveSnapshotToTemplate({ ...t, parameters: { ...inp } }, snap) : t));
    setTemplates(nextTpls);
    persistSnapshot(activeTab, inputsByTab, nextTpls, activeTemplateByTab, linkedByTab, linkedRevByTab, nextSnaps);
    return snap;
  }, [inputsByTab, engine, linkedByTab, linkedCtx, snapshotsByTab, activeTemplateByTab, templates, activeTab, linkedRevByTab, persistSnapshot]);

  const syncTabFromModel = useCallback((tab: MethodKey, keepOverrides = true) => {
    const ov = keepOverrides ? (overridesByTab[tab] ?? {}) : {};
    if (!keepOverrides) setOverridesByTab((p) => ({ ...p, [tab]: {} }));
    const applied = applyLinkedModelToMethod(
      tab, inputsByTab[tab], ov, linkedCtx?.network,
      linkedCtx?.asmeMaterialId ?? "SA_106_B", linkedCtx?.designTempC ?? 20, linkedCtx?.unitSystem ?? "METRIC_BAR"
    );
    const nextAll = { ...inputsByTab, [tab]: applied.inputs };
    const nextLinked = { ...linkedByTab, [tab]: true };
    const nextRev = { ...linkedRevByTab, [tab]: linkedCtx?.revision ?? null };
    setInputsByTab(nextAll);
    setLinkedByTab(nextLinked);
    setLinkedRevByTab(nextRev);
    setProvenanceByTab((p) => ({ ...p, [tab]: applied.provenance }));
    persistSnapshot(activeTab, nextAll, templates, activeTemplateByTab, nextLinked, nextRev, snapshotsByTab);
    return applied.summary;
  }, [linkedCtx, overridesByTab, inputsByTab, linkedByTab, linkedRevByTab, activeTab, templates, activeTemplateByTab, snapshotsByTab, persistSnapshot]);

  const detachTabFromModel = useCallback((tab: MethodKey) => {
    const nextLinked = { ...linkedByTab, [tab]: false };
    const nextRev = { ...linkedRevByTab, [tab]: null };
    setLinkedByTab(nextLinked);
    setLinkedRevByTab(nextRev);
    setOverridesByTab((p) => ({ ...p, [tab]: {} }));
    persistSnapshot(activeTab, inputsByTab, templates, activeTemplateByTab, nextLinked, nextRev, snapshotsByTab);
  }, [linkedByTab, activeTab, inputsByTab, templates, activeTemplateByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const openTemplate = useCallback((tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    const tab = tpl.method;
    setUndoOpenByTab((u) => ({ ...u, [tab]: { templateId: activeTemplateByTab[tab] ?? "", inputs: inputsByTab[tab] } }));
    const nextAll = { ...inputsByTab, [tab]: { ...tpl.parameters } };
    const nextActive = { ...activeTemplateByTab, [tab]: tpl.id };
    const nextLinked = { ...linkedByTab, [tab]: tpl.linkedToModel };
    setInputsByTab(nextAll);
    setActiveTemplateByTab(nextActive);
    setLinkedByTab(nextLinked);
    setProvenanceByTab((p) => ({
      ...p,
      [tab]: Object.keys(tpl.provenance).length ? tpl.provenance : buildProvenanceMap(tpl.parameters, tpl.immutable ? "preset" : "user"),
    }));
    setOverridesByTab((o) => ({ ...o, [tab]: { ...tpl.overrides } }));
    if (tpl.latestSnapshot) setSnapshotsByTab((s) => ({ ...s, [tab]: tpl.history?.length ? tpl.history : [tpl.latestSnapshot!] }));
    setActiveTab(tab);
    persistSnapshot(tab, nextAll, templates, nextActive, nextLinked, linkedRevByTab, snapshotsByTab);
  }, [templates, activeTemplateByTab, inputsByTab, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const startBlank = useCallback((tab: MethodKey) => {
    const tpl = createBlankTemplate(tab);
    const { inputs, provenance } = buildBlankInputsForMethod(tab);
    tpl.parameters = inputs;
    tpl.provenance = provenance;
    const nextTpls = [...templates, tpl];
    const nextAll = { ...inputsByTab, [tab]: inputs };
    const nextActive = { ...activeTemplateByTab, [tab]: tpl.id };
    const nextLinked = { ...linkedByTab, [tab]: false };
    setTemplates(nextTpls);
    setInputsByTab(nextAll);
    setActiveTemplateByTab(nextActive);
    setLinkedByTab(nextLinked);
    setProvenanceByTab((p) => ({ ...p, [tab]: provenance }));
    setOverridesByTab((o) => ({ ...o, [tab]: {} }));
    persistSnapshot(activeTab, nextAll, nextTpls, nextActive, nextLinked, linkedRevByTab, snapshotsByTab);
  }, [templates, inputsByTab, activeTemplateByTab, linkedByTab, activeTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const saveTemplate = useCallback((tab: MethodKey, asNewName?: string) => {
    const curId = activeTemplateByTab[tab];
    const cur = templates.find((t) => t.id === curId);
    const inp = inputsByTab[tab];
    const prov = provenanceByTab[tab] ?? buildProvenanceMap(inp, "user");
    const ov = overridesByTab[tab] ?? {};
    const linked = Boolean(linkedByTab[tab]);
    const digest = computeInputDigest(tab, inp, linked ? linkedCtx?.network?.id : null, linked ? linkedRevByTab[tab] : null);
    let nextTpls: EmpiricalTemplateRecord[];
    let nextId = curId;
    if (!cur || cur.immutable || asNewName) {
      const base = cur ?? createBlankTemplate(tab);
      const created = cloneTemplateForEdit(
        { ...base, parameters: { ...inp }, provenance: { ...prov }, overrides: { ...ov }, linkedToModel: linked, inputDigest: digest },
        asNewName?.trim() || `${WORKSPACE_CATALOG[tab].shortLabel} Custom ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
      );
      nextTpls = [...templates, created];
      nextId = created.id;
    } else {
      nextTpls = templates.map((t) => (t.id === cur.id ? { ...t, parameters: { ...inp }, provenance: { ...prov }, overrides: { ...ov }, linkedToModel: linked, inputDigest: digest, updatedIso: new Date().toISOString() } : t));
    }
    const nextActive = { ...activeTemplateByTab, [tab]: nextId };
    setTemplates(nextTpls);
    setActiveTemplateByTab(nextActive);
    persistSnapshot(activeTab, inputsByTab, nextTpls, nextActive, linkedByTab, linkedRevByTab, snapshotsByTab);
  }, [activeTemplateByTab, templates, inputsByTab, provenanceByTab, overridesByTab, linkedByTab, linkedRevByTab, linkedCtx, activeTab, snapshotsByTab, persistSnapshot]);

  const makeMyOwn = useCallback((tab: MethodKey) => saveTemplate(tab, `${WORKSPACE_CATALOG[tab].shortLabel} My Custom`), [saveTemplate]);

  const renameTemplate = useCallback((id: string, name: string) => {
    const next = renameTemplateRecord(templates, id, name);
    setTemplates(next);
    persistSnapshot(activeTab, inputsByTab, next, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab);
  }, [templates, activeTab, inputsByTab, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const duplicateTemplate = useCallback((id: string) => {
    const src = templates.find((t) => t.id === id);
    if (!src) return;
    const copy = cloneTemplateForEdit(src);
    const nextTpls = [...templates, copy];
    const nextActive = { ...activeTemplateByTab, [src.method]: copy.id };
    setTemplates(nextTpls);
    setActiveTemplateByTab(nextActive);
    persistSnapshot(activeTab, inputsByTab, nextTpls, nextActive, linkedByTab, linkedRevByTab, snapshotsByTab);
  }, [templates, activeTemplateByTab, activeTab, inputsByTab, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const deleteTemplate = useCallback((id: string) => {
    const victim = templates.find((t) => t.id === id);
    if (!victim || victim.immutable) return;
    const nextTpls = deleteTemplateRecord(templates, id);
    const nextActive = activeTemplateByTab[victim.method] === id ? { ...activeTemplateByTab, [victim.method]: `starter_${victim.method}` } : activeTemplateByTab;
    setTemplates(nextTpls);
    setActiveTemplateByTab(nextActive);
    persistSnapshot(activeTab, inputsByTab, nextTpls, nextActive, linkedByTab, linkedRevByTab, snapshotsByTab);
  }, [templates, activeTemplateByTab, activeTab, inputsByTab, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const undoOpen = useCallback((tab: MethodKey) => {
    const u = undoOpenByTab[tab];
    if (!u) return;
    const nextAll = { ...inputsByTab, [tab]: u.inputs };
    const nextActive = u.templateId ? { ...activeTemplateByTab, [tab]: u.templateId } : activeTemplateByTab;
    setInputsByTab(nextAll);
    setActiveTemplateByTab(nextActive);
    setUndoOpenByTab((p) => { const c = { ...p }; delete c[tab]; return c; });
    persistSnapshot(activeTab, nextAll, templates, nextActive, linkedByTab, linkedRevByTab, snapshotsByTab);
  }, [undoOpenByTab, inputsByTab, activeTemplateByTab, activeTab, templates, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const importJsonPayload = useCallback((rawText: string, fileName?: string) => {
    const imported = parseImportedEmpiricalPayload(rawText, fileName?.replace(/\.json$/i, "") || "Imported");
    const nextTpls = [...templates, ...imported.templates];
    const targetTab = (imported.activeMethod && imported.activeMethod !== "benchmarks" ? imported.activeMethod : activeTab === "benchmarks" ? "fit" : activeTab) as MethodKey;
    const matching = imported.templates.find((t) => t.method === targetTab) ?? imported.templates[0];
    const nextAll = { ...inputsByTab };
    const nextActive = { ...activeTemplateByTab };
    const nextSnaps = { ...snapshotsByTab };
    if (imported.inputsByMethod) {
      for (const [m, inp] of Object.entries(imported.inputsByMethod)) if (inp && m in WORKSPACE_CATALOG) nextAll[m as MethodKey] = { ...inp };
    }
    if (matching) {
      nextAll[matching.method] = { ...matching.parameters };
      nextActive[matching.method] = matching.id;
      if (matching.latestSnapshot) nextSnaps[matching.method] = [matching.latestSnapshot];
      setActiveTab(matching.method);
    }
    setTemplates(nextTpls);
    setInputsByTab(nextAll);
    setActiveTemplateByTab(nextActive);
    setSnapshotsByTab(nextSnaps);
    persistSnapshot(matching?.method ?? activeTab, nextAll, nextTpls, nextActive, linkedByTab, linkedRevByTab, nextSnaps);
    return imported;
  }, [templates, activeTab, inputsByTab, activeTemplateByTab, snapshotsByTab, linkedByTab, linkedRevByTab, persistSnapshot]);

  const runBatch = useCallback(() => {
    if (!engine) return undefined;
    const rep = engine.runReferenceBatch();
    setBatchReport(rep);
    persistSnapshot(activeTab, inputsByTab, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab, rep);
    return rep;
  }, [engine, activeTab, inputsByTab, templates, activeTemplateByTab, linkedByTab, linkedRevByTab, snapshotsByTab, persistSnapshot]);

  const getTabStaleState = useCallback((tab: MethodKey) => {
    const latest = (snapshotsByTab[tab] ?? [])[0] ?? null;
    if (!latest) return { stale: true, reason: "Not run yet" };
    const isLinked = Boolean(linkedByTab[tab]);
    const digestNow = computeInputDigest(tab, inputsByTab[tab], isLinked ? linkedCtx?.network?.id : null, isLinked ? linkedRevByTab[tab] : null);
    if (latest.inputDigest !== digestNow) return { stale: true, reason: "Inputs modified since signed run" };
    if (isLinked && linkedCtx?.revision !== undefined && linkedRevByTab[tab] !== linkedCtx.revision) {
      return { stale: true, reason: `3D Model updated to Rev ${linkedCtx.revision} (template at Rev ${linkedRevByTab[tab] ?? "—"})` };
    }
    return { stale: false, reason: `Signed Rev ${latest.revision}` };
  }, [snapshotsByTab, linkedByTab, inputsByTab, linkedCtx, linkedRevByTab]);

  return {
    activeTab, setActiveTab, inputsByTab, provenanceByTab, overridesByTab, linkedByTab, linkedRevByTab,
    snapshotsByTab, historyByTab, undoOpenByTab, templates, activeTemplateByTab, batchReport,
    updateField, applyDragPatch, commitDragGesture, undoTab, redoTab, runTabCalculation,
    syncTabFromModel, detachTabFromModel, openTemplate, startBlank, saveTemplate, makeMyOwn,
    renameTemplate, duplicateTemplate, deleteTemplate, undoOpen, importJsonPayload,
    exportLibraryJson: () => serializeTemplateLibrary(templates), runBatch, getTabStaleState,
  };
}
