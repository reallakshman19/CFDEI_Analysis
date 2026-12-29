import type {
  EitLineBenchmarkCase,
  EitProjectData,
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  EmpiricalMethodId,
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingScreeningPort,
  PipingScreeningReport,
  PipingSegmentSpec,
} from "@g3d/core-contracts";
import { useMemo, useRef, useState } from "react";
import { buildEmpiricalHandoffPayload, type PreferredEmpiricalHandoff } from "./aivFivNetworkOps";

export interface EitBenchmarkTabProps {
  eitProject: EitProjectData | null;
  network: PipingNetworkSpec;
  report: PipingScreeningReport;
  empiricalEngine?: EmpiricalCalculatorPort;
  pipingEngine?: PipingScreeningPort;
  onTriggerEitImport: () => void;
  onLoadEitBaseline?: (proj: EitProjectData) => void;
  onApplyEitNetwork?: (net: PipingNetworkSpec) => void;
  onInspectEmpirical?: (method: Exclude<EmpiricalMethodId, "benchmarks">, inputs: EmpiricalFieldMap) => void;
}

interface EmpComparisonRow {
  rid: string;
  label: string;
  module: string;
  methodId: Exclude<EmpiricalMethodId, "benchmarks">;
  metric: string;
  refVal: number;
  actualVal: number | null;
  uiActualVal: number | null;
  networkActualVal: number | null;
  errPct: number | null;
  absDelta: number | null;
  basisNote: string;
  inputs: EmpiricalFieldMap;
}

function relErr(act: number | null, ref: number): number | null {
  if (act === null || !Number.isFinite(act)) return null;
  return ref === 0 ? Math.abs(act) * 100 : ((act - ref) / ref) * 100;
}

export function matchUiSegmentForLine(line: EitLineBenchmarkCase, _idx: number, segs: PipingSegmentSpec[]): PipingSegmentSpec | undefined {
  const exactId = segs.find((s) => s.id === `eit_s_${line.rid}`);
  if (exactId) return exactId;
  const reLineTag = new RegExp(`(?:^|[^a-z0-9])L0?${line.rid}(?![0-9])`, "i");
  const tagged = segs.filter((s) => reLineTag.test(s.label));
  if (tagged.length === 1) return tagged[0];
  if (tagged.length > 1) return undefined;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const lbl = norm(line.label);
  if (lbl.length >= 6) {
    const byName = segs.filter((s) => norm(s.label) === lbl && !/(?:^|[^a-z0-9])L\d+/i.test(s.label));
    if (byName.length === 1) return byName[0];
  }
  return undefined;
}

export function matchUiNodeForLine(line: EitLineBenchmarkCase, seg: PipingSegmentSpec | undefined, nodes: PipingNodeSpec[]): PipingNodeSpec | undefined {
  const exactId = nodes.find((n) => n.id === `eit_n_${line.rid}`);
  if (exactId) return exactId;
  const reLineTag = new RegExp(`(?:^|[^a-z0-9])L0?${line.rid}(?![0-9])`, "i");
  const tagged = nodes.find((n) => reLineTag.test(n.label));
  if (tagged) return tagged;
  return seg ? nodes.find((n) => n.id === seg.endNodeId) : undefined;
}

