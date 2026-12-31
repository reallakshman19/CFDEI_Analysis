import { useMemo, useState } from "react";
import type {
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  EngineeringUnitSystem,
  PersistedEmpiricalState,
  PipingNetworkSpec,
} from "@g3d/core-contracts";
import Empirical3dCanvas from "../../viewport/Empirical3dCanvas";
import { EmpiricalBenchmarksView } from "./EmpiricalBenchmarksView";
import { EmpiricalBrowser } from "./EmpiricalBrowser";
import { EmpiricalMethodCanvas } from "./EmpiricalMethodCanvas";
import { EmpiricalSubtabViews } from "./EmpiricalSubtabViews";
import { EmpiricalTemplatesPanel } from "./EmpiricalTemplatesPanel";
import { computeInputDigest, WORKSPACE_CATALOG } from "./empiricalModelBridge";
import { exportEmpiricalJsonFile, exportMarkdownReceiptFile, exportTemplateJsonFile } from "./empiricalReportExport";
import { buildEmpirical3dPreview, syncPreviewIntoPipingNetwork } from "./empiricalToPipingPreview";
import { GeometryFields, geometryKeys } from "./GeometryFields";
import { fitUsUnits, formatDimValue, PARAM_BOUNDS, ProvenanceBadge } from "./parametric2dCore";
import { useEmpiricalPersistence, type EmpiricalHandoffSeed } from "./useEmpiricalPersistence";

export type SubtabViewMode = "2d" | "split" | "3d" | "results" | "templates";

export interface EmpiricalWorkspaceProps {
  engine?: EmpiricalCalculatorPort;
  savedState?: PersistedEmpiricalState;
  handoffSeed?: EmpiricalHandoffSeed | null;
  onPersistState?: (state: PersistedEmpiricalState) => void;
  linkedNetwork?: PipingNetworkSpec | null;
  linkedRevision?: number;
  asmeMaterialId?: string;
  designTempC?: number;
  unitSystem?: EngineeringUnitSystem;
  onSyncEditsToPiping?: (net: PipingNetworkSpec, label: string) => void;
  onOpenDetailedTool?: (modal: string, focus?: string) => void;
}

