import type {
  LofBand,
  PipingNetworkSpec, PipeStressReviewInput,PriorColdMechanicalProjection,PriorColdScheduleReceipt,
  PipingScreeningReport,
} from "@g3d/core-contracts";
import { useState } from "react";
import type {EiPrototypeTool} from "./eiPrototypeControlCatalog";
import {EiPrototypeCoveragePanel} from "./EiPrototypeCoveragePanel";
import { PipeStressReviewPanel } from "./PipeStressReviewPanel";
import { EI_DEMO_NETWORK_META, type EiDemoNetworkId } from "../eiDemoNetworks";
import { formatPipingEntityLabel, formatSegmentDisplay } from "./pipingDisplayUtils";
import {BEAM_BENCHMARKS,buildBeamBenchmarkNetwork,type BeamBenchmarkId} from "./pipeStressBenchmarkCatalog";

const BAND_BADGE: Record<LofBand, string> = {
  low: "bg-emerald-950 text-emerald-300 border-emerald-700/70",
  medium: "bg-amber-950 text-amber-300 border-amber-700/70",
  high: "bg-rose-950 text-rose-200 border-rose-600",
};

export interface PipingBrowserPanelProps {
  network: PipingNetworkSpec;
  report: PipingScreeningReport;
  selectedId: string | null;
  onSelect: (kind: "node" | "segment", id: string) => void;
  onNewBlank: () => void;
  onOpenEiTool?: (tool:EiPrototypeTool)=>void;
  onLoadBenchmark?: (network:PipingNetworkSpec)=>void;
  onLoadDemo: (id: EiDemoNetworkId) => void;
  onTriggerPcfImport: () => void;
  onTriggerEitImport?: () => void;
  onTriggerUxmlImport?: () => void;
  onTriggerJsonImport: () => void;
  onPushToPipeStress?: (review: PipeStressReviewInput) => void;
  onPushPriorToPipeStress?:(p:PriorColdMechanicalProjection,s:PriorColdScheduleReceipt)=>void;
}

