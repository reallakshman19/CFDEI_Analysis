import type {
  EmpiricalBenchmarkCase,
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  ExternalBenchmarkReport,
  PersistedEmpiricalState,
  PipingNetworkSpec,
} from "@g3d/core-contracts";
import { useRef, useState } from "react";
import { EMPIRICAL_METHODS } from "./empiricalFieldDefs";
import { EmpiricalBenchmarksView } from "./EmpiricalBenchmarksView";
import { ExternalEmpiricalBenchmarksView, type LoadedExternalPack } from "./ExternalEmpiricalBenchmarksView";
import { EmpiricalBrowser } from "./EmpiricalBrowser";
import { EmpiricalMethodCanvas } from "./EmpiricalMethodCanvas";
import { EmpiricalReceiptPanel } from "./EmpiricalReceiptPanel";
import { EmpiricalSvgChart } from "./EmpiricalSvgChart";
import { useEmpiricalPersistence, type EmpiricalHandoffSeed } from "./useEmpiricalPersistence";

export interface EmpiricalWorkspaceProps {
  engine?: EmpiricalCalculatorPort;
  savedState?: PersistedEmpiricalState;
  handoffSeed?: EmpiricalHandoffSeed | null;
  onPersistState: (next: PersistedEmpiricalState) => void;
  onSendNetworkToPiping: (network: PipingNetworkSpec, label: string) => void;
}