export function EmpiricalWorkspace({
  engine, savedState, handoffSeed, onPersistState,
  linkedNetwork, linkedRevision, asmeMaterialId = "SA_106_B", designTempC = 20, unitSystem = "METRIC_BAR",
  onSyncEditsToPiping, onOpenDetailedTool,
}: EmpiricalWorkspaceProps) {
  const [subtab, setSubtab] = useState<SubtabViewMode>("split");
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const p = useEmpiricalPersistence(engine, savedState, handoffSeed, onPersistState, {
    network: linkedNetwork,
    revision: linkedRevision,
    asmeMaterialId,
    designTempC,
    unitSystem,
  });

  const method = p.activeTab === "benchmarks" ? null : p.activeTab;
  const meta = method ? WORKSPACE_CATALOG[method] : null;
  const curInputs = method ? p.inputsByTab[method] : {};
  const curProv = method ? (p.provenanceByTab[method] ?? {}) : {};
  const curOv = method ? (p.overridesByTab[method] ?? {}) : {};
  const curLinked = method ? Boolean(p.linkedByTab[method]) : false;
  const curSnaps = method ? (p.snapshotsByTab[method] ?? []) : [];
  const latestSnap = curSnaps[0] ?? null;
  const staleState = method ? p.getTabStaleState(method) : { stale: false, reason: "" };

  const [target,setTarget]=useState("");
  const segment=method&&curLinked?p.segment(method):target||linkedNetwork?.segments[0]?.id;
  const us=method==="fit"&&curInputs.units==="US"&&engine;
  const drawing=useMemo(()=>us?us.convertFitUnits(curInputs,"SI"):curInputs,[curInputs,us]);
  const toDraft=(patch:EmpiricalFieldMap)=>{
    if(!us)return patch;
    const result=us.convertFitUnits({...patch,units:"SI"},"US");
    delete result.units;
    return result;
  };
  const commit=(key:string,value:number|string|boolean)=>{
    if(method)p.updateField(method,key,toDraft({[key]:value})[key]??"");
  };
  const ready=method&&geometryKeys[method].some(k=>typeof drawing[k]==="number"&&Number(drawing[k])>0);
  const canApply=method&&method!=="cavitation"&&method!=="transient";
  const scope=method==="fip_t26"?"dead-leg length and bore":method==="sbc"||method?.startsWith("thermowell")?"attachment dimensions":
    method==="aiv_t27"||method==="b313_elbow"||method==="bs7608_fatigue"?"host OD and wall":"host section and free end";
  const preview3d = useMemo(() => method&&ready ? buildEmpirical3dPreview(method,drawing) : null,[method,drawing,ready]);

  const staleByTab = useMemo(() => {
    const map: Partial<Record<Exclude<typeof p.activeTab, "benchmarks">, boolean>> = {};
    for (const k of Object.keys(WORKSPACE_CATALOG) as Array<Exclude<typeof p.activeTab, "benchmarks">>) {
      map[k] = !!p.snapshotsByTab[k]?.length && p.getTabStaleState(k).stale;
    }
    return map;
  }, [p]);

  const handleLinkToggle = () => {
    if (!method) return;
    if (curLinked) {
      p.detachTabFromModel(method);
      setStatusBanner(`Detached ${meta?.shortLabel} from 3D model (keeping current parameters as editable user copy).`);
    } else {
      if(!linkedNetwork?.segments.length){setStatusBanner("Open a project or draw a segment in 3D Piping first.");return;}
      const msg = p.syncTabFromModel(method, segment);
      setStatusBanner(msg);
    }
  };

  const handlePushToModel = () => {
    if (!method) return;
    if (!curLinked||!linkedNetwork||!segment||!onSyncEditsToPiping||p.linkProblem(method)){
      setStatusBanner(p.linkProblem(method)||"Link a segment before applying geometry.");return;
    }
    const updated = syncPreviewIntoPipingNetwork(linkedNetwork,method,drawing,segment);
    if(updated===linkedNetwork){setStatusBanner("No compatible edits. Check dimensions, attachment and end connectivity.");return;}
    onSyncEditsToPiping(updated, `Synced ${meta?.shortLabel} geometry into 3D Model`);
    setStatusBanner("Applied geometry to "+segment+". Re-sync before calculating.");
  };

  const activeTpl = method ? p.templates.find((t) => t.id === p.activeTemplateByTab[method]) : undefined;
  const hist = method ? p.historyByTab[method] : undefined;

  return (
    <div onKeyDownCapture={e=>{
      if(!method||!(e.ctrlKey||e.metaKey)||/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName))return;
      const key=e.key.toLowerCase();
      if(key==="z"||key==="y"){e.preventDefault();e.stopPropagation();if(key==="y"||e.shiftKey)p.redoTab(method);else p.undoTab(method);}
    }} className="flex h-full min-h-0 flex-1 overflow-hidden bg-slate-950 text-slate-100">
      <EmpiricalBrowser
        activeMethod={p.activeTab}
        linkedByTab={p.linkedByTab}
        staleByTab={staleByTab}
        onSelect={(m) => { p.setActiveTab(m); setStatusBanner(null); }}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!method || !meta ? (
          <EmpiricalBenchmarksView
            benchmarks={engine?.listBenchmarks() ?? []}
            report={p.batchReport ?? null}
            onRunBatch={() => { p.runBatch(); }}
            onLoadCase={(caseId) => {
              const found = engine?.listBenchmarks().find((b) => b.id === caseId);
              if (!found) return;
              p.loadReference(found.methodId,found.inputs,found.id);
              setSubtab("results");
              setStatusBanner(`Copied ${found.id} into editable draft — Run Calculation to sign.`);
            }}
          />
        ) : (
          <>
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-2 text-xs">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-white">{meta.label}</span>
                  <span className="text-slate-400">{curLinked?linkedNetwork?.name:"Detached"}</span>
                  <span className="rounded border border-sky-800 bg-sky-950/60 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                    {meta.standardRef} ({meta.edition})
                  </span>
                  <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${staleState.stale ? "bg-amber-600 text-slate-950" : "bg-emerald-700 text-white"}`}>
                    {!latestSnap?"NOT RUN":staleState.stale?"STALE":`Rev ${latestSnap.revision} · ${latestSnap.result.domainStatus}`}
                  </span>
                </div>
                {(p.storageError||p.linkProblem(method))&&<div className="text-amber-300">{p.storageError||p.linkProblem(method)}</div>}
                {statusBanner && <div className="mt-0.5 text-[11px] text-sky-300">{statusBanner}</div>}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {linkedNetwork&&<select aria-label="Source segment" className="max-w-36 bg-slate-950 p-1" disabled={curLinked} value={segment??""} onChange={e=>setTarget(e.target.value)}>
                  {linkedNetwork.segments.map(s=><option key={s.id} value={s.id}>{s.label} · {s.id}</option>)}
                </select>}
                <button
                  type="button"
                  data-testid="link-model-btn"
                  onClick={handleLinkToggle}
                  className={`rounded border px-2 py-1 text-[11px] font-medium ${curLinked ? "border-emerald-600 bg-emerald-950/70 text-emerald-200" : "border-slate-700 bg-slate-800 text-slate-200"}`}
                >
                  {curLinked ? `Linked Rev ${linkedRevision ?? 0} (Detach)` : "Link to 3D Model"}
                </button>
                {curLinked && (
                  <button type="button" onClick={() => { setStatusBanner(p.syncTabFromModel(method, segment)); }} className="rounded border border-emerald-700 bg-slate-900 px-2 py-1 text-[11px] text-emerald-300">
                    Re-Sync Model
                  </button>
                )}
                {activeTpl?.immutable ? (
                  <button type="button" data-testid="make-own-btn" onClick={() => { p.makeMyOwn(method); setStatusBanner("Created editable custom template copy."); }} className="rounded border border-sky-600 bg-sky-900/60 px-2 py-1 text-[11px] text-sky-100">
                    Make It My Own
                  </button>
                ) : (
                  <button type="button" data-testid="save-tpl-btn" onClick={() => { p.saveTemplate(method); setStatusBanner(`Saved template "${activeTpl?.name}".`); }} className="rounded border border-emerald-700 bg-emerald-900/50 px-2 py-1 text-[11px] text-emerald-100">
                    Save Template
                  </button>
                )}
                <button type="button" data-testid="start-blank-btn" onClick={() => { p.startBlank(method); setStatusBanner("Started blank editable template."); }} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px]">
                  Start Blank
                </button>
                {curLinked&&canApply&&<button type="button" data-testid="push-3d-btn" onClick={handlePushToModel} className="rounded border border-amber-700 bg-amber-950/60 px-2 py-1 text-[11px] text-amber-200">
                  Apply {scope}
                </button>}
                <button type="button" data-testid="run-calc-header-btn" onClick={() => { const s = p.runTabCalculation(method); setStatusBanner(`Revision ${s.revision} · ${s.result.domainStatus} · See Results & Checks`); }} className="rounded bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-500">
                  Run Calculation
                </button>
              </div>
            </header>

            <nav className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-3 py-1 text-[11px]">
              <div className="flex items-center gap-1">
                {([
                  ["2d", "2D Parametric"],
                  ["split", "Split 2D + 3D"],
                  ["3d", "3D Synchronized"],
                  ["results", "Results & Checks"],
                  ["templates", "Inputs & Templates"],
                ] as Array<[SubtabViewMode, string]>).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    data-testid={`subtab-${k}`}
                    onClick={() => setSubtab(k)}
                    className={`rounded px-2.5 py-1 font-medium transition ${subtab === k ? "bg-sky-700 text-white" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="hidden items-center gap-3 font-mono text-[10px] text-slate-400 md:flex">
                <span>Template: <strong className="text-slate-200">{activeTpl?.name ?? "Custom"}</strong></span>
                {latestSnap && <span>Last Run: <strong className={staleState.stale ? "text-amber-300" : "text-emerald-300"}>{latestSnap.result.band}</strong></span>}
              </div>
            </nav>

            {["2d","split","3d"].includes(subtab)&&<GeometryFields key={method} method={method} inputs={drawing} provenance={curProv} commit={commit}/>}
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {!ready&&["2d","split","3d"].includes(subtab)&&<div className="m-auto p-4 text-sm text-slate-400">Enter dimensions above to draw. Missing dimensions have no calculation value.</div>}
              {ready && (subtab === "2d" || subtab === "split") && (
                <div className={`min-h-0 overflow-hidden ${subtab === "split" ? "w-1/2 border-r border-slate-800" : "flex-1"}`}>
                  <EmpiricalMethodCanvas key={method}
                    method={method}
                    inputs={drawing}
                    provenance={curProv}
                    canUndo={Boolean(hist?.past.length)}
                    canRedo={Boolean(hist?.future.length)}
                    onUndo={() => p.undoTab(method)}
                    onRedo={() => p.redoTab(method)}
                    onBeginGesture={()=>p.beginGesture(method)}
                    onDragChange={(patch) => p.applyDragPatch(method,toDraft(patch))}
                    onCommitGesture={() => p.commitDragGesture(method)}
                    onCommitField={commit}
                  />
                </div>
              )}

              {(subtab === "3d" || subtab === "split") && preview3d && (
                <div className={`relative min-h-0 overflow-hidden ${subtab === "split" ? "w-1/2" : "flex-1"}`}>
                  <Empirical3dCanvas network={preview3d.network} />
                  <div className="pointer-events-none absolute left-2 top-2 rounded border border-slate-700/80 bg-slate-950/85 px-2 py-1 text-[10px] text-slate-200">
                    {preview3d.missing.length?"Illustrative sizes · "+preview3d.missing.join(", ").replaceAll("_"," "):"Local geometry · metres"}
                  </div>
                </div>
              )}

              {subtab === "results" && (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <EmpiricalSubtabViews
                    tab={method}
                    inputs={curInputs}
                    provenance={curProv}
                    snapshots={curSnaps}
                    staleState={staleState}
                    linked={curLinked}
                    linkedModelName={linkedNetwork?.name}
                    engine={engine}
                    onEvidence={csv=>p.updateField(method,"signed_evidence_csv",csv)}
                    onRunCalculation={() => { p.runTabCalculation(method); }}
                    onLoadReferenceInputs={(refInputs, label) => {
                      p.loadReference(method,refInputs,label);
                      setStatusBanner(`Copied ${label} into editable draft — Run Calculation to evaluate.`);
                    }}
                    onOpenDetailedTool={onOpenDetailedTool}
                    onExportJson={() => {
                      const digest = computeInputDigest(method, curInputs, curLinked ? linkedNetwork?.id : null, curLinked ? linkedRevision : null);
                      exportEmpiricalJsonFile(p.exportState(), { stale: staleState.stale, staleReason: staleState.reason, revision: latestSnap?.revision ?? 0, digest });
                    }}
                    onExportMarkdown={() => {
                      const digest = computeInputDigest(method, curInputs, curLinked ? linkedNetwork?.id : null, curLinked ? linkedRevision : null);
                      exportMarkdownReceiptFile(method, curInputs, curProv, latestSnap?.result ?? null, staleState.stale, staleState.reason, latestSnap?.revision ?? 0, digest);
                    }}
                  />
                </div>
              )}

              {subtab === "templates" && (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <EmpiricalTemplatesPanel
                    tab={method}
                    inputs={curInputs}
                    provenance={curProv}
                    overrides={curOv}
                    templates={p.templates}
                    activeTemplateId={p.activeTemplateByTab[method]}
                    linked={curLinked}
                    canUndoOpen={Boolean(p.undoOpenByTab[method])}
                    onSelectTemplate={(id) => p.openTemplate(id)}
                    onStartBlank={() => p.startBlank(method)}
                    onMakeMyOwn={() => p.makeMyOwn(method)}
                    onSave={() => p.saveTemplate(method)}
                    onSaveAsNew={(name) => p.saveTemplate(method, name)}
                    onDuplicate={(id) => p.duplicateTemplate(id)}
                    onRename={(id, name) => p.renameTemplate(id, name)}
                    onDelete={(id) => p.deleteTemplate(id)}
                    onUndoOpen={() => p.undoOpen(method)}
                    onImportJson={(raw, fn) => { try{setStatusBanner(p.importJsonPayload(raw,fn).summary);}catch(e){setStatusBanner(String(e));} }}
                    onExportActive={() => exportTemplateJsonFile(p.draftTemplate(method), staleState.stale, staleState.reason)}
                    onExportLibrary={() => { const blob = new Blob([p.exportLibraryJson()], { type: "application/json" }); const u = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = u; a.download = "cfdei_templates_library.json"; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }}
                    onChangeField={(k, v) => p.updateField(method, k, v)}
                    onResetOverride={curLinked ? (k) => { p.syncTabFromModel(method, undefined,k); setStatusBanner(`Reset overrides for ${k} back to linked model.`); } : undefined}
                  />
                </div>
              )}
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900/70 px-3 py-1 text-[11px] font-mono">
              <div className="flex flex-wrap items-center gap-3 text-slate-300">
                {meta.requiredKeys.slice(0, 4).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    <span className="text-slate-400">{k}:</span>
                    <span>{typeof curInputs[k] === "number" ? formatDimValue(Number(curInputs[k]), (us&&fitUsUnits[k])||PARAM_BOUNDS[k]?.unit||"") : String(curInputs[k] ?? "—")}</span>
                    <ProvenanceBadge entry={curProv[k]} />
                  </span>
                ))}
              </div>
              <div className="text-slate-300">
                {latestSnap ? (
                  <span>
                    Rev {latestSnap.revision} · {latestSnap.result.band} · LOF={latestSnap.result.lof !== null ? latestSnap.result.lof.toFixed(4) : "HELD"} {staleState.stale ? "(STALE)" : ""}
                  </span>
                ) : (
                  <span className="text-amber-300">Not evaluated yet — click Run Calculation</span>
                )}
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}

export default EmpiricalWorkspace;
