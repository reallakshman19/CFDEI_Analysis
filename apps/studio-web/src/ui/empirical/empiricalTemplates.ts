import type {
  EmpiricalEditorFamily,
  EmpiricalFieldMap,
  EmpiricalMethodId,
  EmpiricalSignedSnapshot,
  EmpiricalTemplateRecord,
  EmpiricalWorkspaceTabId,
  PersistedEmpiricalState,
} from "@g3d/core-contracts";
import { INITIAL_EMPIRICAL_INPUTS } from "./empiricalFieldDefs";
import {
  INITIAL_MECHANISM_INPUTS,
  WORKSPACE_CATALOG,
  buildBlankInputsForMethod,
  buildProvenanceMap,
  computeInputDigest,
} from "./empiricalModelBridge";

const TEMPLATE_SCHEMA = "cfdei-template/1" as const;

function sanitizeSlug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "custom";
}

function nextId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createStarterTemplates(): EmpiricalTemplateRecord[] {
  const now = "2026-12-31T00:00:00.000Z";
  const allTabs = Object.keys(WORKSPACE_CATALOG) as Array<Exclude<EmpiricalWorkspaceTabId, "benchmarks">>;
  return allTabs.map((method) => {
    const meta = WORKSPACE_CATALOG[method];
    const params: EmpiricalFieldMap = meta.isCoreEmpirical
      ? { ...(INITIAL_EMPIRICAL_INPUTS[method as Exclude<EmpiricalMethodId, "benchmarks">] ?? {}) }
      : { ...(INITIAL_MECHANISM_INPUTS[method as "mechanical" | "multiphase_slug"] ?? {}) };
    return {
      schemaVersion: TEMPLATE_SCHEMA,
      id: `starter_${method}`,
      name: `${meta.shortLabel} Standard Starter`,
      immutable: true,
      blank: false,
      family: meta.family,
      method,
      source: meta.standardRef,
      edition: meta.edition,
      notes: `Immutable baseline preset for ${meta.label}`,
      createdIso: now,
      updatedIso: now,
      linkedToModel: false,
      linkedModelId: null,
      linkedModelName: null,
      linkedModelRevision: null,
      nodeOrSegmentRef: null,
      parameters: params,
      provenance: buildProvenanceMap(params, "preset", `${meta.shortLabel} starter`),
      overrides: {},
      calculationRevision: 1,
      inputDigest: computeInputDigest(method, params, null, null),
      latestSnapshot: null,
      history: [],
    };
  });
}

export function createBlankTemplate(
  method: Exclude<EmpiricalWorkspaceTabId, "benchmarks">,
  name?: string,
  linkedToModel = false
): EmpiricalTemplateRecord {
  const meta = WORKSPACE_CATALOG[method];
  const { inputs, provenance } = buildBlankInputsForMethod(method);
  const now = new Date().toISOString();
  return {
    schemaVersion: TEMPLATE_SCHEMA,
    id: nextId(`blank_${method}`),
    name: name?.trim() || `${meta.shortLabel} Blank Custom`,
    immutable: false,
    blank: true,
    family: meta.family,
    method,
    source: meta.standardRef,
    edition: meta.edition,
    notes: "Blank editable custom template",
    createdIso: now,
    updatedIso: now,
    linkedToModel,
    linkedModelId: null,
    linkedModelName: null,
    linkedModelRevision: null,
    nodeOrSegmentRef: null,
    parameters: inputs,
    provenance,
    overrides: {},
    calculationRevision: 1,
    inputDigest: computeInputDigest(method, inputs, null, null),
    latestSnapshot: null,
    history: [],
  };
}

export function cloneTemplateForEdit(
  src: EmpiricalTemplateRecord,
  newName?: string,
  overridesMeta?: Partial<Pick<EmpiricalTemplateRecord, "linkedToModel" | "notes">>
): EmpiricalTemplateRecord {
  const now = new Date().toISOString();
  const clonedParams = { ...src.parameters };
  return {
    ...src,
    schemaVersion: TEMPLATE_SCHEMA,
    id: nextId(`tpl_${sanitizeSlug(newName ?? src.name)}`),
    name: (newName ?? `${src.name} (Copy)`).trim(),
    immutable: false,
    blank: false,
    createdIso: now,
    updatedIso: now,
    parameters: clonedParams,
    provenance: { ...src.provenance },
    overrides: { ...src.overrides },
    history: src.history ? [...src.history] : [],
    latestSnapshot: src.latestSnapshot ? { ...src.latestSnapshot, stale: true } : null,
    calculationRevision: src.calculationRevision,
    inputDigest: computeInputDigest(src.method, clonedParams, src.linkedModelId, src.linkedModelRevision),
    ...overridesMeta,
  };
}