export function EmpiricalWorkspace({
  engine,
  savedState,
  handoffSeed,
  onPersistState,
  onSendNetworkToPiping,
}: EmpiricalWorkspaceProps) {
  const empirical = useEmpiricalPersistence(engine, savedState, onPersistState, handoffSeed);
  const [leftWidthPx, setLeftWidthPx] = useState(252);
  const [rightWidthPx, setRightWidthPx] = useState(304);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [importErr, setImportErr] = useState<string | null>(null);
  const [externalPack,setExternalPack] = useState<LoadedExternalPack|null>(null);
  const [externalReport,setExternalReport] = useState<ExternalBenchmarkReport|null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | HTMLSelectElement | null>>({});
  const importRef = useRef<HTMLInputElement | null>(null);

  const active = empirical.state.activeMethod;
  const meta = EMPIRICAL_METHODS.find((m) => m.id === active);
  const currentInputs: EmpiricalFieldMap = active === "benchmarks" ? {} : empirical.state.inputsByMethod[active];
  const currentResult = active === "benchmarks" ? undefined : empirical.resultsByMethod[active];

  const handleFocusField = (key: string) => {
    setFocusedKey(key);
    const el = inputRefs.current[key];
    if (el) {
      el.focus();
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  const transferToPiping = () => {
    const net = empirical.buildPipingNetworkForTransfer();
    onSendNetworkToPiping(net, `From Empirical (${meta?.shortLabel ?? active})`);
  };

  const startResize = (side: "left" | "right", startX: number) => {
    const startW = side === "left" ? leftWidthPx : rightWidthPx;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(200, Math.min(440, side === "left" ? startW + (ev.clientX - startX) : startW - (ev.clientX - startX)));
      if (side === "left") setLeftWidthPx(next); else setRightWidthPx(next);
    };
    const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMove); window.addEventListener("mouseup", onUp);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-950 text-slate-100">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/75 px-3 py-1.5 text-[11px] select-none">
        <div className="flex items-center gap-2 font-mono text-violet-300">
          <span className="font-semibold text-white">EI AVIFF Empirical Workbench</span>
          <span className="text-slate-400">10 Screening Methods · Interactive 2D/3D Blueprints · 35 Frozen Benchmarks</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={empirical.runBatch} className="rounded bg-violet-600 px-2.5 py-1 font-medium text-white hover:bg-violet-500">
            Run Reference Suite
          </button>
          <button type="button" onClick={() => importRef.current?.click()} className="rounded bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700">
            Import .JSON
          </button>
          <button type="button" onClick={empirical.exportHtmlReport} className="rounded bg-slate-800 px-2 py-1 text-emerald-300 hover:bg-slate-700">
            Export .HTML
          </button>
          <button type="button" onClick={empirical.exportJsonReport} className="rounded bg-slate-800 px-2 py-1 text-sky-300 hover:bg-slate-700">
            Export .JSON
          </button>
          {active !== "benchmarks" && (
            <button type="button" onClick={transferToPiping} className="rounded bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-500">
              Send to AIV/FIV Piping →
            </button>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <aside style={{ width: leftWidthPx }} className="flex shrink-0 flex-col border-r border-slate-800 bg-slate-900/85">
          <EmpiricalBrowser
            activeMethod={active}
            resultsByMethod={empirical.resultsByMethod}
            benchmarks={empirical.benchmarks}
            passedCount={empirical.batchReport?.passedCases ?? 0}
            totalCount={empirical.batchReport?.totalCases ?? 0}
            onSelectMethod={(id) => { setFocusedKey(null); empirical.setActiveMethod(id); }}
            onLoadBenchmarkPreset={(c: EmpiricalBenchmarkCase) => empirical.loadBenchmarkCase(c.id)}
            onResetDefaults={empirical.resetAll}
          />
        </aside>

        <div onMouseDown={(e) => startResize("left", e.clientX)} className="w-1 cursor-col-resize bg-slate-900 hover:bg-violet-600/60" />

        <main className="min-w-0 flex-1 overflow-y-auto bg-slate-950/95 p-4 text-xs">
          <div className="mx-auto max-w-5xl">
            {importErr && (
              <div className="mb-3 flex items-center justify-between rounded border border-rose-800 bg-rose-950/50 px-3 py-1.5 text-rose-200">
                <span>{importErr}</span>
                <button type="button" onClick={() => setImportErr(null)} className="text-[10px] underline">Dismiss</button>
              </div>
            )}

            <EmpiricalMethodCanvas
              method={active}
              title={meta?.title ?? "Reference Verification Suite"}
              standardRef={meta?.standardRef ?? "EI AVIFF 2008 Benchmarks"}
              inputs={currentInputs}
              result={currentResult}
              batchReport={empirical.batchReport}
              focusedKey={focusedKey}
              onFocusField={handleFocusField}
              onSendToAivFivApp={active !== "benchmarks" ? transferToPiping : undefined}
            />

            {active === "benchmarks" || !meta ? (
              <>
              <EmpiricalBenchmarksView
                benchmarks={empirical.benchmarks}
                report={empirical.batchReport}
                onRunBatch={empirical.runBatch}
                onLoadCase={empirical.loadBenchmarkCase}
              />
              <ExternalEmpiricalBenchmarksView engine={engine} loaded={externalPack} report={externalReport} onLoaded={setExternalPack} onReport={setExternalReport} onLoadCase={c=>empirical.loadExternalCase(c.methodId,c.inputs)} />
              </>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-violet-400">{meta.standardRef}</div>
                    <h2 className="text-base font-semibold text-white">{meta.title}</h2>
                    <p className="mt-0.5 text-[11px] text-slate-400">{meta.description}</p>
                  </div>
                  {active === "fit" && (
                    <div className="flex gap-1 rounded border border-slate-700 bg-slate-900 p-0.5 text-[11px]">
                      {(["SI", "US"] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => empirical.convertFitUnits(u)}
                          className={`rounded px-2 py-0.5 font-mono ${currentInputs.units === u || (!currentInputs.units && u === "SI") ? "bg-violet-600 text-white" : "text-slate-400 hover:text-slate-200"}`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {meta.fields.map((f) => {
                    const rawVal = currentInputs[f.key];
                    const isFocused = focusedKey === f.key;
                    const cardCls = `flex rounded border px-2.5 py-1.5 ${
                      isFocused ? "border-violet-500 bg-violet-950/30 ring-1 ring-violet-500/40" : "border-slate-800 bg-slate-900/70"
                    }`;
                    if (f.type === "boolean") {
                      return (
                        <label key={f.key} className={`${cardCls} items-center justify-between`}>
                          <span className="text-[11px] text-slate-300">{f.label}</span>
                          <input
                            ref={(el) => { inputRefs.current[f.key] = el; }}
                            type="checkbox"
                            checked={Boolean(rawVal)}
                            onFocus={() => setFocusedKey(f.key)}
                            onChange={(e) => empirical.updateField(active, f.key, e.target.checked)}
                            className="h-3.5 w-3.5 accent-violet-500"
                          />
                        </label>
                      );
                    }
                    if (f.type === "select" && f.options) {
                      return (
                        <label key={f.key} className={`${cardCls} flex-col gap-1`}>
                          <span className="text-[10px] font-medium text-slate-400">{f.label}</span>
                          <select
                            ref={(el) => { inputRefs.current[f.key] = el; }}
                            value={String(rawVal ?? f.options[0])}
                            onFocus={() => setFocusedKey(f.key)}
                            onChange={(e) => {
                              if (active === "fit" && f.key === "units") empirical.convertFitUnits(e.target.value as "SI" | "US");
                              else empirical.updateField(active, f.key, e.target.value);
                            }}
                            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-100"
                          >
                            {f.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        </label>
                      );
                    }
                    return (
                      <label key={f.key} className={`${cardCls} flex-col gap-1`}>
                        <span className="text-[10px] font-medium text-slate-400">{f.label}</span>
                        <input
                          ref={(el) => { inputRefs.current[f.key] = el; }}
                          type={f.type}
                          step={f.step ?? "any"}
                          value={rawVal === undefined ? "" : String(rawVal)}
                          onFocus={() => setFocusedKey(f.key)}
                          onChange={(e) => {
                            const val = e.target.value;
                            empirical.updateField(active, f.key, f.type === "text" ? val : val === "" ? "" : Number(val));
                          }}
                          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-100 focus:border-violet-500 focus:outline-none"
                        />
                      </label>
                    );
                  })}
                </div>

                {currentResult?.series?.map((s, idx) => <EmpiricalSvgChart key={idx} series={s} />)}
              </>
            )}
          </div>
        </main>

        <div onMouseDown={(e) => startResize("right", e.clientX)} className="w-1 cursor-col-resize bg-slate-900 hover:bg-violet-600/60" />

        <aside style={{ width: rightWidthPx }} className="flex shrink-0 flex-col border-l border-slate-800 bg-slate-900/85">
          <EmpiricalReceiptPanel
            activeMethod={active}
            result={currentResult}
            onExportHtml={empirical.exportHtmlReport}
            onExportJson={empirical.exportJsonReport}
            onSendToAivFiv={active !== "benchmarks" ? transferToPiping : undefined}
          />
        </aside>
      </div>

      <input
        ref={importRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            void f.text().then((txt) => {
              try { empirical.importJsonText(txt); setImportErr(null); }
              catch (err) { setImportErr(err instanceof Error ? err.message : "Invalid JSON"); }
            });
          }
          e.target.value = "";
        }}
      />
    </div>
  );
}

export default EmpiricalWorkspace;
