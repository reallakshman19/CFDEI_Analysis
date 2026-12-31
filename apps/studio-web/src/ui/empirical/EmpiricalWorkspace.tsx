import { useMemo, useState } from "react";
import type {
  EmpiricalCalculatorPort,
  EmpiricalMethodId,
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
import { formatDimValue, PARAM_BOUNDS, ProvenanceBadge } from "./parametric2dCore";
import { useEmpiricalPersistence, type EmpiricalHandoffSeed } from "./useEmpiricalPersistence";

export type SubtabViewMode = "2d" | "split" | "3d" | "results" | "templates";

export interface EmpiricalWorkspaceProps {
  engine?: EmpiricalCalculatorPort;
  savedState?: PersistedEmpiricalState;
  handoffSeed?: EmpiricalHandoffSeed | null;
  onPersistState?: (state: PersistedEmpiricalState) => void;
  onSendNetworkToPiping?: (net: PipingNetworkSpec, label: string) => void;
  linkedNetwork?: PipingNetworkSpec | null;
  linkedRevision?: number;
  asmeMaterialId?: string;
  designTempC?: number;
  unitSystem?: EngineeringUnitSystem;
  onSyncEditsToPiping?: (net: PipingNetworkSpec, label: string) => void;
  onOpenDetailedTool?: (modal: string, focus?: string) => void;
}

export function EmpiricalWorkspace({
  engine, savedState, handoffSeed, onPersistState, onSendNetworkToPiping,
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

  const preview3d = useMemo(() => {
    if (!method) return null;
    return buildEmpirical3dPreview(method, curInputs, latestSnap?.result);
  }, [method, curInputs, latestSnap]);

  const staleByTab = useMemo(() => {
    const map: Partial<Record<Exclude<typeof p.activeTab, "benchmarks">, boolean>> = {};
    for (const k of Object.keys(WORKSPACE_CATALOG) as Array<Exclude<typeof p.activeTab, "benchmarks">>) {
      map[k] = p.getTabStaleState(k).stale;
    }
    return map;
  }, [p]);

  const handleLinkToggle = () => {
    if (!method) return;
    if (curLinked) {
      p.detachTabFromModel(method);
      setStatusBanner(`Detached ${meta?.shortLabel} from 3D model (keeping current parameters as editable user copy).`);
    } else {
      const msg = p.syncTabFromModel(method, true);
      setStatusBanner(`Linked & synced ${meta?.shortLabel} <- ${msg}. Run Calculation to refresh signed result.`);
    }
  };

  const handlePushToModel = () => {
    if (!method) return;
    if (linkedNetwork && onSyncEditsToPiping) {
      const updated = syncPreviewIntoPipingNetwork(linkedNetwork, method, curInputs);
      onSyncEditsToPiping(updated, `Synced ${meta?.shortLabel} geometry into 3D Model`);
      setStatusBanner(`Updated linked 3D Piping Model (${updated.name}).`);
    } else if (preview3d && onSendNetworkToPiping) {
      onSendNetworkToPiping(preview3d.network, `Preview ${meta?.shortLabel} in 3D Piping`);
    }
  };

  const activeTpl = method ? p.templates.find((t) => t.id === p.activeTemplateByTab[method]) : undefined;
  const hist = method ? p.historyByTab[method] : undefined;

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-slate-950 text-slate-100">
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
              p.setActiveTab(found.methodId);
              for (const [k, v] of Object.entries(found.inputs)) {
                if (v !== undefined) p.updateField(found.methodId, k, v, false);
              }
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
                  <span className="rounded border border-sky-800 bg-sky-950/60 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                    {meta.standardRef} ({meta.edition})
                  </span>
                  <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${staleState.stale ? "bg-amber-600 text-slate-950" : "bg-emerald-700 text-white"}`}>
                    {staleState.stale ? "STALE" : `SIGNED Rev ${latestSnap?.revision}`}
                  </span>
                </div>
                {statusBanner && <div className="mt-0.5 text-[11px] text-sky-300">{statusBanner}</div>}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="link-model-btn"
                  onClick={handleLinkToggle}
                  className={`rounded border px-2 py-1 text-[11px] font-medium ${curLinked ? "border-emerald-600 bg-emerald-950/70 text-emerald-200" : "border-slate-700 bg-slate-800 text-slate-200"}`}
                >
                  {curLinked ? `Linked Rev ${linkedRevision ?? 0} (Detach)` : "Link to 3D Model"}
                </button>
                {curLinked && (
                  <button type="button" onClick={() => { setStatusBanner(p.syncTabFromModel(method, true)); }} className="rounded border border-emerald-700 bg-slate-900 px-2 py-1 text-[11px] text-emerald-300">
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
                <button type="button" data-testid="push-3d-btn" onClick={handlePushToModel} className="rounded border border-amber-700 bg-amber-950/60 px-2 py-1 text-[11px] text-amber-200">
                  {linkedNetwork && onSyncEditsToPiping ? "Push Geometry -> 3D" : "Send to 3D Piping"}
                </button>
                <button type="button" data-testid="run-calc-header-btn" onClick={() => { const s = p.runTabCalculation(method); setStatusBanner(`Signed Rev ${s.revision}: ${s.result.band} (LOF=${s.result.lof ?? "HELD"})`); }} className="rounded bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-500">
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

            <div className="flex min-h-0 flex-1 overflow-hidden">
              {(subtab === "2d" || subtab === "split") && (
                <div className={`min-h-0 overflow-hidden ${subtab === "split" ? "w-1/2 border-r border-slate-800" : "flex-1"}`}>
                  <EmpiricalMethodCanvas
                    method={method}
                    inputs={curInputs}
                    provenance={curProv}
                    canUndo={Boolean(hist?.past.length)}
                    canRedo={Boolean(hist?.future.length)}
                    onUndo={() => p.undoTab(method)}
                    onRedo={() => p.redoTab(method)}
                    onBeginGesture={() => {}}
                    onDragChange={(patch) => p.applyDragPatch(method, patch)}
                    onCommitGesture={(before, after) => p.commitDragGesture(method, before, after)}
                    onCommitField={(key, val) => p.updateField(method, key, val, true)}
                  />
                </div>
              )}

              {(subtab === "3d" || subtab === "split") && preview3d && (
                <div className={`relative min-h-0 overflow-hidden ${subtab === "split" ? "w-1/2" : "flex-1"}`}>
                  <Empirical3dCanvas network={preview3d.network} report={preview3d.report} />
                  <div className="pointer-events-none absolute left-2 top-2 rounded border border-slate-700/80 bg-slate-950/85 px-2 py-1 text-[10px] text-slate-200">
                    3D Live Sync · {preview3d.network.name} ({preview3d.network.segments.length} seg)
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
                    onRunCalculation={() => { p.runTabCalculation(method); }}
                    onLoadReferenceInputs={(refInputs, label) => {
                      p.saveTemplate(method, label);
                      for (const [k, v] of Object.entries(refInputs)) {
                        if (v !== undefined) p.updateField(method, k, v, false);
                      }
                      setStatusBanner(`Copied ${label} into editable draft — Run Calculation to evaluate.`);
                    }}
                    onOpenDetailedTool={onOpenDetailedTool}
                    onExportJson={() => {
                      const digest = computeInputDigest(method, curInputs, curLinked ? linkedNetwork?.id : null, curLinked ? linkedRevision : null);
                      exportEmpiricalJsonFile({ version: 1, activeMethod: meta.isCoreEmpirical ? method as Exclude<EmpiricalMethodId, "benchmarks"> : "fit", inputsByMethod: p.inputsByTab as any, updatedIso: new Date().toISOString() }, { stale: staleState.stale, staleReason: staleState.reason, revision: latestSnap?.revision ?? 0, digest });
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
                    onImportJson={(raw, fn) => { const r = p.importJsonPayload(raw, fn); setStatusBanner(r.summary); }}
                    onExportActive={() => activeTpl && exportTemplateJsonFile(activeTpl, staleState.stale, staleState.reason)}
                    onExportLibrary={() => { const blob = new Blob([p.exportLibraryJson()], { type: "application/json" }); const u = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = u; a.download = "cfdei_templates_library.json"; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }}
                    onChangeField={(k, v) => p.updateField(method, k, v, true)}
                    onResetOverride={curLinked ? (k) => { p.syncTabFromModel(method, false); setStatusBanner(`Reset overrides for ${k} back to linked model.`); } : undefined}
                  />
                </div>
              )}
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900/70 px-3 py-1 text-[11px] font-mono">
              <div className="flex flex-wrap items-center gap-3 text-slate-300">
                {meta.requiredKeys.slice(0, 4).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    <span className="text-slate-400">{k}:</span>
                    <span>{typeof curInputs[k] === "number" ? formatDimValue(Number(curInputs[k]), PARAM_BOUNDS[k]?.unit ?? "") : String(curInputs[k] ?? "—")}</span>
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
