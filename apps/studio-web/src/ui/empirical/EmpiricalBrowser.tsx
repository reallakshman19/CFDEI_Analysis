import type {
  EmpiricalBenchmarkCase,
  EmpiricalMethodId,
  EmpiricalResult,
} from "@g3d/core-contracts";
import { EMPIRICAL_METHODS } from "./empiricalFieldDefs";

export interface EmpiricalBrowserProps {
  activeMethod: EmpiricalMethodId;
  resultsByMethod: Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalResult>>;
  benchmarks: EmpiricalBenchmarkCase[];
  passedCount: number;
  totalCount: number;
  onSelectMethod: (id: EmpiricalMethodId) => void;
  onLoadBenchmarkPreset: (c: EmpiricalBenchmarkCase) => void;
  onResetDefaults: () => void;
}

function badgeClass(res?: EmpiricalResult): string {
  if (!res) return "bg-slate-800 text-slate-400";
  if (res.domainStatus === "input_error" || res.domainStatus === "out_of_domain") {
    return "bg-rose-950/80 text-rose-300";
  }
  if (res.band === "VERY_HIGH" || res.band === "HIGH") return "bg-rose-950/80 text-rose-300";
  if (res.band === "MEDIUM" || res.domainStatus === "review_required") return "bg-amber-950/80 text-amber-300";
  return "bg-emerald-950/80 text-emerald-300";
}

function badgeText(res?: EmpiricalResult): string {
  if (!res) return "--";
  if (res.domainStatus === "out_of_domain") return "OOD";
  if (res.domainStatus === "input_error") return "ERR";
  if (res.lof !== null) return res.lof.toFixed(2);
  if (res.values.verdict) return String(res.values.verdict).slice(0, 4);
  if (res.values.characteristic_h !== undefined && typeof res.values.characteristic_h === "number") {
    return `h=${res.values.characteristic_h.toFixed(2)}`;
  }
  return res.domainStatus === "review_required" ? "REV" : "OK";
}

export function EmpiricalBrowser(props: EmpiricalBrowserProps) {
  const activeBenchmarks = props.benchmarks.filter((b) => b.methodId === props.activeMethod);

  return (
    <div className="flex flex-1 flex-col overflow-hidden text-xs">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
        <span className="font-semibold uppercase tracking-wider text-violet-300">Empirical Methods</span>
        <button
          type="button"
          onClick={props.onResetDefaults}
          className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
        >
          Reset
        </button>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-1.5">
        {EMPIRICAL_METHODS.map((m) => {
          const res = props.resultsByMethod[m.id];
          const selected = props.activeMethod === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => props.onSelectMethod(m.id)}
              className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left transition-colors ${
                selected ? "bg-violet-700/35 text-white ring-1 ring-violet-500/60" : "text-slate-300 hover:bg-slate-800/70"
              }`}
            >
              <span className="truncate font-medium">{m.shortLabel}</span>
              <span className={`ml-1 shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] ${badgeClass(res)}`}>
                {badgeText(res)}
              </span>
            </button>
          );
        })}

        <div className="my-2 border-t border-slate-800 pt-2">
          <button
            type="button"
            onClick={() => props.onSelectMethod("benchmarks")}
            className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left transition-colors ${
              props.activeMethod === "benchmarks"
                ? "bg-violet-700/35 text-white ring-1 ring-violet-500/60"
                : "text-slate-300 hover:bg-slate-800/70"
            }`}
          >
            <span className="truncate font-medium">Reference Suite</span>
            <span className="ml-1 shrink-0 rounded bg-indigo-950 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
              {props.totalCount > 0 ? `${props.passedCount}/${props.totalCount}` : `${props.benchmarks.length}`}
            </span>
          </button>
        </div>

        {activeBenchmarks.length > 0 && (
          <div className="mt-2 rounded border border-slate-800 bg-slate-950/70 p-2">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Frozen Reference Presets
            </div>
            <select
              aria-label="Load reference preset"
              defaultValue=""
              onChange={(e) => {
                const match = activeBenchmarks.find((b) => b.id === e.target.value);
                if (match) props.onLoadBenchmarkPreset(match);
                e.target.value = "";
              }}
              className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px] text-violet-200"
            >
              <option value="" disabled>Load preset into inputs...</option>
              {activeBenchmarks.map((b) => (
                <option key={b.id} value={b.id}>{b.id} — {b.label}</option>
              ))}
            </select>
          </div>
        )}
      </div>
    </div>
  );
}
