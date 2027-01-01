import { computeInputDigest } from "./empiricalModelBridge";
import { ShearEvidence } from "./ShearEvidence";
import type {
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  EmpiricalFieldProvenance,
  EmpiricalSignedSnapshot,
  EmpiricalWorkspaceTabId,
} from "@g3d/core-contracts";
import { WORKSPACE_CATALOG } from "./empiricalWorkspaceCatalog";
import { ProvenanceBadge } from "./parametric2dCore";

type MethodKey = Exclude<EmpiricalWorkspaceTabId, "benchmarks">;

export interface EmpiricalSubtabViewsProps {
  tab: MethodKey;
  inputs: EmpiricalFieldMap;
  provenance: Record<string, EmpiricalFieldProvenance>;
  snapshots: EmpiricalSignedSnapshot[];
  staleState: { stale: boolean; reason: string };
  linked: boolean;
  linkedModelName?: string | null;
  engine?: EmpiricalCalculatorPort;
  onEvidence:(csv:string)=>void;
  onRunCalculation: () => void;
  onLoadReferenceInputs: (inputs: EmpiricalFieldMap, label: string) => void;
  onOpenDetailedTool?: (modal: string, focus?: string) => void;
  onExportJson: () => void;
  onExportMarkdown: () => void;
}

export function EmpiricalSubtabViews(p: EmpiricalSubtabViewsProps) {
  const meta = WORKSPACE_CATALOG[p.tab];
  const latest = p.snapshots[0] ?? null;
  const res = latest?.result ?? null;
  const needsReview = p.staleState.stale || !res || res.domainStatus !== "in_domain" || res.band === "UNASSESSED";
  const matchingBenchmarks = meta.isCoreEmpirical && p.engine
    ? p.engine.listBenchmarks().filter((b) => b.methodId === p.tab)
    : [];

  return (
    <div className="space-y-4 overflow-y-auto p-3 text-xs">
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 ${needsReview ? "border-amber-600/80 bg-amber-950/40 text-amber-100" : "border-sky-700/80 bg-sky-950/35 text-sky-100"}`}>
        <div>
          <div className="flex items-center gap-2 font-semibold">
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${needsReview ? "bg-amber-600 text-slate-950" : "bg-sky-700 text-white"}`}>
              {p.staleState.stale ? "MODIFIED — RECALCULATE" : res?.domainStatus==="in_domain" ? `IN METHOD DOMAIN · ${res.band}` : "REVIEW NEEDED"}
            </span>
            <span>{meta.label}</span>
          </div>
          <div className="mt-0.5 text-[11px] opacity-90">
            Standard: <span className="font-mono">{meta.standardRef} ({meta.edition})</span> · {p.staleState.reason}
            {p.linked ? ` · Linked to ${p.linkedModelName ?? "3D Model"}` : " · Standalone Draft"}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" data-testid="run-calc-btn" onClick={p.onRunCalculation} className="rounded bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500">
            Run Check
          </button>
          <button type="button" onClick={p.onExportMarkdown} className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] hover:bg-slate-800">
            Export Receipt (.md)
          </button>
          <button type="button" onClick={p.onExportJson} className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] hover:bg-slate-800">
            Export JSON
          </button>
        </div>
      </div>

      {p.tab==="bs7608_fatigue"&&<ShearEvidence csv={String(p.inputs.signed_evidence_csv??"")} onChange={p.onEvidence}/>}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="rounded border border-slate-800 bg-slate-900/60 p-3 space-y-2 lg:col-span-7">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-200">
              Evaluated Quantities {p.staleState.stale && res ? "(HISTORICAL — STALE)" : ""}
            </span>
            {res && (
              <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                Domain: {res.domainStatus} · Band: {res.band} · LOF: {res.lof !== null ? res.lof.toFixed(4) : "HELD"}
              </span>
            )}
          </div>

          {!res ? (
            <div className="rounded border border-slate-800 bg-slate-950/70 p-3 text-slate-400">
              No calculation snapshot recorded yet. Verify inputs and click <strong>Run Calculation</strong>.
            </div>
          ) : (
            <>
              {res.warnings.length > 0 && (
                <ul className="space-y-1 rounded border border-amber-800/70 bg-amber-950/30 p-2 text-[11px] text-amber-200">
                  {res.warnings.map((w, idx) => <li key={idx}>• {w}</li>)}
                </ul>
              )}
              <div className="max-h-64 overflow-y-auto rounded border border-slate-800 bg-slate-950/60">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="sticky top-0 bg-slate-900 text-slate-400">
                    <tr><th className="px-2 py-1">Quantity</th><th className="px-2 py-1 text-right">Observed Value</th></tr>
                  </thead>
                  <tbody>
                    {Object.entries(res.values).map(([k, v]) => (
                      <tr key={k} className="border-t border-slate-800/70">
                        <td className="px-2 py-1 text-slate-300">{k}</td>
                        <td className="px-2 py-1 text-right text-sky-200">
                          {v === null ? "null (HELD)" : typeof v === "number" ? (Math.abs(v) > 1e5 || (Math.abs(v) > 0 && Math.abs(v) < 1e-3) ? v.toExponential(4) : Number(v.toFixed(5))) : String(v)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="rounded border border-slate-800 bg-slate-900/60 p-3 space-y-2 lg:col-span-5">
          <div className="font-semibold text-slate-200">Input Provenance &amp; Completeness</div>
          <div className="max-h-72 overflow-y-auto rounded border border-slate-800 bg-slate-950/60">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 bg-slate-900 text-slate-400">
                <tr><th className="px-2 py-1">Field</th><th className="px-2 py-1">Value</th><th className="px-2 py-1">Source</th></tr>
              </thead>
              <tbody>
                {Object.entries(p.inputs).filter(([k])=>k!=="signed_evidence_csv").map(([k, v]) => (
                  <tr key={k} className="border-t border-slate-800/70">
                    <td className="px-2 py-1 font-mono text-slate-300">{k}</td>
                    <td className="px-2 py-1 font-mono text-slate-100">{v === undefined || v === "" ? "—" : String(v)}</td>
                    <td className="px-2 py-1"><ProvenanceBadge entry={p.provenance[k]} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="rounded border border-sky-900/60 bg-slate-900/70 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-sky-300">
            Screening vs Detailed Analysis ({meta.screeningTier})
          </span>
          <span className="text-[10px] text-amber-300">
            Detailed tools open separately. Check their project inputs before solving.
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {meta.detailedTools.map((tool) => (
            <div key={`${tool.modal}_${tool.focus ?? ""}`} className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/80 p-2">
              <div>
                <div className="font-medium text-slate-100">{tool.label}</div>
                <div className="text-[10px] text-slate-400">{tool.evidenceLimit}</div>
              </div>
              {p.onOpenDetailedTool && (
                <button
                  type="button"
                  data-testid={"detail-"+(tool.focus??tool.modal)} onClick={() => p.onOpenDetailedTool?.(tool.modal, tool.focus)}
                  className="shrink-0 rounded bg-indigo-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-600"
                >
                  Open Detailed
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {matchingBenchmarks.length > 0 && (
        <div className="rounded border border-slate-800 bg-slate-900/60 p-3 space-y-2">
          <div className="font-semibold text-slate-200">
            Method Reference Cases ({matchingBenchmarks.length}) — Expected vs Observed
          </div>
          <div className="max-h-56 overflow-y-auto rounded border border-slate-800 bg-slate-950/60">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 bg-slate-900 text-slate-400">
                <tr>
                  <th className="px-2 py-1">Case ID</th>
                  <th className="px-2 py-1">Source / Locator</th>
                  <th className="px-2 py-1">Stored · published · current</th>
                  <th className="px-2 py-1">Action</th>
                </tr>
              </thead>
              <tbody>
                {matchingBenchmarks.map((b) => (
                  <tr key={b.id} className="border-t border-slate-800/70">
                    <td className="px-2 py-1 font-mono text-sky-300">{b.id}</td>
                    <td className="px-2 py-1 text-slate-300">{b.label} <span className="text-slate-500">({b.locator ?? b.source})</span></td>
                    <td className="px-2 py-1 font-mono text-emerald-300">
                      {Object.entries(b.expected).map(([k,v])=>{
                        const matches=computeInputDigest(p.tab,p.inputs)===computeInputDigest(p.tab,b.inputs);
                        const value=matches&&!p.staleState.stale&&res?res.values[k]:undefined;
                        const diff=typeof v==="number"&&v!==0&&typeof value==="number"?100*(value-v)/Math.abs(v):null;
                        return <div key={k}>{k} · {v??"held"} · {b.published?.[k]??"—"} · {value===undefined?"—":value??"held"}
                          {diff!==null?` (${diff.toPrecision(3)}%)`:""}</div>;
                      })}
                    </td>
                    <td className="px-2 py-1">
                      <button
                        type="button"
                        onClick={() => p.onLoadReferenceInputs(b.inputs, `${b.id} Copy`)}
                        className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] hover:bg-slate-700"
                      >
                        Copy into Editor
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {p.snapshots.length > 0 && (
        <details className="rounded border border-slate-800 bg-slate-900/50 p-2.5">
          <summary className="cursor-pointer font-semibold text-slate-300">
            Dated Calculation History ({p.snapshots.length} revision(s))
          </summary>
          <div className="mt-2 space-y-1 font-mono text-[10px]">
            {p.snapshots.map((s) => (
              <div key={`${s.revision}_${s.evaluatedAtIso}`} className="flex flex-wrap items-center justify-between border-t border-slate-800/60 pt-1 text-slate-300">
                <span>Rev {s.revision} · {s.evaluatedAtIso}</span>
                <span>{s.result.domainStatus} · {s.result.band} · LOF={s.result.lof !== null ? s.result.lof.toFixed(4) : "HELD"}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
