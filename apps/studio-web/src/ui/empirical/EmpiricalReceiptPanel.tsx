import type { EmpiricalMethodId, EmpiricalResult } from "@g3d/core-contracts";

export interface EmpiricalReceiptPanelProps {
  activeMethod: EmpiricalMethodId;
  result?: EmpiricalResult;
  onExportHtml: () => void;
  onExportJson: () => void;
  onSendToAivFiv?: () => void;
}

function formatVal(v: number | string | null): string {
  if (v === null) return "null (withheld)";
  if (typeof v === "string") return v;
  if (Math.abs(v) === 0) return "0";
  if (Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3) return v.toExponential(4);
  return Number(v.toPrecision(6)).toString();
}

export function EmpiricalReceiptPanel(props: EmpiricalReceiptPanelProps) {
  const res = props.result;
  const entries = res ? Object.entries(res.values) : [];

  return (
    <div className="flex flex-1 flex-col overflow-hidden text-xs">
      <div className="border-b border-slate-800 px-3 py-2">
        <div className="font-semibold uppercase tracking-wider text-violet-300">Audit Receipt</div>
        <div className="mt-0.5 text-[10px] text-slate-400">
          Authoritative EI/ASME Empirical App (retained in browser &amp; .JSON)
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {props.activeMethod === "benchmarks" ? (
          <div className="rounded border border-slate-800 bg-slate-950/70 p-2.5 text-[11px] text-slate-300">
            Verify all 35 frozen EI AVIFF 2008 FIT, FIP, TW, AIV, Cavitation, Transient, and SBC regression controls. Click <strong>Load</strong> on any row to inspect its 2D/3D schematic.
          </div>
        ) : res ? (
          <>
            <div className="flex items-center justify-between rounded border border-slate-800 bg-slate-950 px-2.5 py-2">
              <div>
                <div className="text-[10px] uppercase text-slate-400">Domain / Band</div>
                <div className="font-mono text-xs font-semibold text-white">
                  {res.domainStatus} · {res.band}
                </div>
              </div>
              {res.lof !== null && (
                <div className="text-right">
                  <div className="text-[10px] text-slate-400">LOF</div>
                  <div className="font-mono text-sm font-bold text-violet-300">{res.lof.toFixed(3)}</div>
                </div>
              )}
            </div>

            {res.errorMessage && (
              <div className="rounded border border-rose-800/70 bg-rose-950/40 p-2 text-[11px] text-rose-200">
                {res.errorMessage}
              </div>
            )}

            <div className="rounded border border-slate-800 bg-slate-950/80">
              <div className="border-b border-slate-800 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Computed Quantities ({entries.length})
              </div>
              <div className="divide-y divide-slate-900 font-mono text-[11px]">
                {entries.map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-2 px-2.5 py-1">
                    <span className="truncate text-slate-400">{k}</span>
                    <span className={v === null ? "text-slate-500" : "text-slate-100"}>{formatVal(v)}</span>
                  </div>
                ))}
              </div>
            </div>

            {res.warnings.length > 0 && (
              <div className="space-y-1 rounded border border-amber-900/50 bg-amber-950/25 p-2 text-[11px] text-amber-200">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-400">
                  Applicability &amp; Method Notes
                </div>
                {res.warnings.map((w, idx) => (
                  <p key={idx} className="leading-snug">{w}</p>
                ))}
              </div>
            )}
          </>
        ) : null}

        {props.onSendToAivFiv && (
          <div className="space-y-1.5 border-t border-slate-800 pt-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Workflow Handoff
            </div>
            <button type="button" onClick={props.onSendToAivFiv} className="w-full rounded bg-amber-700/90 px-2.5 py-1.5 text-left font-medium text-white hover:bg-amber-600">
              Open Component in Piping (EI) →
            </button>
          </div>
        )}

        <div className="flex gap-1.5 border-t border-slate-800 pt-2">
          <button type="button" onClick={props.onExportHtml} className="flex-1 rounded bg-slate-800 px-2 py-1.5 font-medium text-emerald-300 hover:bg-slate-700">
            Export .HTML Note
          </button>
          <button type="button" onClick={props.onExportJson} className="flex-1 rounded bg-slate-800 px-2 py-1.5 font-medium text-sky-300 hover:bg-slate-700">
            Export .JSON
          </button>
        </div>
      </div>
    </div>
  );
}