export function renameTemplateRecord(
  list: EmpiricalTemplateRecord[],
  id: string,
  nextName: string
): EmpiricalTemplateRecord[] {
  const clean = nextName.trim();
  if (!clean) return list;
  const now = new Date().toISOString();
  return list.map((t) => (t.id === id && !t.immutable ? { ...t, name: clean, updatedIso: now } : t));
}

export function deleteTemplateRecord(list: EmpiricalTemplateRecord[], id: string): EmpiricalTemplateRecord[] {
  return list.filter((t) => !(t.id === id && !t.immutable));
}

export function saveSnapshotToTemplate(
  tpl: EmpiricalTemplateRecord,
  snap: EmpiricalSignedSnapshot
): EmpiricalTemplateRecord {
  const existing = tpl.history ?? [];
  return {
    ...tpl,
    updatedIso: snap.evaluatedAtIso,
    calculationRevision: snap.revision,
    latestSnapshot: { ...snap, stale: false },
    history: [snap, ...existing].slice(0, 20),
  };
}

export function serializeTemplateLibrary(templates: EmpiricalTemplateRecord[]): string {
  return JSON.stringify({ schemaVersion: "cfdei-template-library/1", exportedIso: new Date().toISOString(), templates }, null, 2);
}

export interface ImportedEmpiricalBundle {
  kind: "templates" | "benchmark_pack" | "persisted_v1";
  templates: EmpiricalTemplateRecord[];
  activeMethod?: EmpiricalWorkspaceTabId;
  inputsByMethod?: Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalFieldMap>>;
  rawPackCases?: Array<{ id: string; label: string; methodId: Exclude<EmpiricalMethodId, "benchmarks">; inputs: EmpiricalFieldMap }>;
  summary: string;
}

function inferFamily(method: string): EmpiricalEditorFamily {
  if (method in WORKSPACE_CATALOG) {
    return WORKSPACE_CATALOG[method as Exclude<EmpiricalWorkspaceTabId, "benchmarks">].family;
  }
  return "route_branch";
}

function makeImportedRecord(
  method: Exclude<EmpiricalWorkspaceTabId, "benchmarks">,
  name: string,
  inputs: EmpiricalFieldMap,
  source: string,
  snap?: EmpiricalSignedSnapshot | null
): EmpiricalTemplateRecord {
  const meta = WORKSPACE_CATALOG[method];
  const now = new Date().toISOString();
  const cleanInputs = { ...inputs };
  return {
    schemaVersion: TEMPLATE_SCHEMA,
    id: nextId(`imp_${method}`),
    name,
    immutable: false,
    blank: false,
    family: inferFamily(method),
    method,
    source,
    edition: meta.edition,
    notes: "Imported template",
    createdIso: now,
    updatedIso: now,
    linkedToModel: false,
    linkedModelId: null,
    linkedModelName: null,
    linkedModelRevision: null,
    nodeOrSegmentRef: null,
    parameters: cleanInputs,
    provenance: buildProvenanceMap(cleanInputs, "preset", source),
    overrides: {},
    calculationRevision: snap?.revision ?? 1,
    inputDigest: computeInputDigest(method, cleanInputs, null, null),
    latestSnapshot: snap ?? null,
    history: snap ? [snap] : [],
  };
}

/**
 * Parse ANY CFDEI template JSON:
 * 1) cfdei-template/1 or cfdei-template-library/1
 * 2) PersistedEmpiricalState v1 (including partial single-method files in earlier/adapted or full 10-method files in EI/benchmarks & EI/presets)
 * 3) cfdei-empirical-benchmark-pack/1
 * 4) Generic3dDocument .g3d.json containing metadata.empiricalState
 */