export function PipingBrowserPanel(props: PipingBrowserPanelProps) {
  const { network, report, selectedId, onSelect } = props;
  const [reviewOpen, setReviewOpen] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [showBenchmarks,setShowBenchmarks]=useState(false);
  const q = filterText.trim().toLowerCase();

  return (
    <div className="flex flex-1 flex-col overflow-hidden text-xs">
      <div className="space-y-2 border-b border-slate-800 p-2">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">Piping / EI Tree</span>
          <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${BAND_BADGE[report.governingBand]}`}>
            SCREEN MAX {report.maxLof.toFixed(2)} ({report.governingMechanism})
          </span>
        </div>

        <div className="flex flex-wrap gap-1">
          <button type="button" onClick={props.onNewBlank} className="rounded bg-amber-600/90 px-2 py-1 text-[10px] font-semibold text-white hover:bg-amber-500">
            + Blank
          </button>
          {props.onLoadBenchmark&&<button type="button" onClick={()=>setShowBenchmarks(x=>!x)} aria-label="Engineering benchmarks" title="Load validated engineering benchmarks" className="rounded bg-sky-900 px-2 py-1 text-sky-100">✓ Benchmarks</button>}
          <button type="button" onClick={props.onTriggerPcfImport} className="rounded bg-slate-800 px-1.5 py-1 font-mono text-[10px] text-slate-200 hover:bg-slate-700">.PCF</button>
          {props.onTriggerEitImport && (
            <button type="button" onClick={props.onTriggerEitImport} className="rounded bg-amber-900/60 px-1.5 py-1 font-mono text-[10px] text-amber-200 hover:bg-amber-800">.EIT</button>
          )}
          {props.onTriggerUxmlImport && (
            <button type="button" onClick={props.onTriggerUxmlImport} className="rounded bg-cyan-900/60 px-1.5 py-1 font-mono text-[10px] text-cyan-200 hover:bg-cyan-800">.UXML</button>
          )}
          <button type="button" onClick={props.onTriggerJsonImport} className="rounded bg-slate-800 px-1.5 py-1 font-mono text-[10px] text-sky-300 hover:bg-slate-700">.JSON</button>
        </div>

        <EiPrototypeCoveragePanel network={network} onOpen={tool=>{if(tool==="review"){setReviewOpen(true);return;}props.onOpenEiTool?.(tool);}}/>
        {showBenchmarks&&<section aria-label="Engineering benchmark library" className="space-y-1 border border-sky-800 p-2">
          {BEAM_BENCHMARKS.map(b=><button key={b.id} type="button" onClick={()=>{props.onLoadBenchmark?.(buildBeamBenchmarkNetwork(b.id as BeamBenchmarkId));setReviewOpen(true);}} className="block w-full rounded bg-slate-800 p-1 text-left"><strong>{b.id} · {b.title}</strong><br/>Beam FEA · hand reference {b.referenceMpa.toFixed(4)} MPa{b.referenceHz!==null?` · ${b.referenceHz.toFixed(3)} Hz`:""}</button>)}
          <p className="text-slate-400">Validated source controls. Loading never approves or solves a changed model.</p>
        </section>}
        <select
          aria-label="EI piping demo network"
          value=""
          onChange={(e) => { if (e.target.value) props.onLoadDemo(e.target.value as EiDemoNetworkId); }}
          className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-sky-300"
        >
          <option value="" disabled>Load AIV/FIV Demo Network...</option>
          {EI_DEMO_NETWORK_META.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>

        <div className="flex flex-wrap justify-between gap-1 font-mono text-[10px] text-slate-400">
          <span className="text-rose-300">Hi:{report.highRiskCount}</span>
          <span className="text-amber-300">Med:{report.mediumRiskCount}</span>
          <span>Nodes: {network.nodes.length} · Segs: {network.segments.length}</span>
        </div>
        {props.onPushToPipeStress && (
          <button type="button" onClick={() => setReviewOpen(!reviewOpen)} className="w-full rounded bg-orange-700/85 py-1 text-[11px] font-semibold text-white hover:bg-orange-600">
            Export Network → B31.3 Pipe Stress (V1.3)
          </button>
        )}
        <input
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter nodes / lines..."
          className="w-full rounded border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 placeholder:text-slate-600"
        />
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-2">
        {reviewOpen && props.onPushToPipeStress && <PipeStressReviewPanel key={network.id} network={network} onTransfer={props.onPushToPipeStress} onPriorTransfer={props.onPushPriorToPipeStress} onSelect={onSelect} />}
        <section className="space-y-1">
          <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Nodes &amp; Discontinuities</div>
          {network.nodes.map((n) => {
            const r = report.nodeResults[n.id];
            if (!r) return null;
            const displayLabel = formatPipingEntityLabel(n.label, "Node");
            if (q && !displayLabel.toLowerCase().includes(q) && !n.kind.toLowerCase().includes(q)) return null;
            return (
              <button
                key={n.id} type="button" onClick={() => onSelect("node", n.id)}
                className={`flex w-full items-center justify-between rounded px-2 py-1 text-left ${selectedId === n.id ? "bg-sky-600/25 ring-1 ring-sky-500" : "hover:bg-slate-800/80"}`}
              >
                <span className="truncate font-medium text-slate-100" title={n.label}>{displayLabel}</span>
                <span className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] ${BAND_BADGE[r.governingBand]}`}>
                  {r.governingMechanism} {r.governingLof.toFixed(2)}
                </span>
              </button>
            );
          })}
        </section>

        <section className="space-y-1">
          <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Pipe Runs (FIT)</div>
          {network.segments.map((s) => {
            const r = report.segmentResults[s.id];
            if (!r) return null;
            const displayLabel = formatSegmentDisplay(s, network);
            if (q && !displayLabel.toLowerCase().includes(q) && !s.label.toLowerCase().includes(q)) return null;
            return (
              <button
                key={s.id} type="button" onClick={() => onSelect("segment", s.id)}
                className={`flex w-full items-center justify-between rounded px-2 py-1 text-left ${selectedId === s.id ? "bg-sky-600/25 ring-1 ring-sky-500" : "hover:bg-slate-800/80"}`}
              >
                <span className="truncate text-slate-200" title={s.label}>{displayLabel}</span>
                <span className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] ${BAND_BADGE[r.fitBand]}`}>
                  FIT {r.fitLof.toFixed(2)}
                </span>
              </button>
            );
          })}
        </section>
      </div>
    </div>
  );
}
