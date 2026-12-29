import {
  supportSpanClass,
  type AivNetworkPathRow,
  type EitProjectData,
  type EmpiricalCalculatorPort,
  type EmpiricalFieldMap,
  type EmpiricalMethodId,
  type FluidPhase,
  type LofBand,
  type PipeScheduleInfo,
  type PipingNetworkSpec,
  type PipingNodeKind,
  type PipingScreeningPort,
  type PipingScreeningReport,
  type PipingSupportClass,
  type Vec3,
} from "@g3d/core-contracts";
import { useState } from "react";
import type { ExtrudePipeRunInput } from "./aivFivNetworkOps";
import { EitBenchmarkTab } from "./EitBenchmarkTab";

export interface AivFivBottomDockProps {
  network: PipingNetworkSpec;
  report: PipingScreeningReport;
  aivPaths: AivNetworkPathRow[];
  schedules: readonly PipeScheduleInfo[];
  selected: { kind: "node" | "segment"; id: string } | null;
  eitProject?: EitProjectData | null;
  empiricalEngine?: EmpiricalCalculatorPort;
  pipingEngine?: PipingScreeningPort;
  onTriggerEitImport?: () => void;
  onLoadEitBaseline?: (proj: EitProjectData) => void;
  onApplyEitNetwork?: (net: PipingNetworkSpec) => void;
  onInspectEmpirical?: (method: Exclude<EmpiricalMethodId, "benchmarks">, inputs: EmpiricalFieldMap) => void;
  onSelect: (kind: "node" | "segment", id: string) => void;
  onExtrudeRun: (input: ExtrudePipeRunInput) => void;
  onConnectNodes: (
    startNodeId: string,
    endNodeId: string,
    opts: Omit<ExtrudePipeRunInput, "fromNodeId" | "deltaM" | "endLabel" | "endKind">
  ) => void;
}

const BAND_COLOR: Record<LofBand, string> = {
  low: "#10b981",
  medium: "#f59e0b",
  high: "#ef4444",
};