export function EitBenchmarkTab(props: EitBenchmarkTabProps) {
  const [subView, setSubView] = useState<"inputs" | "empirical">("inputs");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteErr, setPasteErr] = useState<string | null>(null);
  const baselineFileRef = useRef<HTMLInputElement | null>(null);

  const handleBaselineUpload = async (files: FileList | null) => {
    if (!files || files.length === 0 || !props.pipingEngine?.parseEit) return;
    const proj = props.pipingEngine.parseEit(await files[0].text(), files[0].name.replace(/\.eit$/i, ""));
    props.onLoadEitBaseline?.(proj);
  };

  const handleLoadPaste = () => {
    if (!props.pipingEngine?.parseEit || !pasteText.trim()) return;
    try {
      setPasteErr(null);
      const proj = props.pipingEngine.parseEit(pasteText, "Pasted .EIT Baseline");
      props.onLoadEitBaseline?.(proj);
      setPasteOpen(false);
    } catch (e) {
      setPasteErr(e instanceof Error ? e.message : String(e));
    }
  };

  const activeLines = useMemo(
    () => (props.eitProject?.lines ?? []).filter((l) => l.modules.length > 0),
    [props.eitProject]
  );

  const empRows = useMemo<EmpComparisonRow[]>(() => {
    if (!props.empiricalEngine || activeLines.length === 0) return [];
    const out: EmpComparisonRow[] = [];

    const addRow = (
      line: EitLineBenchmarkCase,
      idx: number,
      module: string,
      methodId: Exclude<EmpiricalMethodId, "benchmarks">,
      preferHandoff: PreferredEmpiricalHandoff | undefined,
      metric: string,
      refVal: number | undefined,
      pickVal: (res: ReturnType<EmpiricalCalculatorPort["evaluate"]>) => number | null,
      noteForRow: (act: number | null) => string
    ) => {
      const inputs = line.empiricalInputs[methodId];
      if (!inputs || refVal === undefined) return;
      const res = props.empiricalEngine!.evaluate(methodId, inputs);
      const act = pickVal(res);
      const matchedSeg = matchUiSegmentForLine(line, idx, props.network.segments);
      const matchedNode = matchUiNodeForLine(line, matchedSeg, props.network.nodes);
      let uiAct: number | null = null;
      if (methodId === "fit" && matchedSeg) {
        const h = buildEmpiricalHandoffPayload(undefined, matchedSeg, props.network);
        uiAct = pickVal(props.empiricalEngine!.evaluate(h.method, h.inputs));
      } else if (preferHandoff && matchedNode) {
        const hasFeature =
          (preferHandoff === "fip_t26" && Boolean(matchedNode.deadLeg)) ||
          (preferHandoff === "aiv_t27" && Boolean(matchedNode.acousticSource)) ||
          (preferHandoff === "sbc" && Boolean(matchedNode.sbc)) ||
          (preferHandoff === "thermowell_ei_t4" && Boolean(matchedNode.thermowell));
        if (hasFeature) {
          const h = buildEmpiricalHandoffPayload(matchedNode, matchedSeg, props.network, preferHandoff);
          uiAct = pickVal(props.empiricalEngine!.evaluate(h.method, h.inputs));
        }
      }
      const sf = matchedSeg ? props.report.segmentResults[matchedSeg.id] : undefined;
      const nf = matchedNode ? props.report.nodeResults[matchedNode.id] : undefined;
      const networkActualVal = methodId === "fit" && sf?.fitStatus === "assessed" ? sf.fitLof : methodId === "fip_t26" && nf?.deadLegT26Status === "assessed" ? nf.deadLegT26Lof ?? null : methodId === "aiv_t27" && metric === "source_pwl_db" && nf?.aivSourceStatus === "assessed" ? nf.aivSourcePwlDb ?? null : methodId === "sbc" && nf?.sbcStatus === "assessed" ? nf.sbcLof : methodId === "thermowell_ei_t4" && nf?.twStatus === "assessed" ? nf.twLof ?? null : null;
      out.push({
        rid: line.rid,
        label: line.label,
        module,
        methodId,
        metric,
        refVal,
        actualVal: act,
        uiActualVal: uiAct,
        networkActualVal,
        errPct: relErr(act, refVal),
        absDelta: act !== null ? act - refVal : null,
        basisNote: act === null ? `HELD: ${res.warnings[0] ?? res.domainStatus}` : noteForRow(act),
        inputs,
      });
    };

    activeLines.forEach((line, idx) => {
      addRow(line, idx, "FIT", "fit", undefined, "standard_lof", line.refFit, (r) => (typeof r.values.standard_lof === "number" ? r.values.standard_lof : r.lof), (act) =>
        act !== null && Math.abs(Number(act.toFixed(2)) - line.refFit!) < 1e-6 ? "2-dp rounded match" : "EI 2008 T2-2"
      );
      addRow(line, idx, "FIP T2.6", "fip_t26", "fip_t26", "lof", line.refFip, (r) => r.lof, (act) =>
        act !== null && Math.abs(act - line.refFip!) > 0.1 ? "EI 2008 T2.6 (fe/fa<1) vs .eit v5" : "EI 2008 T2.6 match"
      );
      addRow(line, idx, "AIV PWL", "aiv_t27", "aiv_t27", "source_pwl_db", line.refPwlDb, (r) => (typeof r.values.source_pwl_db === "number" ? r.values.source_pwl_db : null), () =>
        "Carucci-Mueller"
      );
      addRow(line, idx, "AIV LOF", "aiv_t27", "aiv_t27", "lof", line.refAiv, (r) => r.lof, (act) =>
        act !== null && Math.abs(act - line.refAiv!) > 0.1 ? "EI 2008 T2.7 S-N vs .eit v5" : "EI 2008 T2.7 match"
      );
      addRow(line, idx, "SBC", "sbc", "sbc", "lof", line.refSbc, (r) => r.lof, () => line.empiricalInputs.sbc?.sbc_mode === "direct_scores" ? "Reported scores only" : "EI Type-1 Matrix");
      addRow(line, idx, "Thermowell", "thermowell_ei_t4", "thermowell_ei_t4", "lof", line.refThw, (r) => r.lof, () => "EI 2008 T4.2");
    });
    return out;
  }, [props.empiricalEngine, activeLines, props.network, props.report]);

  if (!props.eitProject) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded border border-slate-800 bg-slate-950 p-3 text-center">
        <input ref={baselineFileRef} type="file" accept=".eit" className="hidden" onChange={(e) => { void handleBaselineUpload(e.target.files); e.target.value = ""; }} />
        <div className="text-[11px] text-slate-300">
          Import an Energy Institute <code>.eit</code> project to benchmark your UI-modeled network inputs and verify Empirical LOF % errors.
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => baselineFileRef.current?.click()} className="rounded bg-sky-700 px-3 py-1 font-semibold text-white hover:bg-sky-600">
            Load .EIT Baseline (Keep UI Model)
          </button>
          <button type="button" onClick={props.onTriggerEitImport} className="rounded bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-500">
            Import &amp; Replace 3D Model
          </button>
          <button type="button" onClick={() => setPasteOpen((p) => !p)} className="rounded bg-slate-800 px-3 py-1 text-slate-200 hover:bg-slate-700">
            {pasteOpen ? "Close Paste" : "Paste .EIT JSON"}
          </button>
        </div>
        {pasteOpen && (
          <div className="flex w-full max-w-2xl flex-col gap-1 pt-1 text-left">
            <textarea rows={3} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Paste raw .eit JSON content..."
              className="w-full rounded border border-slate-700 bg-slate-900 p-1.5 font-mono text-[10px] text-slate-200" />
            {pasteErr && <div className="text-[10px] text-rose-400">{pasteErr}</div>}
            <button type="button" onClick={handleLoadPaste} className="self-end rounded bg-emerald-700 px-3 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-600">
              Parse Pasted .EIT Baseline
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <input ref={baselineFileRef} type="file" accept=".eit" className="hidden" onChange={(e) => { void handleBaselineUpload(e.target.files); e.target.value = ""; }} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
        <span className="text-amber-300">
          EIT Baseline: {props.eitProject.title} ({activeLines.length} active lines)
        </span>
        <div className="flex gap-1">
          <button type="button" onClick={() => setSubView("inputs")} className={`rounded px-2 py-0.5 ${subView === "inputs" ? "bg-sky-700 text-white" : "bg-slate-800 text-slate-300"}`}>
            Input Benchmark (UI vs EIT)
          </button>
          <button type="button" onClick={() => setSubView("empirical")} className={`rounded px-2 py-0.5 ${subView === "empirical" ? "bg-violet-700 text-white" : "bg-slate-800 text-slate-300"}`}>
            Empirical vs EIT Outputs ({empRows.length})
          </button>
          <button type="button" onClick={() => baselineFileRef.current?.click()} className="rounded bg-slate-800 px-2 py-0.5 text-sky-300 hover:bg-slate-700">
            Swap Baseline
          </button>
          {props.onApplyEitNetwork && (
            <button type="button" onClick={() => props.onApplyEitNetwork!(props.eitProject!.network)} className="rounded bg-amber-800 px-2 py-0.5 text-amber-100 hover:bg-amber-700">
              Load to 3D
            </button>
          )}
        </div>
      </div>

      <div className="max-h-[168px] overflow-auto rounded border border-slate-800 bg-slate-950">
        {subView === "inputs" ? (
          <table className="w-full border-collapse text-left font-mono text-[10px]">
            <thead className="sticky top-0 bg-slate-900 text-slate-400">
              <tr>
                <th className="px-2 py-1">EIT Line</th><th className="px-2 py-1">UI Seg</th>
                <th className="px-2 py-1 text-right">EIT OD×t</th><th className="px-2 py-1 text-right">UI OD×t</th>
                <th className="px-2 py-1 text-right">EIT Span / v</th><th className="px-2 py-1 text-right">UI L / v</th>
                <th className="px-2 py-1 text-right">Node Attach</th><th className="px-2 py-1 text-right">Δv %</th>
              </tr>
            </thead>
            <tbody>
              {activeLines.map((l, idx) => {
                const seg = matchUiSegmentForLine(l, idx, props.network.segments);
                const node = matchUiNodeForLine(l, seg, props.network.nodes);
                const segRes = seg ? props.report.segmentResults[seg.id] : undefined;
                const dvPct = seg ? relErr(seg.fluidVelocityMs, l.velocityMs) : null;
                const feats = [node?.deadLeg && "DL", node?.acousticSource && "AIV", node?.sbc && "SBC", node?.thermowell && "TW"].filter(Boolean).join("+") || "—";
                return (
                  <tr key={l.rid} className="border-b border-slate-900">
                    <td className="px-2 py-1 text-white">L{l.rid} {l.label.slice(0, 14)}</td>
                    <td className="px-2 py-1 text-slate-300">{seg ? seg.label.slice(0, 14) : "—"}</td>
                    <td className="px-2 py-1 text-right text-slate-300">{l.odMm.toFixed(1)}×{l.wallMm.toFixed(2)}</td>
                    <td className="px-2 py-1 text-right text-sky-300">{seg ? `${seg.outerDiameterMm.toFixed(1)}×${seg.wallThicknessMm.toFixed(2)}` : "—"}</td>
                    <td className="px-2 py-1 text-right text-slate-300">{l.spanM.toFixed(2)}m / {l.velocityMs.toFixed(2)}</td>
                    <td className="px-2 py-1 text-right text-sky-300">{segRes ? `${segRes.lengthM.toFixed(2)}m / ${seg!.fluidVelocityMs.toFixed(2)}` : "—"}</td>
                    <td className="px-2 py-1 text-right text-violet-300">{feats}</td>
                    <td className={`px-2 py-1 text-right ${dvPct !== null && Math.abs(dvPct) < 0.2 ? "text-emerald-300" : "text-amber-300"}`}>
                      {dvPct !== null ? `${dvPct.toFixed(2)}%` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-collapse text-left font-mono text-[10px]">
            <thead className="sticky top-0 bg-slate-900 text-slate-400">
              <tr>
                <th className="px-2 py-1">Line</th><th className="px-2 py-1">Mod</th>
                <th className="px-2 py-1 text-right">.EIT Ref</th><th className="px-2 py-1 text-right">.EIT→Emp</th>
                <th className="px-2 py-1 text-right">UI inputs→Emp</th><th className="px-2 py-1 text-right">Network method result</th><th className="px-2 py-1 text-right">Delta / Err%</th>
                <th className="px-2 py-1">Basis</th><th className="px-2 py-1 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody>
              {empRows.map((row, idx) => (
                <tr key={`${row.rid}-${row.module}-${idx}`} className="border-b border-slate-900">
                  <td className="px-2 py-1 text-white">L{row.rid} {row.label.slice(0, 14)}</td>
                  <td className="px-2 py-1 text-violet-300">{row.module}</td>
                  <td className="px-2 py-1 text-right text-slate-300">{row.refVal.toFixed(2)}</td>
                  <td className="px-2 py-1 text-right text-sky-300">{row.actualVal !== null ? row.actualVal.toFixed(3) : "—"}</td>
                  <td className="px-2 py-1 text-right text-emerald-300">{row.uiActualVal !== null ? row.uiActualVal.toFixed(3) : "HELD"}</td>
                  <td className="px-2 py-1 text-right text-slate-200">{row.networkActualVal !== null ? row.networkActualVal.toFixed(3) : ["fit","fip_t26","aiv_t27","sbc","thermowell_ei_t4"].includes(row.methodId) ? "HELD" : "-"}</td>
                  <td className={`px-2 py-1 text-right ${row.errPct !== null && (Math.abs(row.errPct) < 2.5 || Math.abs(row.absDelta ?? 9) < 0.005) ? "text-emerald-300" : "text-amber-300"}`}>
                    {row.absDelta !== null ? `${row.absDelta >= 0 ? "+" : ""}${row.absDelta.toFixed(3)} (${row.errPct?.toFixed(1)}%)` : "—"}
                  </td>
                  <td className="px-2 py-1 text-slate-400">{row.basisNote}</td>
                  <td className="px-2 py-1 text-right">
                    {props.onInspectEmpirical && (
                      <button type="button" onClick={() => props.onInspectEmpirical!(row.methodId, row.inputs)} className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300 hover:bg-slate-700">
                        Open →
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
