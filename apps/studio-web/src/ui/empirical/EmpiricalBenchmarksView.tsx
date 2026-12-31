import type { EmpiricalBenchmarkCase, EmpiricalBenchmarkReport } from "@g3d/core-contracts";
import { useState } from "react";

export interface EmpiricalBenchmarksViewProps {
  benchmarks: EmpiricalBenchmarkCase[];
  report: EmpiricalBenchmarkReport | null;
  onRunBatch: () => void;
  onLoadCase: (benchmarkId: string) => void;
}

export function EmpiricalBenchmarksView(props: EmpiricalBenchmarksViewProps) {
  const [filter, setFilter] = useState<"ALL" | "FIT" | "FIP_EI" | "TW_EI" | "EXT">("ALL");

  const rows = props.report?.rows ?? [];
  const filteredRows = rows.filter((r) => {
    if (filter === "ALL") return true;
    if (filter === "EXT") return ["AIV", "CAV_FLASH", "TRANS", "SBC"].includes(r.method);
    return r.method === filter;
  });

  return (
    <div className="flex flex-col overflow-hidden text-xs">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div>
          <h2 className="text-sm font-semibold text-white">EI AVIFF Reference Verification Suite</h2>
          <p className="text-[11px] text-slate-400">
            26 Frozen CFDEI FIT/FIP/TW Benchmarks + 9 EI Appendix D &amp; Analytical Controls ({props.benchmarks.length} total).
          </p>
        </div>
        <button
          type="button"
          onClick={props.onRunBatch}
          className="rounded bg-violet-600 px-3 py-1.5 font-semibold text-white hover:bg-violet-500"
        >
          Run Reference Suite ({props.benchmarks.length})
        </button>
      </div>

      {props.report && (
        <div className="mb-3 grid grid-cols-3 gap-2 font-mono text-[11px]">
          <div className="rounded border border-slate-800 bg-slate-900/80 px-3 py-2">
            <span className="text-slate-400">Total Cases:</span>{" "}
            <span className="font-semibold text-white">{props.report.totalCases}</span>
          </div>
          <div className="rounded border border-emerald-900/60 bg-emerald-950/30 px-3 py-2">
            <span className="text-emerald-300">Passed:</span>{" "}
            <span className="font-semibold text-emerald-200">{props.report.passedCases}</span>
          </div>
          <div className="rounded border border-slate-800 bg-slate-900/80 px-3 py-2">
            <span className="text-slate-400">Failed:</span>{" "}
            <span className={props.report.failedCases > 0 ? "font-semibold text-rose-400" : "font-semibold text-emerald-300"}>
              {props.report.failedCases}
            </span>
          </div>
        </div>
      )}

      <div className="mb-2 flex gap-1.5 text-[11px]">
        {(["ALL", "FIT", "FIP_EI", "TW_EI", "EXT"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded px-2 py-0.5 ${filter === f ? "bg-violet-700 text-white" : "bg-slate-900 text-slate-400 hover:bg-slate-800"}`}
          >
            {f === "EXT" ? "AIV / CAV / TRANS / SBC" : f}
          </button>
        ))}
      </div>

      <div className="max-h-[340px] overflow-auto rounded border border-slate-800 bg-slate-950">
        <table className="w-full border-collapse text-left font-mono text-[11px]">
          <thead className="sticky top-0 bg-slate-900 text-[10px] uppercase text-slate-400">
            <tr>
              <th className="border-b border-slate-800 px-2 py-1.5">Case ID</th>
              <th className="border-b border-slate-800 px-2 py-1.5">Method</th>
              <th className="border-b border-slate-800 px-2 py-1.5">Primary Metric</th>
              <th className="border-b border-slate-800 px-2 py-1.5 text-right">Expected</th>
              <th className="border-b border-slate-800 px-2 py-1.5 text-right">Actual</th>
              <th className="border-b border-slate-800 px-2 py-1.5 text-right">Err %</th>
              <th className="border-b border-slate-800 px-2 py-1.5 text-center">Status</th>
              <th className="border-b border-slate-800 px-2 py-1.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((r) => (
              <tr key={r.id} className="border-b border-slate-900 hover:bg-slate-900/50">
                <td className="px-2 py-1 text-slate-200">{r.id}</td>
                <td className="px-2 py-1 text-violet-300">{r.method}</td>
                <td className="px-2 py-1 text-slate-400">{r.metric}</td>
                <td className="px-2 py-1 text-right text-slate-300">
                  {typeof r.expected === "number" ? r.expected.toPrecision(6) : String(r.expected)}
                </td>
                <td className="px-2 py-1 text-right text-white">
                  {typeof r.actual === "number" ? r.actual.toPrecision(6) : String(r.actual ?? "—")}
                </td>
                <td className="px-2 py-1 text-right text-slate-400">
                  {r.relErrorPct !== null ? `${r.relErrorPct.toExponential(1)}%` : "0%"}
                </td>
                <td className="px-2 py-1 text-center">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] ${r.passed ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                    {r.status}
                  </span>
                </td>
                <td className="px-2 py-1 text-right">
                  <button
                    type="button"
                    onClick={() => props.onLoadCase(r.id)}
                    className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-sky-300 hover:bg-slate-700"
                  >
                    Load
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