export function AivFivBottomDock(props: AivFivBottomDockProps) {
  const [tab, setTab] = useState<"author" | "paths" | "blueprint" | "eit">("author");
  const [collapsed, setCollapsed] = useState(true);
  const [projMode, setProjMode] = useState<"iso" | "plan" | "elev">("iso");

  const defaultFrom =
    (props.selected?.kind === "node" ? props.selected.id : undefined) ??
    props.network.nodes[props.network.nodes.length - 1]?.id ??
    "";
  const [fromNodeId, setFromNodeId] = useState(defaultFrom);
  const [connectToId, setConnectToId] = useState(props.network.nodes[0]?.id ?? "");
  const [axis, setAxis] = useState<"+X" | "-X" | "+Y" | "-Y" | "+Z" | "-Z">("+X");
  const [runLenM, setRunLenM] = useState(3.5);
  const [nps, setNps] = useState("10");
  const [sch, setSch] = useState("40");
  const [phase, setPhase] = useState<FluidPhase>("gas");
  const [density, setDensity] = useState(18);
  const [viscosity, setViscosity] = useState(1.5e-5);
  const [flowMode, setFlowMode] = useState<"vel" | "mfr">("vel");
  const [velocity, setVelocity] = useState(34);
  const [massKgHr, setMassKgHr] = useState(59358);
  const [pressureBar, setPressureBar] = useState(26);
  const [soundMs, setSoundMs] = useState(420);
  const [autoSpanSupport, setAutoSpanSupport] = useState(false);
  const [support, setSupport] = useState<PipingSupportClass>("medium");
  const [endKind, setEndKind] = useState<PipingNodeKind>("tee");
  const [endLabel, setEndLabel] = useState("");
  const [customDims, setCustomDims] = useState(false);
  const [customOdMm, setCustomOdMm] = useState(273.1);
  const [customWallMm, setCustomWallMm] = useState(9.27);
  const [authError, setAuthError] = useState<string | null>(null);

  const validFrom = props.network.nodes.some((n) => n.id === fromNodeId)
    ? fromNodeId
    : props.network.nodes[props.network.nodes.length - 1]?.id ?? "";
  const validTo = props.network.nodes.some((n) => n.id === connectToId)
    ? connectToId
    : props.network.nodes[0]?.id ?? "";

  const schedRow = props.schedules.find((s) => s.nps === nps) ?? props.schedules[6];
  const walls = schedRow?.wallsMm ?? { "40": 9.27 };
  const resolvedSch = sch in walls ? sch : Object.keys(walls)[0];
  const tableOdMm = schedRow?.odMm ?? 273.1;
  const tableWallMm = walls[resolvedSch] ?? 9.27;
  const odMm = customDims && customOdMm > 10 ? customOdMm : tableOdMm;
  const wallMm = customDims && customWallMm > 0.5 ? customWallMm : tableWallMm;
  const boreAreaM2 = Math.PI * Math.pow(Math.max(0.005, (odMm - 2 * wallMm) / 1000), 2) / 4;
  const resolvedVel = flowMode === "mfr" && density > 0 ? massKgHr / 3600 / (density * boreAreaM2) : velocity;
  const resolvedSupport: PipingSupportClass = (() => {
    if (!autoSpanSupport) return support;
    try { return supportSpanClass(odMm, Math.max(0.1, runLenM)); } catch { return support; }
  })();

  const axisDelta = (): Vec3 => {
    const L = Math.max(0.1, runLenM);
    if (axis === "+X") return [L, 0, 0];
    if (axis === "-X") return [-L, 0, 0];
    if (axis === "+Y") return [0, L, 0];
    if (axis === "-Y") return [0, -L, 0];
    if (axis === "+Z") return [0, 0, L];
    return [0, 0, -L];
  };

  const handleExtrude = () => {
    try {
      setAuthError(null);
      props.onExtrudeRun({
        fromNodeId: validFrom,
        deltaM: axisDelta(),
        endLabel: endLabel || `${endKind.toUpperCase()}-${props.network.nodes.length + 1}`,
        endKind,
        npsLabel: `${schedRow?.nps ?? nps}"`,
        schedule: resolvedSch,
        outerDiameterMm: odMm,
        wallThicknessMm: wallMm,
        fluidPhase: phase,
        fluidDensityKgM3: density,
        fluidVelocityMs: resolvedVel,
        speedOfSoundMs: soundMs,
        fluidViscosityPaS: viscosity,
        operatingPressurePa: pressureBar * 1e5,
        supportClass: resolvedSupport,
      });
      setEndLabel("");
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : String(e));
    }
  };

  const projectPt = (p: Vec3): [number, number] => {
    if (projMode === "plan") return [p[0], -p[2]];
    if (projMode === "elev") return [p[0], -p[1]];
    return [(p[0] - p[2]) * 0.866, -p[1] + (p[0] + p[2]) * 0.5];
  };

  const render2dSvg = () => {
    const pts = props.network.nodes.map((n) => ({ n, xy: projectPt(n.positionM) }));
    const xs = pts.map((p) => p.xy[0]);
    const ys = pts.map((p) => p.xy[1]);
    const minX = Math.min(...xs, 0);
    const maxX = Math.max(...xs, 1);
    const minY = Math.min(...ys, -1);
    const maxY = Math.max(...ys, 1);
    const span = Math.max(maxX - minX, maxY - minY, 4);
    const sx = (vx: number) => 45 + ((vx - minX) / span) * 470;
    const sy = (vy: number) => 20 + ((vy - minY) / span) * 145;
    const byId = new Map(pts.map((p) => [p.n.id, p]));

    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-mono">
          <span className="text-slate-400">Click any 2D segment or junction node to sync 3D selection</span>
          <div className="flex gap-1">
            {(["iso", "plan", "elev"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setProjMode(m)} className={`rounded px-2 py-0.5 uppercase ${projMode === m ? "bg-amber-600 text-white" : "bg-slate-800 text-slate-300"}`}>
                {m}
              </button>
            ))}
          </div>
        </div>
        <svg viewBox="0 0 600 185" className="h-[168px] w-full rounded border border-slate-800 bg-slate-950">
          {props.network.segments.map((s) => {
            const a = byId.get(s.startNodeId);
            const b = byId.get(s.endNodeId);
            if (!a || !b) return null;
            const band = props.report.segmentResults[s.id]?.fitBand ?? "low";
            const sel = props.selected?.id === s.id;
            const x1 = sx(a.xy[0]), y1 = sy(a.xy[1]), x2 = sx(b.xy[0]), y2 = sy(b.xy[1]);
            const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
            const dx = x2 - x1, dy = y2 - y1, segL = Math.hypot(dx, dy) || 1;
            const tx = dx / segL, ty = dy / segL, nx = -ty, ny = tx;
            return (
              <g key={s.id} onClick={() => props.onSelect("segment", s.id)} className="cursor-pointer">
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={sel ? "#38bdf8" : BAND_COLOR[band]} strokeWidth={sel ? 6 : 4} strokeLinecap="round" />
                {s.componentClass === "VALVE" && (
                  <polygon points={`${mx - tx * 6 + nx * 4},${my - ty * 6 + ny * 4} ${mx - tx * 6 - nx * 4},${my - ty * 6 - ny * 4} ${mx + tx * 6 + nx * 4},${my + ty * 6 + ny * 4} ${mx + tx * 6 - nx * 4},${my + ty * 6 - ny * 4}`} fill="#21d4c4" stroke="#0f172a" strokeWidth="1" />
                )}
                {s.componentClass === "FLANGE" && (
                  <line x1={mx - nx * 6} y1={my - ny * 6} x2={mx + nx * 6} y2={my + ny * 6} stroke="#cbd5e1" strokeWidth="2.5" />
                )}
                <text x={mx} y={my - 5} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                  {s.npsLabel}
                </text>
              </g>
            );
          })}
          {pts.map(({ n, xy }) => {
            const band = props.report.nodeResults[n.id]?.governingBand ?? "low";
            const sel = props.selected?.id === n.id;
            const cx = sx(xy[0]), cy = sy(xy[1]);
            const supFam = n.supports?.[0]?.family || (n.kind === "anchor" ? "ANCHOR" : n.kind === "guide" ? "GUIDE" : "");
            return (
              <g key={n.id} onClick={() => props.onSelect("node", n.id)} className="cursor-pointer">
                {n.acousticSource && <circle cx={cx} cy={cy} r="11" fill="none" stroke="#fb7185" strokeDasharray="3 2" strokeWidth="1.2" />}
                {supFam ? (
                  <polygon points={`${cx},${cy - 6} ${cx - 5},${cy + 4} ${cx + 5},${cy + 4}`} fill={supFam === "REST" ? "#f8c34a" : supFam === "GUIDE" ? "#18d5c0" : "#f2a93b"} stroke="#0f172a" strokeWidth="1.2" />
                ) : (
                  <circle cx={cx} cy={cy} r={sel ? 7 : 5} fill={sel ? "#38bdf8" : BAND_COLOR[band]} stroke="#0f172a" strokeWidth="1.5" />
                )}
                <text x={cx} y={cy + 14} textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">
                  {n.label.slice(0, 14)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  return (
    <div className="shrink-0 border-t border-slate-800 bg-slate-900/95 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-1 text-[11px]">
          <button type="button" onClick={() => { setTab("author"); setCollapsed(false); }} className={`rounded px-2 py-0.5 font-medium ${tab === "author" && !collapsed ? "bg-amber-600 text-white" : "text-slate-400 hover:text-slate-200"}`}>
            XYZ Route Builder
          </button>
          <button type="button" onClick={() => { setTab("paths"); setCollapsed(false); }} className={`rounded px-2 py-0.5 font-medium ${tab === "paths" && !collapsed ? "bg-amber-600 text-white" : "text-slate-400 hover:text-slate-200"}`}>
            AIV Path Matrix ({props.aivPaths.length})
          </button>
          <button type="button" onClick={() => { setTab("blueprint"); setCollapsed(false); }} className={`rounded px-2 py-0.5 font-medium ${tab === "blueprint" && !collapsed ? "bg-amber-600 text-white" : "text-slate-400 hover:text-slate-200"}`}>
            2D Iso / Plan Blueprint
          </button>
          <button type="button" onClick={() => { setTab("eit"); setCollapsed(false); }} className={`rounded px-2 py-0.5 font-medium ${tab === "eit" && !collapsed ? "bg-amber-600 text-white" : "text-slate-400 hover:text-slate-200"}`}>
            EIT Benchmark{props.eitProject ? ` (${props.eitProject.lines.length})` : ""}
          </button>
        </div>
        <button type="button" onClick={() => setCollapsed((c) => !c)} className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700">
          {collapsed ? "Expand Dock" : "Collapse"}
        </button>
      </div>

      {!collapsed && (
        <div className="p-2.5">
          {tab === "author" && (
            <div className="space-y-2">
              {authError && <div className="rounded bg-rose-950/70 px-2 py-1 text-[11px] text-rose-200">{authError}</div>}
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4 2xl:grid-cols-7 text-[11px]">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">From Node</span>
                  <select value={validFrom} onChange={(e) => setFromNodeId(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px]">
                    {props.network.nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">Axis &amp; Length (m)</span>
                  <div className="flex gap-1">
                    <select value={axis} onChange={(e) => setAxis(e.target.value as typeof axis)} className="rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono text-[11px]">
                      {(["+X", "-X", "+Y", "-Y", "+Z", "-Z"] as const).map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                    <input type="number" step="any" min={0.1} value={runLenM} onChange={(e) => setRunLenM(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px]" />
                  </div>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                    <span className="truncate">NPS ({odMm}×{wallMm})</span>
                    <button type="button" onClick={() => { setCustomDims((v) => !v); setCustomOdMm(tableOdMm); setCustomWallMm(tableWallMm); }} className="shrink-0 text-sky-400 underline">
                      {customDims ? "Std" : "Exact"}
                    </button>
                  </span>
                  <div className="flex gap-1">
                    {!customDims ? (
                      <>
                        <select value={schedRow?.nps ?? nps} onChange={(e) => { setNps(e.target.value); const r = props.schedules.find((s) => s.nps === e.target.value); if (r) { setCustomOdMm(r.odMm); setCustomWallMm(r.wallsMm[sch] ?? Object.values(r.wallsMm)[0] ?? wallMm); } }} className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono text-[11px]">
                          {props.schedules.map((s) => <option key={s.nps} value={s.nps}>{s.nps}"</option>)}
                        </select>
                        <select value={resolvedSch} onChange={(e) => { setSch(e.target.value); if (walls[e.target.value]) setCustomWallMm(walls[e.target.value]); }} className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono text-[11px]">
                          {Object.keys(walls).map((w) => <option key={w} value={w}>{w}</option>)}
                        </select>
                      </>
                    ) : (
                      <>
                        <input type="number" step="any" value={customOdMm} onChange={(e) => setCustomOdMm(Number(e.target.value))} title="Exact OD (mm)" className="w-1/2 rounded border border-sky-700 bg-slate-950 px-1 py-1 font-mono text-[11px]" />
                        <input type="number" step="any" value={customWallMm} onChange={(e) => setCustomWallMm(Number(e.target.value))} title="Exact Wall t (mm)" className="w-1/2 rounded border border-sky-700 bg-slate-950 px-1 py-1 font-mono text-[11px]" />
                      </>
                    )}
                  </div>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">Phase &amp; Density</span>
                  <div className="flex gap-1">
                    <select value={phase} onChange={(e) => {
                      const next = e.target.value as FluidPhase;
                      setPhase(next);
                      setViscosity(next === "liquid" ? 1e-3 : next === "two_phase" ? 2e-4 : 1.5e-5);
                      setSoundMs(next === "liquid" ? 1293 : next === "two_phase" ? 310 : 420);
                    }} className="rounded border border-slate-700 bg-slate-950 px-1 py-1 text-[11px]">
                      <option value="gas">Gas</option>
                      <option value="liquid">Liq</option>
                      <option value="two_phase">2-Ph</option>
                    </select>
                    <input type="number" step="any" value={density} onChange={(e) => setDensity(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px]" />
                  </div>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">Flow ({flowMode === "mfr" ? `${resolvedVel.toFixed(4)} m/s` : "v m/s"}) / μ</span>
                  <div className="flex gap-1">
                    <select value={flowMode} onChange={(e) => setFlowMode(e.target.value as "vel" | "mfr")} className="rounded border border-slate-700 bg-slate-950 px-1 py-1 text-[10px]">
                      <option value="vel">m/s</option>
                      <option value="mfr">kg/h</option>
                    </select>
                    {flowMode === "mfr" ? (
                      <input type="number" step="any" value={massKgHr} onChange={(e) => setMassKgHr(Number(e.target.value))} className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono text-[11px]" />
                    ) : (
                      <input type="number" step="any" value={velocity} onChange={(e) => setVelocity(Number(e.target.value))} className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono text-[11px]" />
                    )}
                    <input type="number" step="any" value={viscosity} onChange={(e) => setViscosity(Math.max(0, Number(e.target.value)))} className="w-1/3 rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono text-[10px]" title="Dynamic Viscosity (Pa.s)" />
                  </div>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input type="checkbox" checked={autoSpanSupport} onChange={(e) => setAutoSpanSupport(e.target.checked)} />
                      AutoSpan ({resolvedSupport}) / P,c
                    </label>
                  </span>
                  <div className="flex gap-1">
                    {!autoSpanSupport && (
                      <select value={support} onChange={(e) => setSupport(e.target.value as PipingSupportClass)} className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 text-[10px]">
                        <option value="stiff">Stiff</option><option value="medium_stiff">MedStf</option><option value="medium">Med</option><option value="flexible">Flex</option>
                      </select>
                    )}
                    <input type="number" step="any" value={pressureBar} onChange={(e) => setPressureBar(Number(e.target.value))} className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono text-[10px]" title="Operating Pressure (bar)" />
                    <input type="number" step="any" value={soundMs} onChange={(e) => setSoundMs(Number(e.target.value))} className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono text-[10px]" title="Speed of Sound c (m/s)" />
                  </div>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">End Fitting &amp; Tag</span>
                  <div className="flex gap-1">
                    <select value={endKind} onChange={(e) => setEndKind(e.target.value as PipingNodeKind)} className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1 py-1 text-[11px]">
                      {(["tee", "elbow", "reducer", "valve", "psv", "flange", "dead_leg", "sbc", "anchor", "guide"] as const).map((k) => <option key={k} value={k}>{k}</option>)}
                    </select>
                    <input placeholder="Tag" value={endLabel} onChange={(e) => setEndLabel(e.target.value)} className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-[11px]" />
                  </div>
                </label>
                <div className="flex items-end gap-1">
                  <button type="button" onClick={handleExtrude} className="w-full rounded bg-amber-600 px-2 py-1.5 font-semibold text-white hover:bg-amber-500">
                    + Extrude Run
                  </button>
                </div>
              </div>

              {props.network.nodes.length >= 2 && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-1.5 text-[11px]">
                  <span className="text-[10px] font-semibold uppercase text-slate-400">Tie / Close Header:</span>
                  <select value={validTo} onChange={(e) => setConnectToId(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[11px]">
                    {props.network.nodes.map((n) => <option key={n.id} value={n.id}>To: {n.label}</option>)}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        setAuthError(null);
                        props.onConnectNodes(validFrom, validTo, {
                          npsLabel: `${schedRow?.nps ?? nps}"`, schedule: resolvedSch, outerDiameterMm: odMm, wallThicknessMm: wallMm,
                          fluidPhase: phase, fluidDensityKgM3: density, fluidVelocityMs: resolvedVel, speedOfSoundMs: soundMs,
                          fluidViscosityPaS: viscosity, operatingPressurePa: pressureBar * 1e5, supportClass: resolvedSupport,
                        });
                      } catch (e) { setAuthError(e instanceof Error ? e.message : String(e)); }
                    }}
                    className="rounded bg-slate-800 px-2.5 py-0.5 text-sky-300 hover:bg-slate-700"
                  >
                    + Connect {validFrom.slice(0, 8)} → {validTo.slice(0, 8)}
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === "paths" && (
            <div className="max-h-[175px] overflow-auto rounded border border-slate-800 bg-slate-950">
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead className="sticky top-0 bg-slate-900 text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="px-2 py-1">Source</th><th className="px-2 py-1">Target Junction</th><th className="px-2 py-1 text-right">Hops / L (m)</th>
                    <th className="px-2 py-1 text-right">L/D</th><th className="px-2 py-1 text-right">Arr. P_WL</th><th className="px-2 py-1 text-right">Limit dB</th><th className="px-2 py-1 text-right">AIV LOF</th>
                  </tr>
                </thead>
                <tbody>
                  {props.aivPaths.map((r) => (
                    <tr key={`${r.sourceNodeId}-${r.targetNodeId}`} onClick={() => props.onSelect("node", r.targetNodeId)} className="cursor-pointer border-b border-slate-900 hover:bg-slate-900">
                      <td className="px-2 py-1 text-slate-300">{r.sourceLabel}</td>
                      <td className="px-2 py-1 text-white">{r.targetLabel}</td>
                      <td className="px-2 py-1 text-right text-slate-400">{r.hops} / {r.pathLengthM}m</td>
                      <td className="px-2 py-1 text-right text-slate-400">{r.lOverD}</td>
                      <td className="px-2 py-1 text-right text-sky-300">{r.arrivingPwlDb}</td>
                      <td className="px-2 py-1 text-right text-slate-400">{r.limitDb}</td>
                      <td className={`px-2 py-1 text-right font-semibold ${r.band === "high" ? "text-rose-400" : r.band === "medium" ? "text-amber-300" : "text-emerald-300"}`}>{r.aivLof.toFixed(3)}</td>
                    </tr>
                  ))}
                  {props.aivPaths.length === 0 && (
                    <tr><td colSpan={7} className="px-3 py-3 text-center text-slate-500">No active AIV gas acoustic sources in network.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === "blueprint" && render2dSvg()}
          {tab === "eit" && (
            <EitBenchmarkTab
              eitProject={props.eitProject ?? null}
              network={props.network}
              report={props.report}
              empiricalEngine={props.empiricalEngine}
              pipingEngine={props.pipingEngine}
              onTriggerEitImport={props.onTriggerEitImport ?? (() => {})}
              onLoadEitBaseline={props.onLoadEitBaseline}
              onApplyEitNetwork={props.onApplyEitNetwork}
              onInspectEmpirical={props.onInspectEmpirical}
            />
          )}
        </div>
      )}
    </div>
  );
}
