import {CompressibleCavityControlPanel} from "./CompressibleCavityControlPanel";
import {EquilibriumFlashPanel} from "./EquilibriumFlashPanel";
import {SignedWeldGaugePanel} from "./SignedWeldGaugePanel";
import {SurfaceTractionPanel} from "./SurfaceTractionPanel";
import {ReviewedPressureFieldPanel} from "./ReviewedPressureFieldPanel";
import {ReviewedForceSpectrumPanel} from "./ReviewedForceSpectrumPanel";
import {ElbowPlugMomentumPanel} from "./ElbowPlugMomentumPanel";
import type {
  AcousticElementSpec,
  FluidDynamicsPort,
  OutletAcousticBcKind,
  PipeSpanModalSpec,
} from "@g3d/core-contracts";
import { useEffect, useMemo, useState } from "react";
import { AcousticPulsationChart, WaterHammerChart } from "./FluidDynamicsCharts";

export interface FluidDynamicsModalProps {
  open: boolean;
  initialTab?: "tmm"|"moc"|"beam"|"plug"|"forceSpectrum"|"pressureField"|"surfaceTraction";
  fluidEngine?: FluidDynamicsPort;
  onClose: () => void;
}

export function FluidDynamicsModal({ open, initialTab="tmm", fluidEngine, onClose }: FluidDynamicsModalProps) {
  const [tab, setTab] = useState<"tmm" | "moc" | "beam" | "plug" | "forceSpectrum" | "pressureField" | "surfaceTraction" | "weldGauge">(initialTab);
  useEffect(() => { if (open && initialTab) setTab(initialTab); }, [open, initialTab]);

  // Tab 1: 1D Acoustic Pulsation TMM (API 618 / BPF / Dead-Leg)
  const [tmmLenM, setTmmLenM] = useState(12.0);
  const [tmmIdMm, setTmmIdMm] = useState(202.7);
  const [tmmSoundMs, setTmmSoundMs] = useState(410);
  const [tmmRho, setTmmRho] = useState(24);
  const [tmmLineBar, setTmmLineBar] = useState(35);
  const [tmmFlowM3s, setTmmFlowM3s] = useState(0.015);
  const [tmmOutlet, setTmmOutlet] = useState<OutletAcousticBcKind>("open");
  const [useDampener, setUseDampener] = useState(false);
  const [bottleM3, setBottleM3] = useState(0.45);
  const [useOrifice, setUseOrifice] = useState(false);
  const [useDeadLeg, setUseDeadLeg] = useState(false);
  const [deadLegM, setDeadLegM] = useState(2.2);

  // Tab 2: 1D Liquid Water Hammer MOC + Coupled Modal Transient Newmark-Beta
  const [mocLenM, setMocLenM] = useState(450);
  const [mocIdMm, setMocIdMm] = useState(254);
  const [mocWallMm, setMocWallMm] = useState(9.27);
  const [mocResBar, setMocResBar] = useState(8);
  const [mocVelMs, setMocVelMs] = useState(2.4);
  const [mocCloseS, setMocCloseS] = useState(0.25);
  const [mocPipeFreqHz, setMocPipeFreqHz] = useState(12.0);
  const [mocDamping, setMocDamping] = useState(0.03);

  // Tab 3: Timoshenko Pipe Span Modal + ASME B31.3 Elbow SIF
  const [spanSpec, setSpanSpec] = useState<PipeSpanModalSpec>({
    spanLengthM: 6.0,
    outerDiameterMm: 219.1,
    wallThicknessMm: 8.18,
    bendRadiusM: 0.305,
    youngsModulusPa: 200e9,
    poissonsRatio: 0.3,
    metalDensityKgM3: 7850,
    fluidDensityKgM3: 1000,
    insulationMassKgM: 6.0,
    boundaryType: "pinned_pinned",
  });

  const tmmOut = useMemo(() => {
    if (!fluidEngine) return null;
    const elements: AcousticElementSpec[] = [];
    if (useDampener) elements.push({ kind: "volume_bottle", volumeM3: bottleM3 });
    if (useOrifice) elements.push({ kind: "orifice", resistancePaSM3: 2.5e5 });
    elements.push({ kind: "pipe", lengthM: tmmLenM * 0.5, innerDiameterMm: tmmIdMm, dampingFactor: 0.015 });
    if (useDeadLeg) elements.push({ kind: "closed_side_branch", lengthM: deadLegM, innerDiameterMm: tmmIdMm * 0.65 });
    elements.push({ kind: "pipe", lengthM: tmmLenM * 0.5, innerDiameterMm: tmmIdMm, dampingFactor: 0.015 });
    return fluidEngine.solveAcousticTmm({
      fluidDensityKgM3: tmmRho, speedOfSoundMs: tmmSoundMs, linePressurePa: tmmLineBar * 1e5,
      sourceFlowAmplitudeM3S: tmmFlowM3s, outletBc: tmmOutlet, elements,
      freqMinHz: 2, freqMaxHz: 80, numFreqSteps: 320,
    });
  }, [fluidEngine, tmmLenM, tmmIdMm, tmmSoundMs, tmmRho, tmmLineBar, tmmFlowM3s, tmmOutlet, useDampener, bottleM3, useOrifice, useDeadLeg, deadLegM]);

  const mocCoupled = useMemo(() => {
    if (!fluidEngine) return null;
    const moc = fluidEngine.solveWaterHammerMoc({
      pipeLengthM: mocLenM, innerDiameterMm: mocIdMm, wallThicknessMm: mocWallMm,
      pipeYoungsModulusPa: 200e9, fluidDensityKgM3: 1000, fluidBulkModulusPa: 2.15e9,
      darcyFriction: 0.018, reservoirPressurePa: mocResBar * 1e5, initialVelocityMs: mocVelMs,
      valveClosureTimeS: mocCloseS, simulationTimeS: Math.max(1.5, (4 * mocLenM) / 1100),
      numReaches: 30, vaporPressurePa: 2339,
    });
    const dtHist = moc.history.length > 1 ? moc.history[1].timeS - moc.history[0].timeS : moc.dtS;
    const transient = fluidEngine.solveModalTransient({
      modes: [{
        frequencyHz: mocPipeFreqHz, dampingRatio: mocDamping, modalMassKg: 450,
        forceParticipation: 1.0, dispScale: 1.0, stressScalePa: 1.8e9,
      }],
      dtS: Math.max(1e-4, dtHist),
      forceHistoryN: moc.history.map((p) => p.unbalancedThrustN),
    });
    return { moc, transient };
  }, [fluidEngine, mocLenM, mocIdMm, mocWallMm, mocResBar, mocVelMs, mocCloseS, mocPipeFreqHz, mocDamping]);

  const spanOut = useMemo(
    () => (fluidEngine ? fluidEngine.evaluatePipeSpanModal(spanSpec) : null),
    [fluidEngine, spanSpec]
  );

  if (!open) return null;

  return (
    <div role="dialog" aria-modal="true" aria-label="M3 Pulsation, Water Hammer & Pipe Beam Dynamics"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-white">M3: 1D Acoustics, Surge &amp; Pipe Beams</span>
            <div className="flex flex-wrap rounded border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
              <button type="button" onClick={() => setTab("tmm")} className={`rounded px-2.5 py-0.5 ${tab === "tmm" ? "bg-sky-600 text-white" : "text-slate-400"}`}>
                Pulsation (TMM)
              </button>
              <button type="button" onClick={() => setTab("moc")} className={`rounded px-2.5 py-0.5 ${tab === "moc" ? "bg-amber-600 text-white" : "text-slate-400"}`}>
                Water Hammer (MOC)
              </button>
              <button type="button" onClick={() => setTab("beam")} className={`rounded px-2.5 py-0.5 ${tab === "beam" ? "bg-emerald-600 text-white" : "text-slate-400"}`}>
                Pipe Beam Modal
              </button>
              <button type="button" onClick={()=>setTab("plug")} className="rounded px-2.5 py-0.5">Slug / phase source</button>
              <button type="button" onClick={()=>setTab("forceSpectrum")} className="rounded px-2.5 py-0.5">FIT force spectrum</button>
              <button type="button" onClick={()=>setTab("weldGauge")} className="rounded px-2.5 py-0.5">Weld gauge</button>
              <button type="button" onClick={()=>setTab("surfaceTraction")} className="rounded px-2.5 py-0.5">Surface traction</button>
              <button type="button" onClick={()=>setTab("pressureField")} className="rounded px-2.5 py-0.5">Cavitation / flash</button>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          {tab === "weldGauge" && <SignedWeldGaugePanel engine={fluidEngine}/>}
          {tab === "surfaceTraction" && <SurfaceTractionPanel engine={fluidEngine}/>}
          {tab === "pressureField" && <><ReviewedPressureFieldPanel engine={fluidEngine}/><CompressibleCavityControlPanel engine={fluidEngine}/><EquilibriumFlashPanel engine={fluidEngine}/></>}
          {tab === "forceSpectrum" && <ReviewedForceSpectrumPanel engine={fluidEngine}/>}
          {tab === "plug" && <ElbowPlugMomentumPanel engine={fluidEngine}/>}
          {tab === "tmm" && (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">1D Acoustic TMM (API 618 / BPF)</div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5"><span className="text-slate-400">Length L (m)</span>
                    <input type="number" step={0.5} value={tmmLenM} onChange={(e) => setTmmLenM(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Pipe ID (mm)</span>
                    <input type="number" step={1} value={tmmIdMm} onChange={(e) => setTmmIdMm(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Sound c (m/s)</span>
                    <input type="number" step={10} value={tmmSoundMs} onChange={(e) => setTmmSoundMs(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Density ρ (kg/m³)</span>
                    <input type="number" step={1} value={tmmRho} onChange={(e) => setTmmRho(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Line P (bar)</span>
                    <input type="number" step={1} value={tmmLineBar} onChange={(e) => setTmmLineBar(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Source Q0 (m³/s)</span>
                    <input type="number" step={0.002} value={tmmFlowM3s} onChange={(e) => setTmmFlowM3s(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>

                <label className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Outlet Boundary</span>
                  <select value={tmmOutlet} onChange={(e) => setTmmOutlet(e.target.value as OutletAcousticBcKind)} className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                    <option value="open">Open Vessel (P=0)</option>
                    <option value="closed">Closed Valve (Q=0)</option>
                    <option value="anechoic">Anechoic (Z=Zc)</option>
                  </select>
                </label>

                <div className="space-y-1.5 border-t border-slate-800 pt-2">
                  <label className="flex items-center justify-between text-slate-200">
                    <span className="flex items-center gap-2"><input type="checkbox" checked={useDampener} onChange={(e) => setUseDampener(e.target.checked)} />Snubber Bottle (m³)</span>
                    <input type="number" step={0.05} value={bottleM3} disabled={!useDampener} onChange={(e) => setBottleM3(Number(e.target.value))} className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono disabled:opacity-40" />
                  </label>
                  <label className="flex items-center gap-2 text-slate-200">
                    <input type="checkbox" checked={useOrifice} onChange={(e) => setUseOrifice(e.target.checked)} />
                    Acoustic Damping Orifice Plate
                  </label>
                  <label className="flex items-center justify-between text-slate-200">
                    <span className="flex items-center gap-2"><input type="checkbox" checked={useDeadLeg} onChange={(e) => setUseDeadLeg(e.target.checked)} />Dead-Leg Stub (m)</span>
                    <input type="number" step={0.1} value={deadLegM} disabled={!useDeadLeg} onChange={(e) => setDeadLegM(Number(e.target.value))} className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono disabled:opacity-40" />
                  </label>
                </div>
              </div>

              <div className="space-y-3 md:col-span-7">
                {tmmOut && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Acoustic Standing-Wave Spectrum</span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${tmmOut.passesApi618 ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                        {tmmOut.passesApi618 ? "PASS API 618" : "EXCEEDS API 618"}
                      </span>
                    </div>
                    <AcousticPulsationChart spectrum={tmmOut.spectrum} />
                    <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                      <div>Peak Pulsation: <span className="text-sky-300">{tmmOut.peakPulsationPct.toFixed(2)}% ({(tmmOut.peakPulsationPpPa / 1e5).toFixed(2)} bar p-p)</span></div>
                      <div>Peak Freq: <span className="text-amber-300">{tmmOut.peakFrequencyHz.toFixed(1)} Hz</span></div>
                      <div>Max Shaking Force: <span className="text-rose-300">{tmmOut.peakShakingForceN.toFixed(0)} N</span></div>
                      <div>Acoustic Modes: <span className="text-slate-300">{tmmOut.acousticModesHz.slice(0, 4).map((f) => `${f.toFixed(1)}`).join(", ") || "—"} Hz</span></div>
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          {tab === "moc" && (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Liquid Water Hammer (MOC + Newmark-β)</div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5"><span className="text-slate-400">Pipe Length (m)</span>
                    <input type="number" step={25} value={mocLenM} onChange={(e) => setMocLenM(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Pipe ID (mm)</span>
                    <input type="number" step={5} value={mocIdMm} onChange={(e) => setMocIdMm(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Wall t (mm)</span>
                    <input type="number" step={0.5} value={mocWallMm} onChange={(e) => setMocWallMm(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Reservoir P (bar)</span>
                    <input type="number" step={1} value={mocResBar} onChange={(e) => setMocResBar(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Velocity v0 (m/s)</span>
                    <input type="number" step={0.2} value={mocVelMs} onChange={(e) => setMocVelMs(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Valve Close tc (s)</span>
                    <input type="number" step={0.05} value={mocCloseS} onChange={(e) => setMocCloseS(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Pipe Mode f1 (Hz)</span>
                    <input type="number" step={1} value={mocPipeFreqHz} onChange={(e) => setMocPipeFreqHz(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Modal Damping ζ</span>
                    <input type="number" step={0.01} value={mocDamping} onChange={(e) => setMocDamping(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>
              </div>

              <div className="space-y-3 md:col-span-7">
                {mocCoupled && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Transient Pressure &amp; Structural DAF</span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${mocCoupled.moc.cavitationOccurred ? "bg-rose-950 text-rose-300" : "bg-emerald-950 text-emerald-300"}`}>
                        {mocCoupled.moc.cavitationOccurred ? "COLUMN SEPARATION" : "NO CAVITATION"}
                      </span>
                    </div>
                    <WaterHammerChart
                      history={mocCoupled.moc.history}
                      joukowskyTotalBar={mocResBar + mocCoupled.moc.joukowskySurgePa / 1e5}
                      transient={mocCoupled.transient.history}
                    />
                    <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                      <div>Wave Speed a: <span className="text-sky-300">{mocCoupled.moc.waveSpeedMs.toFixed(0)} m/s</span></div>
                      <div>Critical 2L/a: <span className="text-amber-300">{mocCoupled.moc.criticalTime2LaS.toFixed(3)} s</span></div>
                      <div>Peak Surge P: <span className="text-rose-300">{(mocCoupled.moc.peakPressurePa / 1e5).toFixed(2)} bar</span></div>
                      <div>Peak Axial Thrust: <span className="text-amber-300">{(mocCoupled.moc.peakThrustN / 1e3).toFixed(1)} kN</span></div>
                      <div className="col-span-2 text-amber-300">Legacy demonstration uses assumed modal mass/stress scale; not a reviewed structural model.</div><div>Illustrative modal DAF: <span className="text-emerald-300">{mocCoupled.transient.dynamicAmplificationFactor.toFixed(2)}×</span></div>
                      <div>Illustrative pipe disp: <span className="text-sky-300">{(mocCoupled.transient.peakDisplacementM * 1000).toFixed(2)} mm</span></div>
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          {tab === "beam" && (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">3D Timoshenko Pipe Span &amp; B31.3 Elbow</div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5"><span className="text-slate-400">Span Length (m)</span>
                    <input type="number" step={0.5} value={spanSpec.spanLengthM} onChange={(e) => setSpanSpec({ ...spanSpec, spanLengthM: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Pipe OD (mm)</span>
                    <input type="number" step={1} value={spanSpec.outerDiameterMm} onChange={(e) => setSpanSpec({ ...spanSpec, outerDiameterMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Wall t (mm)</span>
                    <input type="number" step={0.5} value={spanSpec.wallThicknessMm} onChange={(e) => setSpanSpec({ ...spanSpec, wallThicknessMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Fluid ρ (kg/m³)</span>
                    <input type="number" step={25} value={spanSpec.fluidDensityKgM3} onChange={(e) => setSpanSpec({ ...spanSpec, fluidDensityKgM3: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Bend R (m)</span>
                    <input type="number" step={0.05} value={spanSpec.bendRadiusM ?? 0.3} onChange={(e) => setSpanSpec({ ...spanSpec, bendRadiusM: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Support Ends</span>
                    <select value={spanSpec.boundaryType} onChange={(e) => setSpanSpec({ ...spanSpec, boundaryType: e.target.value as PipeSpanModalSpec["boundaryType"] })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                      <option value="pinned_pinned">Pinned-Pinned</option>
                      <option value="fixed_fixed">Fixed-Fixed</option>
                      <option value="fixed_pinned">Fixed-Pinned</option>
                      <option value="cantilever">Cantilever</option>
                    </select></label>
                </div>
              </div>

              <div className="space-y-3 md:col-span-7">
                {spanOut && (
                  <div className="space-y-2.5 rounded border border-slate-800 bg-slate-950/80 p-3.5 font-mono text-[11px]">
                    <div className="text-xs font-semibold text-emerald-300">Timoshenko Bending Modes (Fluid-Filled)</div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded bg-slate-900 p-2 text-center"><div className="text-[10px] text-slate-400">Mode 1</div><div className="text-sm font-bold text-sky-300">{spanOut.mode1Hz} Hz</div></div>
                      <div className="rounded bg-slate-900 p-2 text-center"><div className="text-[10px] text-slate-400">Mode 2</div><div className="text-sm font-bold text-sky-300">{spanOut.mode2Hz} Hz</div></div>
                      <div className="rounded bg-slate-900 p-2 text-center"><div className="text-[10px] text-slate-400">Mode 3</div><div className="text-sm font-bold text-sky-300">{spanOut.mode3Hz} Hz</div></div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 border-t border-slate-800 pt-2 text-slate-300">
                      <div>Total Mass/m: {spanOut.massPerMeterKgM} kg/m</div>
                      <div>Fluid Mass Share: {(spanOut.fluidMassRatio * 100).toFixed(1)}%</div>
                      <div>Cowper Shear κ: {spanOut.timoshenkoShearFactor}</div>
                      <div>B31.3 Char. h: {spanOut.b313CharacteristicH ?? "—"}</div>
                      <div>Elbow Flex k: <span className="text-amber-300">{spanOut.b313FlexibilityK ?? "—"}</span></div>
                      <div>Elbow SIF (i_i / i_o): <span className="text-rose-300">{spanOut.b313SifInPlane ?? "—"} / {spanOut.b313SifOutOfPlane ?? "—"}</span></div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
