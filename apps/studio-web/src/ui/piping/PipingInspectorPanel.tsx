import type {
  BranchWeldType,
  EmpiricalFieldMap,
  EmpiricalMethodId,
  FluidPhase,
  LofBand,
  PipeScheduleInfo,
  PipingNetworkSpec,
  PipingNodeKind,
  PipingNodeSpec,
  PipingScreeningReport,
  PipingSegmentSpec,
  PipingSupportClass,
} from "@g3d/core-contracts";
import { computeEisingerAllowablePwlDb, supportSpanClass } from "@g3d/core-contracts";
import { buildEmpiricalHandoffPayload, defaultAcousticSource, type PreferredEmpiricalHandoff } from "./aivFivNetworkOps";
import { CommittedNumInput } from "./CommittedNumInput";
import { PipingNodeAttachments } from "./PipingNodeAttachments";
import { buildEiScreeningCsv, buildEiScreeningReportHtml, triggerTextDownload } from "../eiReportExporter";

const BAND_BADGE: Record<LofBand, string> = {
  unassessed: "bg-slate-800 text-slate-200 border-slate-500",
  low: "bg-emerald-950 text-emerald-300 border-emerald-700/70",
  medium: "bg-amber-950 text-amber-300 border-amber-700/70",
  high: "bg-rose-950 text-rose-200 border-rose-600",
};

export interface PipingInspectorPanelProps {
  network: PipingNetworkSpec;
  report: PipingScreeningReport;
  schedules: readonly PipeScheduleInfo[];
  selected: { kind: "node" | "segment"; id: string } | null;
  onUpdateNode: (next: PipingNodeSpec) => void;
  onUpdateSegment: (next: PipingSegmentSpec) => void;
  onDeleteSelected: () => void;
  onRenameNetwork: (name: string) => void;
  onInspectInEmpirical?: (method: Exclude<EmpiricalMethodId, "benchmarks">, inputs: EmpiricalFieldMap) => void;
  onLaunchTeeSubmodel?: (nodeId: string) => void;
  onLaunchInternalCfd?: (target: { node?: PipingNodeSpec; seg?: PipingSegmentSpec }) => void;
  onExportUxml?: () => void;
}

