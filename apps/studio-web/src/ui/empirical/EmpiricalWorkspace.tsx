import { useMemo, useState } from "react";
import type {
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  EmpiricalResult,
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
import { buildEmpirical3dPreview, planEmpiricalTransfer } from "./empiricalToPipingPreview";
import {acceptTransfer,attachmentKind,attachmentCandidates,type TransferIntent,type TransferPlan} from "./empiricalTransferValidation";
import {isExplicitGeometryMethod,buildMechanismGeometry} from "./mechanismAuthoringGeometry";
import { GeometryFields, geometryKeys } from "./GeometryFields";
import { SpecBar } from "./SpecBar";
import { fitUsUnits, formatDimValue, PARAM_BOUNDS, ProvenanceBadge } from "./parametric2dCore";
import { CadIcon, METHOD_ICON } from "../EngineeringIcons";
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

function formatPlainStatus(snap: { revision: number; result: EmpiricalResult } | null, stale: boolean): string {
  if (!snap) return "Not checked";
  if (stale) return "Modified · Recalc";
  const st = snap.result.domainStatus;
  if (st === "in_domain") return `In Method Domain · ${snap.result.band}`;
  if (st === "out_of_domain") return "Out of Range · Check Limits";
  return "Review Needed";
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

  const [target, setTarget] = useState("");
  const [insertNode,setInsertNode]=useState("");
  const [insertHost,setInsertHost]=useState("");
  const [attachmentChoice,setAttachmentChoice]=useState("");
  const [pendingTransfer,setPendingTransfer]=useState<TransferPlan>();
  const segment = method && curLinked ? p.segment(method) : target || linkedNetwork?.segments[0]?.id;
  const selectedHost=linkedNetwork?.segments.find(s=>s.id===segment);
  const kind=method?attachmentKind(method):undefined;
  const choices=linkedNetwork&&selectedHost&&kind?attachmentCandidates(linkedNetwork,selectedHost,kind):[];
  const selectedAttachment=curLinked&&method?p.attachment(method):choices.some(n=>n.id===attachmentChoice)?attachmentChoice:undefined;
  const us = method === "fit" && curInputs.units === "US" && engine;
  const drawing = useMemo(() => (us ? us.convertFitUnits(curInputs, "SI") : curInputs), [curInputs, us]);
  const toDraft = (patch: EmpiricalFieldMap) => {
    if (!us) return patch;
    const result = us.convertFitUnits({ ...patch, units: "SI" }, "US");
    delete result.units;
    return result;
  };
  const commit = (key: string, value: number | string | boolean) => {
    if (method) p.updateField(method, key, toDraft({ [key]: value })[key] ?? "");
  };
  const ready = method && geometryKeys[method].some((k) => typeof drawing[k] === "number" && Number(drawing[k]) > 0);
  const canApply = !!method;
  const geometryPlan=method&&isExplicitGeometryMethod(method)?buildMechanismGeometry(method,drawing):undefined;
  const preview3d = useMemo(() => (method && ready ? buildEmpirical3dPreview(method, drawing) : null), [method, drawing, ready]);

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
      setStatusBanner(`Detached ${meta?.shortLabel} from 3D model (kept as custom copy).`);
    } else {
      if (!linkedNetwork?.segments.length) {
        setStatusBanner("Open a piping project or draw a segment in 3D Piping first.");
        return;
      }
      setStatusBanner(p.syncTabFromModel(method, segment,undefined,selectedAttachment));
    }
  };

  const currentTransfer=(mode:"insert"|"update"):TransferIntent|undefined=>method?{mode,method,inputs:drawing,hostId:mode==="update"?segment||undefined:insertHost||((linkedNetwork?.segments.length===1)?linkedNetwork.segments[0].id:undefined),nodeId:mode==="insert"?insertNode||undefined:undefined,attachmentId:mode==="update"?p.attachment(method):undefined,revision:linkedRevision}:undefined;
  const runTransfer=(mode:"insert"|"update")=>{
    setPendingTransfer(undefined);
    if(!method||!onSyncEditsToPiping)return;
    if(mode==="update"&&(!curLinked||!linkedNetwork||!segment||p.linkProblem(method))){setStatusBanner(p.linkProblem(method)||"Link a 3D pipe segment before updating.");return;}
    const base=linkedNetwork??{id:"piping_3d_custom",name:"3D Piping Model",nodes:[],segments:[]},intent=currentTransfer(mode)!;
    const plan=planEmpiricalTransfer(base,intent);
    if(plan.status==="HOLD"||plan.status==="NO_CHANGE"){setStatusBanner(plan.summary);return;}
    if(plan.status==="REVIEW"){setPendingTransfer(plan);setStatusBanner("Review transfer assumptions before committing. Existing model unchanged.");return;}
    const accepted=acceptTransfer(plan,base,intent);
    if(!accepted.accepted||!accepted.network){setStatusBanner(accepted.reason??"Transfer held.");return;}
    onSyncEditsToPiping(accepted.network,plan.summary);setStatusBanner(plan.summary+" · Refresh linked study before re-checking.");
  };
  const confirmTransfer=()=>{
    if(!pendingTransfer||!method||!onSyncEditsToPiping)return;
    const base=linkedNetwork??{id:"piping_3d_custom",name:"3D Piping Model",nodes:[],segments:[]},intent=currentTransfer(pendingTransfer.intent.mode)!;
    if(intent.mode==="update"&&p.linkProblem(method)){setStatusBanner(p.linkProblem(method));setPendingTransfer(undefined);return;}
    const accepted=acceptTransfer(pendingTransfer,base,intent,true);
    if(!accepted.accepted||!accepted.network){setStatusBanner(accepted.reason??"Transfer held.");setPendingTransfer(undefined);return;}
    onSyncEditsToPiping(accepted.network,pendingTransfer.summary);setStatusBanner(pendingTransfer.summary+" · Template assumptions reviewed; engineering qualification remains HOLD.");setPendingTransfer(undefined);
  };
  const handlePushToModel=()=>runTransfer("update");
  const handleInsertTo3d=()=>runTransfer("insert");

  const activeTpl = method ? p.templates.find((t) => t.id === p.activeTemplateByTab[method]) : undefined;
  const hist = method ? p.historyByTab[method] : undefined;
  const currentOdMm = typeof drawing.od_mm === "number" ? drawing.od_mm : typeof drawing.main_od_mm === "number" ? drawing.main_od_mm : typeof drawing.od_m === "number" ? drawing.od_m * 1000 : typeof drawing.pipe_id_m==="number"&&typeof drawing.wall_m==="number"?(drawing.pipe_id_m+2*drawing.wall_m)*1000:undefined;
  const pressureValue=drawing.pressure_bar??drawing.pressure_barg;
  const pressureBar=typeof pressureValue==="number"&&Number.isFinite(pressureValue)?pressureValue:undefined;

  return (
    <div onKeyDownCapture={(e) => {
      if (!method || !(e.ctrlKey || e.metaKey) || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      const key = e.key.toLowerCase();
      if (key === "z" || key === "y") { e.preventDefault(); e.stopPropagation(); if (key === "y" || e.shiftKey) p.redoTab(method); else p.undoTab(method); }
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
              p.loadReference(found.methodId, found.inputs, found.id);
              setSubtab("results");
              setStatusBanner(`Loaded ${found.id} into editable draft.`);
            }}
          />
        ) : (
          <>
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-2 text-xs">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sky-400"><CadIcon id={METHOD_ICON[method]} size={16} /></span>
                  <span className="font-semibold text-white">{meta.label}</span>
                  <span className="rounded border border-slate-700 bg-slate-950/70 px-1.5 py-0.5 text-[10px] text-slate-300">
                    {curLinked ? `${linkedNetwork?.name} (Linked)` : "Standalone Draft"}
                  </span>
                  <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${staleState.stale || !latestSnap || latestSnap.result.domainStatus !== "in_domain" || latestSnap.result.band === "UNASSESSED" ? "bg-amber-600 text-slate-950" : "bg-sky-800 text-white"}`}>
                    {formatPlainStatus(latestSnap, staleState.stale)}
                  </span>
                </div>
                {(p.storageError || p.linkProblem(method)) && <div className="text-amber-300">{p.storageError || p.linkProblem(method)}</div>}
                {statusBanner && <div className="mt-0.5 text-[11px] text-sky-300">{statusBanner}</div>}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {linkedNetwork && (
                  <select aria-label="Source segment" className="max-w-40 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-[11px]" disabled={curLinked} value={segment ?? ""} onChange={(e) => setTarget(e.target.value)}>
                    {linkedNetwork.segments.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                )}
                {kind&&choices.length>0&&<label className="text-xs">Attachment <select aria-label="Source attachment" value={selectedAttachment??""} disabled={curLinked} onChange={e=>setAttachmentChoice(e.target.value)} className="max-w-40 rounded border border-slate-700 bg-slate-950"><option value="">Choose unique attachment</option>{choices.map(n=><option key={n.id} value={n.id}>{n.label} · {n.id}</option>)}</select></label>}
                <button
                  type="button"
                  data-testid="link-model-btn"
                  onClick={handleLinkToggle}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${curLinked ? "border-emerald-600 bg-emerald-950/70 text-emerald-200" : "border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"}`}
                >
                  <CadIcon id="link" size={13} />
                  {curLinked ? "Linked · Detach" : "Link 3D Pipe"}
                </button>
                {curLinked && (
                  <button type="button" onClick={() => { setStatusBanner(p.syncTabFromModel(method, segment)); }}
                    className="rounded border border-emerald-700 bg-slate-900 px-2 py-1 text-[11px] text-emerald-300 hover:bg-slate-800">
                    Refresh
                  </button>
                )}
                {activeTpl?.immutable ? (
                  <button type="button" data-testid="make-own-btn" onClick={() => { p.makeMyOwn(method); setStatusBanner("Created editable custom template copy."); }}
                    className="inline-flex items-center gap-1 rounded border border-sky-600 bg-sky-900/60 px-2 py-1 text-[11px] text-sky-100 hover:bg-sky-800/70">
                    <CadIcon id="copy" size={13} />
                    Save Copy
                  </button>
                ) : (
                  <button type="button" data-testid="save-tpl-btn" onClick={() => { p.saveTemplate(method); setStatusBanner(`Saved "${activeTpl?.name}".`); }}
                    className="inline-flex items-center gap-1 rounded border border-emerald-700 bg-emerald-900/50 px-2 py-1 text-[11px] text-emerald-100">
                    <CadIcon id="ok" size={13} />
                    Save Template
                  </button>
                )}
                <button type="button" data-testid="start-blank-btn" onClick={() => { p.startBlank(method); setStatusBanner("Started blank draft."); }}
                  className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] hover:bg-slate-700">
                  Blank
                </button>
                {curLinked && canApply && (
                  <button type="button" data-testid="push-3d-btn" onClick={handlePushToModel}
                    className="rounded border border-amber-700 bg-amber-950/60 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-900/60">
                    Update 3D Pipe
                  </button>
                )}
                {onSyncEditsToPiping&&linkedNetwork&&linkedNetwork.segments.length>1&&<label className="text-xs">Insert host <select aria-label="Insertion host" value={insertHost} onChange={e=>setInsertHost(e.target.value)} className="bg-slate-950 border border-slate-700"><option value="">Select explicit host</option>{linkedNetwork.segments.map(s=><option key={s.id} value={s.id}>{s.label} · {s.id}</option>)}</select></label>}
                {onSyncEditsToPiping && linkedNetwork&&linkedNetwork.nodes.length>1&&<label className="text-xs">Insert at node <select aria-label="Insertion node" value={insertNode} onChange={e=>setInsertNode(e.target.value)} className="bg-slate-950 border border-slate-700"><option value="">Select explicit node</option>{linkedNetwork.nodes.map(n=><option key={n.id} value={n.id}>{n.label} · {n.id}</option>)}</select></label>}
                {onSyncEditsToPiping && (
                  <button type="button" data-testid="insert-3d-btn" onClick={handleInsertTo3d}
                    className="inline-flex items-center gap-1 rounded border border-emerald-700 bg-emerald-950/70 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-900/70">
                    <CadIcon id="insert" size={13} />
                    Insert in 3D
                  </button>
                )}
                <button type="button" data-testid="run-calc-header-btn" onClick={() => { const s = p.runTabCalculation(method); setStatusBanner(`Checked · ${s.result.band} (${s.result.lof !== null ? `LOF ${s.result.lof.toFixed(3)}` : "See Results"})`); }}
                  className="inline-flex items-center gap-1 rounded bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-500">
                  <CadIcon id="run" size={13} />
                  Run Check
                </button>
              </div>
            </header>
            {pendingTransfer&&<section aria-label="Transfer review" role="region" className="border border-amber-600 bg-amber-950/40 text-amber-100 p-2 text-xs"><strong>Review proposed 2D → 3D transfer</strong><p>{pendingTransfer.summary}</p><ul className="list-disc pl-4">{pendingTransfer.issues.map((x,j)=><li key={j}>{x.message}</li>)}</ul><button type="button" data-testid="confirm-transfer-btn" className="rounded bg-amber-700 px-2 py-1" onClick={confirmTransfer}>Confirm reviewed template</button> <button type="button" data-testid="cancel-transfer-btn" className="rounded bg-slate-700 px-2 py-1" onClick={()=>{setPendingTransfer(undefined);setStatusBanner("Transfer cancelled. Existing model unchanged.");}}>Cancel transfer</button></section>}

            <nav className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-3 py-1 text-[11px]">
              <div className="flex items-center gap-1">
                {([
                  ["2d", "2D Drawing"],
                  ["split", "Split 2D + 3D"],
                  ["3d", "3D View"],
                  ["results", "Results & Checks"],
                  ["templates", "Properties & Templates"],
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
              <div className="hidden items-center gap-3 text-[11px] text-slate-400 md:flex">
                <span>Standard: <strong className="text-slate-200">{meta.standardRef} ({meta.edition})</strong></span>
                <span>Template: <strong className="text-slate-200">{activeTpl?.name ?? "Custom"}</strong></span>
              </div>
            </nav>

            {["2d", "split", "3d"].includes(subtab) && (
              <>
                <SpecBar method={method} currentOdMm={currentOdMm} designTempC={designTempC} pressureBar={pressureBar}
                  onApplySpec={(patch, detail) => { p.applySpecPatch(method, toDraft(patch), detail); setStatusBanner(`Applied ${detail}`); }} />
                <GeometryFields key={method} method={method} inputs={drawing} provenance={curProv} commit={commit} />
                {geometryPlan&&<div data-testid="authoring-geometry-status" className={"px-3 py-1 text-xs "+(geometryPlan.geometry?"text-emerald-300":"text-amber-300")}>{geometryPlan.geometry?"Explicit geometry ready for transfer review · "+geometryPlan.geometry.note:method==="b313_elbow"&&drawing.span_m===undefined&&drawing.outlet_m===undefined?"Elbow lead lengths not supplied; generated leads require explicit review. Enter both leads for exact transfer.":geometryPlan.error}</div>}
              </>
            )}

            <div className="flex min-h-0 flex-1 overflow-hidden">
              {!ready && ["2d", "split", "3d"].includes(subtab) && (
                <div className="m-auto p-4 text-sm text-slate-400">Enter dimensions above to draw. Required values are never auto-guessed.</div>
              )}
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
                    onBeginGesture={() => p.beginGesture(method)}
                    onDragChange={(patch) => p.applyDragPatch(method, toDraft(patch))}
                    onCommitGesture={() => p.commitDragGesture(method)}
                    onCommitField={commit}
                  />
                </div>
              )}

              {(subtab === "3d" || subtab === "split") && preview3d && (
                <div className={`relative min-h-0 overflow-hidden ${subtab === "split" ? "w-1/2" : "flex-1"}`}>
                  <Empirical3dCanvas network={preview3d.network} />
                  <div className="pointer-events-none absolute left-2 top-2 rounded border border-slate-700/80 bg-slate-950/85 px-2 py-1 text-[11px] text-slate-200">
                    {preview3d.missing.length ? `Preview scale only — missing: ${preview3d.missing.map((m) => PARAM_BOUNDS[m]?.label ?? m).join(", ")}` : preview3d.authoringNote??"Live 3D Component & Hardware Preview"}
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
                    onEvidence={(csv) => p.updateField(method, "signed_evidence_csv", csv)}
                    onRunCalculation={() => { p.runTabCalculation(method); }}
                    onLoadReferenceInputs={(refInputs, label) => {
                      p.loadReference(method, refInputs, label);
                      setStatusBanner(`Copied ${label} into editable draft — Run Check to evaluate.`);
                    }}
                    onOpenDetailedTool={onOpenDetailedTool}
                    onExportJson={() => {
                      const digest = computeInputDigest(method, curInputs, curLinked ? linkedNetwork?.id : null, curLinked ? linkedRevision : null,curLinked?p.attachment(method):undefined);
                      exportEmpiricalJsonFile(p.exportState(), { stale: staleState.stale, staleReason: staleState.reason, revision: latestSnap?.revision ?? 0, digest });
                    }}
                    onExportMarkdown={() => {
                      const digest = computeInputDigest(method, curInputs, curLinked ? linkedNetwork?.id : null, curLinked ? linkedRevision : null,curLinked?p.attachment(method):undefined);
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
                    onImportJson={(raw, fn) => { try { setStatusBanner(p.importJsonPayload(raw, fn).summary); } catch (e) { setStatusBanner(String(e)); } }}
                    onExportActive={() => exportTemplateJsonFile(p.draftTemplate(method), staleState.stale, staleState.reason)}
                    onExportLibrary={() => { const blob = new Blob([p.exportLibraryJson()], { type: "application/json" }); const u = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = u; a.download = "cfdei_templates_library.json"; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }}
                    onChangeField={(k, v) => p.updateField(method, k, v)}
                    onResetOverride={curLinked ? (k) => { p.syncTabFromModel(method, undefined, k); setStatusBanner(`Reset ${PARAM_BOUNDS[k]?.label ?? k} back to 3D model.`); } : undefined}
                  />
                </div>
              )}
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900/75 px-3 py-1 text-[11px]">
              <div className="flex flex-wrap items-center gap-3 text-slate-300">
                {meta.requiredKeys.slice(0, 4).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    <span className="text-slate-400">{PARAM_BOUNDS[k]?.label ?? k.replaceAll("_", " ")}:</span>
                    <span className="font-mono">{typeof curInputs[k] === "number" ? formatDimValue(Number(curInputs[k]), (us && fitUsUnits[k]) || PARAM_BOUNDS[k]?.unit || "") : String(curInputs[k] ?? "—")}</span>
                    <ProvenanceBadge entry={curProv[k]} />
                  </span>
                ))}
              </div>
              <div className="text-slate-300">
                {latestSnap ? (
                  <span className="font-mono">
                    {latestSnap.result.band} · {latestSnap.result.lof !== null ? `LOF ${latestSnap.result.lof.toFixed(4)}` : "Review"} {staleState.stale ? "(Modified)" : `(Rev ${latestSnap.revision})`}
                  </span>
                ) : (
                  <span className="text-amber-300">Click Run Check to evaluate</span>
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