export function parseImportedEmpiricalPayload(rawJson: string, fallbackName = "Imported"): ImportedEmpiricalBundle {
  const raw = JSON.parse(rawJson) as Record<string, unknown>;

  if (!raw || typeof raw !== "object") throw Error("Select an empirical project or template.");
  if (raw.schemaVersion === TEMPLATE_SCHEMA && typeof raw.method === "string") {
    if (!Object.hasOwn(WORKSPACE_CATALOG,raw.method) || !raw.parameters || typeof raw.parameters !== "object") throw Error("Invalid template method or parameters.");
    const tpl = raw as unknown as EmpiricalTemplateRecord;
    const copy = cloneTemplateForEdit(tpl, tpl.name || fallbackName);
    return { kind: "templates", templates: [copy], activeMethod: copy.method, summary: `Imported template "${copy.name}"` };
  }

  if (Array.isArray(raw.templates) && !raw.inputsByMethod) {
    const templates = (raw.templates as EmpiricalTemplateRecord[])
      .filter((t) => t && typeof t.method === "string" && Object.hasOwn(WORKSPACE_CATALOG,t.method))
      .map((t) => cloneTemplateForEdit({ ...t, parameters: t.parameters ?? {}, provenance: t.provenance ?? {}, overrides: t.overrides ?? {} }, t.name));
    return { kind: "templates", templates, activeMethod: templates[0]?.method, summary: `Imported ${templates.length} template(s)` };
  }

  if (raw.schema === "cfdei-empirical-benchmark-pack/1" && Array.isArray(raw.cases)) {
    const packCases = raw.cases as Array<{ id: string; label?: string; methodId: Exclude<EmpiricalMethodId, "benchmarks">; source?: string; inputs: EmpiricalFieldMap }>;
    const valid = packCases.filter((c) => c && Object.hasOwn(WORKSPACE_CATALOG,c.methodId) && c.inputs);
    const templates = valid.map((c) => makeImportedRecord(c.methodId, `${c.id}: ${c.label ?? c.methodId}`, c.inputs, c.source ?? "Benchmark Pack"));
    return {
      kind: "benchmark_pack",
      templates,
      activeMethod: valid[0]?.methodId,
      rawPackCases: valid.map((c) => ({ id: c.id, label: c.label ?? c.id, methodId: c.methodId, inputs: c.inputs })),
      summary: `Imported benchmark pack (${valid.length} cases)`,
    };
  }

  const empCandidate =
    (raw.metadata && typeof (raw.metadata as Record<string, unknown>).empiricalState === "object"
      ? ((raw.metadata as Record<string, unknown>).empiricalState as PersistedEmpiricalState)
      : null) ?? (raw.version === 1 && raw.inputsByMethod ? (raw as unknown as PersistedEmpiricalState) : null);

  if (empCandidate && empCandidate.inputsByMethod) {
    const methods = Object.keys(empCandidate.inputsByMethod) as Array<Exclude<EmpiricalMethodId, "benchmarks">>;
    const active = empCandidate.activeMethod && empCandidate.activeMethod !== "benchmarks" ? empCandidate.activeMethod : methods[0] ?? "fit";
    const templates: EmpiricalTemplateRecord[] = [];
    for (const m of methods) {
      if (!Object.hasOwn(WORKSPACE_CATALOG,m)) continue;
      const inp = empCandidate.inputsByMethod[m];
      if (!inp || typeof inp !== "object") continue;
      const prevRes = empCandidate.resultsByMethod?.[m];
      const digest = computeInputDigest(m, inp, null, null);
      const snap: EmpiricalSignedSnapshot | null = prevRes
        ? {
            revision: 1,
            inputDigest: digest,
            evaluatedAtIso: empCandidate.updatedIso || new Date().toISOString(),
            linkedModelId: null,
            linkedModelRevision: null,
            stale: true,
            result: prevRes,
          }
        : null;
      templates.push(makeImportedRecord(m, `${fallbackName} · ${WORKSPACE_CATALOG[m].shortLabel}`, inp, `v1 State (${fallbackName})`, snap));
    }
    for (const m of ["mechanical","multiphase_slug"] as const) {
      const inp=empCandidate.mechanismInputs?.[m];
      if(inp)templates.push(makeImportedRecord(m,fallbackName,inp,"Imported mechanism",empCandidate.snapshotsByTab?.[m]?.[0]));
    }
    for(const rec of templates){
      const k=rec.method;
      const history=empCandidate.snapshotsByTab?.[k];
      if(history?.length){
        rec.history=history.map(s=>({...s,stale:true}));
        rec.latestSnapshot=rec.history[0];
      }
      rec.provenance=empCandidate.fieldSources?.[k]??rec.provenance;
      rec.overrides=empCandidate.fieldOverrides?.[k]??{};
      rec.linkedToModel=!!empCandidate.linkModeByTab?.[k];
      rec.linkedModelId=empCandidate.linkIds?.[k]||null;
      rec.linkedModelRevision=empCandidate.linkedModelRevisionByTab?.[k]??null;
      rec.nodeOrSegmentRef=empCandidate.segmentIds?.[k]||null;
      rec.attachmentNodeRef=empCandidate.attachmentIds?.[k]||null;
    }
    const existingTemplates = (empCandidate.templates??[]).filter(t=>Object.hasOwn(WORKSPACE_CATALOG,t.method)).map(t=>cloneTemplateForEdit(t,t.name));
    const merged = [...templates, ...existingTemplates];
    return {
      kind: "persisted_v1",
      templates: merged,
      activeMethod: empCandidate.activeWorkspaceTab ?? active,
      inputsByMethod: empCandidate.inputsByMethod,
      summary: `Imported v1 state (${methods.length} method(s); prior results marked stale until Run)`,
    };
  }

  throw new Error("Unsupported JSON format: expected cfdei-template/1, v1 empirical state, benchmark pack, or .g3d.json.");
}