export function PipingInspectorPanel(props: PipingInspectorPanelProps) {
  const { network, report, selected } = props;
  const node = selected?.kind === "node" ? network.nodes.find((n) => n.id === selected.id) : undefined;
  const seg = selected?.kind === "segment" ? network.segments.find((s) => s.id === selected.id) : undefined;
  const incidentSegs = node ? network.segments.filter((s) => s.startNodeId === node.id || s.endNodeId === node.id) : [];

  const openEmpirical = (prefer?: PreferredEmpiricalHandoff) => {
    const p = buildEmpiricalHandoffPayload(node, seg, network, prefer);
    props.onInspectInEmpirical?.(p.method, p.inputs);
  };

  return (
    <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3 text-xs">
      {!node && !seg && (
        <div className="space-y-2 text-slate-300">
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase text-amber-400">Network Project Name</span>
            <input value={network.name} onChange={(e) => props.onRenameNetwork(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-semibold text-white" />
          </label>
          <p className="text-[11px] leading-relaxed text-slate-400">
            Click any pipe segment or node in the 3D viewport or 2D Iso blueprint to inspect and modify properties, attach AIV sources / dead-legs / SBCs / thermowells, or extrude new pipe runs from the bottom XYZ Route Builder.
          </p>
          {network.uxmlMeta && (
            <div className="space-y-1.5 rounded border border-cyan-800/70 bg-cyan-950/30 p-2 font-mono text-[10px] text-cyan-200">
              <div className="flex items-center justify-between font-semibold">
                <span>Source: {network.uxmlMeta.schemaVersion}{network.uxmlMeta.sourceProjection ? ` (original ${network.uxmlMeta.sourceProjection.schemaVersion}; ${network.uxmlMeta.sourceProjection.componentCount} source components)` : ""}</span>
                <span>{network.uxmlMeta.axes.storedUp} {network.uxmlMeta.axes.storedUnit}</span>
              </div>
              <div className="text-slate-300">
                Comp {network.uxmlMeta.componentCount} · Seg {network.uxmlMeta.segmentCount} · Sup {network.uxmlMeta.supportCount}
                {network.uxmlMeta.visualElbowCount > 0 ? ` · VisualElbows ${network.uxmlMeta.visualElbowCount}` : ""}
              </div>
              {network.uxmlMeta.exportLocks.length > 0 && (
                <div className="text-amber-300">Export Lock: {network.uxmlMeta.exportLocks[0]}</div>
              )}
              {network.uxmlMeta.diagnostics.slice(0, 4).map((d, i) => (
                <div key={i} className={d.severity === "error" ? "text-rose-300" : d.severity === "warning" ? "text-amber-300" : "text-slate-400"}>
                  [{d.code}] {d.message}
                </div>
              ))}
            </div>
          )}
          {report.summaryFindings.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-800 pt-2">
              <div className="text-[10px] font-semibold uppercase text-rose-400">High-Risk Findings ({report.summaryFindings.length})</div>
              {report.summaryFindings.map((f, i) => (
                <div key={i} className="rounded border border-rose-900/70 bg-rose-950/40 p-2 font-mono text-[10px] text-rose-200">{f}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {seg && report.segmentResults[seg.id] && (() => {
        const r = report.segmentResults[seg.id];
        return (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
              <input value={seg.label} onChange={(e) => props.onUpdateSegment({ ...seg, label: e.target.value })}
                className="mr-2 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-xs font-semibold text-white" />
              <span className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${BAND_BADGE[r.fitBand]}`}>FIT {r.fitLof?.toFixed(2) ?? "NOT ASSESSED"}</span>
            </div>

            <div className="space-y-0.5 rounded bg-slate-950/80 p-2 font-mono text-[10px] text-slate-300">
              <div>OD {seg.outerDiameterMm} mm × t {seg.wallThicknessMm} mm · D/t {r.dOverT}</div>
              <div>Length: {r.lengthM} m · ID: {r.innerDiameterMm} mm · Ma: {r.machNumber}</div>
              <div>ρv²: {r.kineticEnergyPa.toLocaleString()} Pa · Fv: {r.fvParameter.toLocaleString()} Pa{seg.fluidPhase === "gas" ? ` · FVF ${seg.fluidViscosityPaS ? Math.sqrt(seg.fluidViscosityPaS / 1e-3).toFixed(3) : "missing"}` : ""}</div>
              {seg.componentClass && seg.componentClass !== "PIPE" && (
                <div className="text-cyan-300">
                  Component: {seg.componentClass}{seg.componentGraphic?.subtype ? ` (${seg.componentGraphic.subtype})` : ""}{seg.componentGraphic?.endPrep ? ` · ${seg.componentGraphic.endPrep}` : ""}
                </div>
              )}
              {r.notes.map((n, i) => (
                <div key={i} className="text-amber-300">{n}</div>
              ))}
            </div>

            <div className="rounded border border-slate-700 p-2 text-[10px]">FIT inputs: {seg.fitInputBasis ?? "entered"}. {r.fitStatus === "held" ? "Correct missing or invalid inputs first." : r.fitStatus === "provisional" ? "Review section, process values and support class before confirming." : "Calculated from entered values; not engineering approval."}{seg.fitInputBasis && <label className="mt-1 flex items-center gap-1"><input type="checkbox" aria-label="FIT inputs reviewed" checked={seg.fitInputBasis === "reviewed"} onChange={(e) => props.onUpdateSegment({ ...seg, fitInputBasis: e.target.checked ? "reviewed" : "provisional" })} />FIT inputs reviewed</label>}</div>
            <div className="grid grid-cols-2 gap-1.5 border-t border-slate-800 pt-2 text-[11px]">
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">ASME NPS</span>
                <select value={seg.npsLabel.replace(/[^0-9.]/g, "")} onChange={(e) => {
                  const row = props.schedules.find((s) => s.nps === e.target.value);
                  if (!row) return;
                  const wall = row.wallsMm[seg.schedule] ?? Object.values(row.wallsMm)[0] ?? seg.wallThicknessMm;
                  props.onUpdateSegment({ ...seg, npsLabel: `${row.nps}"`, outerDiameterMm: row.odMm, wallThicknessMm: wall });
                }} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono">
                  {props.schedules.map((s) => <option key={s.nps} value={s.nps}>{s.nps}"</option>)}
                </select>
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Schedule</span>
                <select value={seg.schedule} onChange={(e) => {
                  const row = props.schedules.find((s) => s.nps === seg.npsLabel.replace(/[^0-9.]/g, ""));
                  const wall = row?.wallsMm[e.target.value] ?? seg.wallThicknessMm;
                  props.onUpdateSegment({ ...seg, schedule: e.target.value, wallThicknessMm: wall });
                }} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono">
                  {Object.keys(props.schedules.find((s) => s.nps === seg.npsLabel.replace(/[^0-9.]/g, ""))?.wallsMm ?? { [seg.schedule]: seg.wallThicknessMm }).map((w) => (
                    <option key={w} value={w}>{w}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">OD (mm)</span>
                <CommittedNumInput syncKey={`${seg.id}:od`} value={seg.outerDiameterMm} min={20} onCommit={(v) => props.onUpdateSegment({ ...seg, outerDiameterMm: v })} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono" />
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Wall t (mm)</span>
                <CommittedNumInput syncKey={`${seg.id}:wt`} value={seg.wallThicknessMm} min={0.5} onCommit={(v) => props.onUpdateSegment({ ...seg, wallThicknessMm: v })} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono" />
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Support (<button type="button" onClick={() => { try { props.onUpdateSegment({ ...seg, supportClass: supportSpanClass(seg.outerDiameterMm, r.lengthM) }); } catch { /* ood */ } }} className="text-sky-400 underline">Auto</button>)</span>
                <select value={seg.supportClass} onChange={(e) => props.onUpdateSegment({ ...seg, supportClass: e.target.value as PipingSupportClass })}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1">
                  <option value="stiff">Stiff</option><option value="medium_stiff">Medium-Stiff</option><option value="medium">Medium</option><option value="flexible">Flexible</option>
                </select>
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Phase</span>
                <select value={seg.fluidPhase} onChange={(e) => props.onUpdateSegment({ ...seg, fluidPhase: e.target.value as FluidPhase })}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1">
                  <option value="gas">Gas</option><option value="liquid">Liquid</option><option value="two_phase">Two-Phase</option>
                </select>
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Density (kg/m3)</span>
                <CommittedNumInput syncKey={`${seg.id}:rho`} value={seg.fluidDensityKgM3} min={0.1} onCommit={(v) => props.onUpdateSegment({ ...seg, fluidDensityKgM3: v })} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono" />
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Velocity (m/s)</span>
                <CommittedNumInput syncKey={`${seg.id}:vel`} value={seg.fluidVelocityMs} min={0} onCommit={(v) => props.onUpdateSegment({ ...seg, fluidVelocityMs: v })} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono" />
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Mass Flow (kg/h)</span>
                <CommittedNumInput syncKey={`${seg.id}:mfr`} value={Math.round(seg.fluidDensityKgM3 * seg.fluidVelocityMs * (Math.PI * Math.pow((seg.outerDiameterMm - 2 * seg.wallThicknessMm) / 1000, 2) / 4) * 3600)} min={0}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono"
                  onCommit={(mfr) => {
                    const area = Math.PI * Math.pow(Math.max(0.005, (seg.outerDiameterMm - 2 * seg.wallThicknessMm) / 1000), 2) / 4;
                    if (seg.fluidDensityKgM3 > 0 && area > 0) {
                      props.onUpdateSegment({ ...seg, fluidVelocityMs: mfr / 3600 / (seg.fluidDensityKgM3 * area) });
                    }
                  }} />
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Viscosity μ (Pa·s)</span>
                <CommittedNumInput syncKey={`${seg.id}:mu`} value={seg.fluidViscosityPaS ?? 0} min={0} placeholder="0 / 1.5e-5" onCommit={(v) => props.onUpdateSegment({ ...seg, fluidViscosityPaS: v <= 0 ? undefined : v })} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono" />
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Sound Speed c (m/s)</span>
                <CommittedNumInput syncKey={`${seg.id}:c`} value={seg.speedOfSoundMs} min={20} onCommit={(v) => props.onUpdateSegment({ ...seg, speedOfSoundMs: v })} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono" />
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Pressure P (bar)</span>
                <CommittedNumInput syncKey={`${seg.id}:p`} value={Number((seg.operatingPressurePa / 1e5).toFixed(4))} min={0} onCommit={(v) => props.onUpdateSegment({ ...seg, operatingPressurePa: v * 1e5 })} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono" />
              </label>
            </div>

            {props.onLaunchInternalCfd && (
              <button type="button" onClick={() => props.onLaunchInternalCfd!({ seg })} className="w-full rounded bg-cyan-700/90 py-1 text-[11px] font-semibold text-white hover:bg-cyan-600">
                Launch Internal Pipe CFD (Bend/VOF) →
              </button>
            )}
            {props.onLaunchTeeSubmodel && (
              <button type="button" onClick={() => props.onLaunchTeeSubmodel!(seg.startNodeId)} className="w-full rounded bg-emerald-700/90 py-1 text-[11px] font-semibold text-white hover:bg-emerald-600">
                Launch 3D Tee AIV Sub-Model (V2.2) →
              </button>
            )}
            <div className="flex gap-1.5 pt-1">
              <button type="button" onClick={() => openEmpirical()} className="flex-1 rounded bg-violet-700/85 py-1 text-[11px] text-white hover:bg-violet-600">Inspect in Empirical →</button>
              <button type="button" onClick={props.onDeleteSelected} className="rounded bg-rose-900/70 px-2.5 py-1 text-[11px] text-rose-200 hover:bg-rose-800">Delete</button>
            </div>
          </div>
        );
      })()}

      {node && report.nodeResults[node.id] && (() => {
        const r = report.nodeResults[node.id];
        return (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
              <input value={node.label} onChange={(e) => props.onUpdateNode({ ...node, label: e.target.value })}
                className="mr-2 w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-xs font-semibold text-white" />
              <span className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${BAND_BADGE[r.governingBand]}`}>
                {r.governingMechanism} {r.governingLof.toFixed(2)}
              </span>
            </div>

            <div className="space-y-0.5 rounded bg-slate-950/80 p-2 font-mono text-[10px] text-slate-300">
              <div>AIV route estimate: {r.aivStatus === "diagnostic" ? `${r.aivPwlDb.toFixed(2)} dB; Eisinger limit ${r.aivLimitDb.toFixed(1)} dB; diagnostic score ${r.aivLof.toFixed(2)}` : r.aivStatus === "held" ? "NOT ASSESSED" : "Not applicable"}</div>{r.aivSourceStatus && <div>Source PWL: {r.aivSourcePwlDb?.toFixed(2) ?? "NOT ASSESSED"} dB ({r.aivSourceStatus}). {r.aivSourceNote}</div>}
              {(() => {
                const host = incidentSegs.find((s) => s.id === node.acousticSource?.hostSegmentId) ?? incidentSegs[0];
                if (!host) return null;
                const eLim = computeEisingerAllowablePwlDb(host.outerDiameterMm / host.wallThicknessMm);
                return <div className="text-slate-400">Eisinger Limit: {eLim.toFixed(1)} dB (D2/t2={(host.outerDiameterMm / host.wallThicknessMm).toFixed(1)})</div>;
              })()}
              {r.cavitationStatus && <div>Cavitation: {r.cavitationStatus === "held" ? "NOT ASSESSED" : `${r.cavitationRegime ?? ""}; sigma ${r.cavitationSigma?.toFixed(2) ?? "—"}; diagnostic score ${r.cavitationLof?.toFixed(2) ?? "—"}`}</div>}
              {node.deadLeg && <div className="space-y-1"><div>EI 2008 T2.6: {r.deadLegT26Status === "assessed" ? r.deadLegT26Lof?.toFixed(2) : "NOT ASSESSED"} {r.deadLegT26Ratio !== undefined ? `(fe/fa ${r.deadLegT26Ratio.toFixed(3)})` : ""}</div><div>Quarter-wave diagnostic: f1={r.deadLegFreqHz ?? "—"} Hz; St={r.deadLegStrouhal ?? "—"}; score {r.deadLegQwLof?.toFixed(2) ?? "—"}</div>{r.deadLegT26Reason && <div className="text-amber-300">{r.deadLegT26Reason}</div>}<div>HFAE envelope: {r.deadLegLof.toFixed(2)} (screening only)</div></div>}
              {r.sbcStatus && <div>SBC: {r.sbcStatus === "held" ? "NOT ASSESSED" : `${r.sbcStatus === "assessed" ? node.sbc?.mode === "source_scores" ? "Reported score reproduction" : "EI Type-1" : "Cantilever diagnostic"} ${r.sbcLof?.toFixed(2) ?? "—"}`}; fn {r.sbcNaturalFreqHz ?? "—"} Hz</div>}
              {node.thermowell && <div>Thermowell EI T4.2: {r.twStatus === "assessed" ? `LOF ${r.twLof?.toFixed(2)}` : "NOT ASSESSED"}; fn {r.twMountedHz ?? "—"} Hz; fs/fn {r.twFreqRatio ?? "—"}</div>}
            </div>

            <div className="grid grid-cols-3 gap-1 text-[10px]">
              {(["X", "Y", "Z"] as const).map((ax, idx) => (
                <label key={ax} className="space-y-0.5"><span className="text-slate-400">Pos {ax} (m)</span>
                  <CommittedNumInput syncKey={`${node.id}:p${ax}`} value={node.positionM[idx]} onCommit={(v) => {
                    const nextPos = [...node.positionM] as [number, number, number];
                    nextPos[idx] = v;
                    props.onUpdateNode({ ...node, positionM: nextPos });
                  }} className="w-full rounded border border-slate-700 bg-slate-950 px-1 py-0.5 font-mono text-[11px]" />
                </label>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Node Kind</span>
                <select value={node.kind} onChange={(e) => props.onUpdateNode({ ...node, kind: e.target.value as PipingNodeKind })}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5">
                  {(["anchor", "guide", "elbow", "tee", "reducer", "valve", "psv", "flange", "dead_leg", "sbc", "free"] as const).map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
              </label>
              <label className="space-y-0.5"><span className="text-[10px] text-slate-400">Weld Detail</span>
                <select value={node.weldType ?? "unreinforced_stub"} onChange={(e) => props.onUpdateNode({ ...node, weldType: e.target.value as BranchWeldType })}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5">
                  <option value="unreinforced_stub">Stub-In</option><option value="weldolet">Weldolet (+6 dB)</option>
                  <option value="forged_tee">Forged Tee (+8.5)</option><option value="full_encirclement_saddle">Saddle (+11)</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-1 border-t border-slate-800 pt-1.5 text-[10px]">
              <button type="button" onClick={() => props.onUpdateNode({ ...node, acousticSource: node.acousticSource ? undefined : { ...defaultAcousticSource(), hostSegmentId: incidentSegs[0]?.id } })}
                className={`rounded px-2 py-0.5 ${node.acousticSource ? "bg-rose-800 text-white" : "bg-slate-800 text-slate-300"}`}>
                {node.acousticSource ? "- Remove Source" : "+ AIV/Cav Source"}
              </button>
              <button type="button" onClick={() => props.onUpdateNode({ ...node, deadLeg: node.deadLeg ? undefined : { lengthM: 1.5, branchIdMm: 100, chamferedEntrance: false, hostSegmentId: incidentSegs[0]?.id } })}
                className={`rounded px-2 py-0.5 ${node.deadLeg ? "bg-amber-700 text-white" : "bg-slate-800 text-slate-300"}`}>
                {node.deadLeg ? "- Remove Dead-Leg" : "+ Dead-Leg"}
              </button>
              <button type="button" onClick={() => props.onUpdateNode({ ...node, sbc: node.sbc ? undefined : { branchOdMm: 60.3, branchWallMm: 3.91, overhangLengthM: 0.38, cantileverMassKg: 12, bracedTwoPlanes: false, socketWelded: true, hostSegmentId: incidentSegs[0]?.id } })}
                className={`rounded px-2 py-0.5 ${node.sbc ? "bg-sky-700 text-white" : "bg-slate-800 text-slate-300"}`}>
                {node.sbc ? "- Remove SBC" : "+ SBC Branch"}
              </button>
              <button type="button" onClick={() => props.onUpdateNode({ ...node, thermowell: node.thermowell ? undefined : { shape: "tapered", lengthMm: 225, rootOdMm: 26.5, tipOdMm: 18, boreMm: 8, gussets: false, hostSegmentId: incidentSegs[0]?.id } })}
                className={`rounded px-2 py-0.5 ${node.thermowell ? "bg-violet-700 text-white" : "bg-slate-800 text-slate-300"}`}>
                {node.thermowell ? "- Remove TW" : "+ Thermowell (TW)"}
              </button>
            </div>

            <PipingNodeAttachments node={node} incidentSegments={incidentSegs} onUpdateNode={props.onUpdateNode} />

            {props.onLaunchInternalCfd && (
              <button type="button" onClick={() => props.onLaunchInternalCfd!({ node })} className="w-full rounded bg-cyan-700/90 py-1 text-[11px] font-semibold text-white hover:bg-cyan-600">
                Launch Internal CFD ({node.deadLeg || node.kind === "tee" || node.kind === "dead_leg" ? "Dead-Leg Tee" : "Pipe Bend"}) →
              </button>
            )}
            {props.onLaunchTeeSubmodel && (
              <button type="button" onClick={() => props.onLaunchTeeSubmodel!(node.id)} className="w-full rounded bg-emerald-700/90 py-1 text-[11px] font-semibold text-white hover:bg-emerald-600">
                Launch 3D Tee AIV Sub-Model (V2.2) →
              </button>
            )}
            <div className="flex flex-wrap gap-1 pt-1">
              {node.deadLeg && <button type="button" onClick={() => openEmpirical("fip_t26")} className="rounded bg-violet-700/85 px-2 py-1 text-[11px] text-white hover:bg-violet-600">Inspect FIP →</button>}
              {node.acousticSource && <button type="button" onClick={() => openEmpirical("aiv_t27")} className="rounded bg-sky-700/85 px-2 py-1 text-[11px] text-white hover:bg-sky-600">Inspect AIV →</button>}
              {node.acousticSource && incidentSegs.some((s) => s.fluidPhase === "liquid") && (
                <button type="button" onClick={() => openEmpirical("cavitation")} className="rounded bg-cyan-700/85 px-2 py-1 text-[11px] text-white hover:bg-cyan-600">Cav →</button>
              )}
              {node.sbc && <button type="button" onClick={() => openEmpirical("sbc")} className="rounded bg-amber-700/85 px-2 py-1 text-[11px] text-white hover:bg-amber-600">SBC →</button>}
              {node.thermowell && <button type="button" onClick={() => openEmpirical("thermowell_ei_t4")} className="rounded bg-indigo-700/85 px-2 py-1 text-[11px] text-white hover:bg-indigo-600">TW →</button>}
              {!node.deadLeg && !node.acousticSource && !node.sbc && !node.thermowell && (
                <button type="button" onClick={() => openEmpirical()} className="flex-1 rounded bg-violet-700/85 py-1 text-[11px] text-white hover:bg-violet-600">Inspect in Empirical →</button>
              )}
              <button type="button" onClick={props.onDeleteSelected} className="ml-auto rounded bg-rose-900/70 px-2.5 py-1 text-[11px] text-rose-200 hover:bg-rose-800">Delete</button>
            </div>
          </div>
        );
      })()}

      <div className="mt-auto space-y-1.5 border-t border-slate-800 pt-2.5">
        <button type="button" onClick={() => triggerTextDownload(`${network.id}_ei_report.html`, buildEiScreeningReportHtml(network, report), "text/html;charset=utf-8")}
          className="w-full rounded bg-emerald-600 py-1.5 font-medium text-white hover:bg-emerald-500">Export EI AVIFF Report (.HTML)</button>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => triggerTextDownload(`${network.id}_lof.csv`, buildEiScreeningCsv(network, report), "text/csv;charset=utf-8")}
            className="flex-1 rounded bg-slate-800 py-1 font-mono text-[10px] text-sky-300 hover:bg-slate-700">Export .CSV</button>
          <button type="button" onClick={() => triggerTextDownload(`${network.id}_network.json`, JSON.stringify(network, null, 2), "application/json")}
            className="flex-1 rounded bg-slate-800 py-1 font-mono text-[10px] text-amber-300 hover:bg-slate-700">Export .JSON</button>
          {props.onExportUxml && (
            <button type="button" onClick={props.onExportUxml}
              className="flex-1 rounded bg-cyan-900/70 py-1 font-mono text-[10px] text-cyan-200 hover:bg-cyan-800">Export .UXML</button>
          )}
        </div>
      </div>
    </div>
  );
}
