import type {
  Bs7608WeldClass,
  DynamicsCheckPort,
  FeaStudySpec,
  Generic3dDocument,
  SbcHarmonicInput,
  ThermowellSpec,
} from "@g3d/core-contracts";
import { useMemo, useState } from "react";
import { buildParametricSbcDocument, buildParametricThermowellDocument } from "./sbcPresets";

export interface SbcThermowellModalProps {
  open: boolean;
  dynamicsEngine?: DynamicsCheckPort;
  onClose: () => void;
  onBuild3dModel: (doc: Generic3dDocument, study: FeaStudySpec, label: string) => void;
}

function FrfSvgPlot({
  frf,
  naturalFreqHz,
  enduranceLimitMpa,
}: {
  frf: Array<{ frequencyHz: number; rootStressMpa: number }>;
  naturalFreqHz: number;
  enduranceLimitMpa: number;
}) {
  const w = 440, h = 180, padL = 42, padR = 14, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const fMin = frf[0]?.frequencyHz ?? 1;
  const fMax = frf[frf.length - 1]?.frequencyHz ?? 200;
  const yMax = Math.max(10, enduranceLimitMpa * 1.2, ...frf.map((p) => p.rootStressMpa * 2)) * 1.1;

  const sx = (f: number) => padL + ((f - fMin) / Math.max(1e-6, fMax - fMin)) * pw;
  const sy = (sRangeMpa: number) => padT + ph - (Math.min(yMax, Math.max(0, sRangeMpa)) / yMax) * ph;

  // Plot double-amplitude Stress Range (2 * amp) vs BS 7608 S0 limit
  const path = frf
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.frequencyHz).toFixed(1)},${sy(p.rootStressMpa * 2).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = padT + ph * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="9" fontFamily="monospace">
              {(yMax * t).toFixed(0)}
            </text>
          </g>
        );
      })}
      {/* BS 7608 S0 endurance limit */}
      <line x1={padL} y1={sy(enduranceLimitMpa)} x2={w - padR} y2={sy(enduranceLimitMpa)} stroke="#f59e0b" strokeWidth="1.3" strokeDasharray="4 3" />
      <text x={w - padR - 2} y={sy(enduranceLimitMpa) - 3} textAnchor="end" fill="#fbbf24" fontSize="9" fontFamily="monospace">
        BS 7608 S0 ({enduranceLimitMpa} MPa)
      </text>
      {/* Natural frequency marker */}
      {naturalFreqHz >= fMin && naturalFreqHz <= fMax && (
        <line x1={sx(naturalFreqHz)} y1={padT} x2={sx(naturalFreqHz)} y2={padT + ph} stroke="#f43f5e" strokeWidth="1.2" strokeDasharray="2 2" />
      )}
      <path d={path} fill="none" stroke="#38bdf8" strokeWidth="2" />
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="9" fontFamily="monospace">{fMin.toFixed(0)} Hz</text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="monospace">Frequency (Hz) — Stress Range Δσ (MPa)</text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">{fMax.toFixed(0)} Hz</text>
    </svg>
  );
}

export function SbcThermowellModal({ open, dynamicsEngine, onClose, onBuild3dModel }: SbcThermowellModalProps) {
  const [tab, setTab] = useState<"sbc" | "thermowell">("sbc");

  const [sbcIn, setSbcIn] = useState<SbcHarmonicInput>({
    branchOdMm: 60.3,
    branchWallMm: 3.91,
    overhangLengthM: 0.38,
    cantileverMassKg: 12.0,
    bracedTwoPlanes: false,
    weldClass: "F2",
    scf: 1.4,
    mainlineVelocityRmsMmS: 12.0,
    dampingRatio: 0.02,
    freqMinHz: 5,
    freqMaxHz: 150,
    designLifeYears: 20,
  });

  const [twIn, setTwIn] = useState<ThermowellSpec>({
    insertionLengthM: 0.22,
    rootOdMm: 26.0,
    tipOdMm: 18.0,
    boreIdMm: 6.6,
    youngsModulusPa: 193e9,
    metalDensityKgM3: 8000,
    fluidVelocityMs: 16.0,
    fluidDensityKgM3: 32.0,
    fluidViscosityPaS: 1.5e-5,
    dampingRatio: 0.0005,
  });

  const sbcCheck=useMemo(()=>{try{return {value:dynamicsEngine?.evaluateSbcHarmonic(sbcIn)??null,error:null};}catch(e){return {value:null,error:String(e)};}},[dynamicsEngine,sbcIn]); const sbcOut=sbcCheck.value;
  const twCheck=useMemo(()=>{try{return {value:dynamicsEngine?.evaluateThermowell(twIn)??null,error:null};}catch(e){return {value:null,error:String(e)};}},[dynamicsEngine,twIn]); const twOut=twCheck.value;

  if (!open) return null;

  return (
    <div role="dialog" aria-modal="true" aria-label="M1 SBC Harmonic & Thermowell Analyzer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-white">SBC / thermowell analytical screening</span>
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
              <button type="button" onClick={() => setTab("sbc")} className={`rounded px-2.5 py-0.5 ${tab === "sbc" ? "bg-sky-600 text-white" : "text-slate-400"}`}>
                SBC Base-Excitation + BS 7608
              </button>
              <button type="button" onClick={() => setTab("thermowell")} className={`rounded px-2.5 py-0.5 ${tab === "thermowell" ? "bg-emerald-600 text-white" : "text-slate-400"}`}>
                Thermowell (ASME PTC 19.3 TW)
              </button>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700">Close</button>
        </div>

        <div className="px-4 py-2 text-amber-300 text-xs">Analytical SDOF and approximate thermowell estimates; assumed brace/stress factors and unqualified weld curves. Geometry draft does not reproduce bore, exact mass or mounting; bind actual supports and complete geometry before solving. {tab==="sbc"?sbcCheck.error:twCheck.error}</div><div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          {tab === "sbc" ? (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">SBC Branch &amp; Excitation Inputs</div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5"><span className="text-slate-400">Branch OD (mm)</span>
                    <input type="number" step={0.1} value={sbcIn.branchOdMm} onChange={(e) => setSbcIn({ ...sbcIn, branchOdMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Wall t (mm)</span>
                    <input type="number" step={0.1} value={sbcIn.branchWallMm} onChange={(e) => setSbcIn({ ...sbcIn, branchWallMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Overhang L (m)</span>
                    <input type="number" step={0.02} value={sbcIn.overhangLengthM} onChange={(e) => setSbcIn({ ...sbcIn, overhangLengthM: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Valve Mass (kg)</span>
                    <input type="number" step={0.5} value={sbcIn.cantileverMassKg} onChange={(e) => setSbcIn({ ...sbcIn, cantileverMassKg: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Base Vel (mm/s RMS)</span>
                    <input type="number" step={1} value={sbcIn.mainlineVelocityRmsMmS} onChange={(e) => setSbcIn({ ...sbcIn, mainlineVelocityRmsMmS: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Damping ζ</span>
                    <input type="number" step={0.005} value={sbcIn.dampingRatio} onChange={(e) => setSbcIn({ ...sbcIn, dampingRatio: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">BS 7608 Class</span>
                    <select value={sbcIn.weldClass} onChange={(e) => setSbcIn({ ...sbcIn, weldClass: e.target.value as Bs7608WeldClass })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                      {(["D", "E", "F", "F2", "G", "W"] as const).map((c) => <option key={c} value={c}>Class {c}</option>)}
                    </select></label>
<label className="space-y-0.5"><span className="text-slate-400">SBC sweep minimum (Hz)</span><input aria-label="SBC sweep minimum (Hz)" type="number" step="any" value={sbcIn.freqMinHz} onChange={e=>setSbcIn({...sbcIn,freqMinHz:Number(e.target.value)})} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>
<label className="space-y-0.5"><span className="text-slate-400">SBC sweep maximum (Hz)</span><input aria-label="SBC sweep maximum (Hz)" type="number" step="any" value={sbcIn.freqMaxHz} onChange={e=>setSbcIn({...sbcIn,freqMaxHz:Number(e.target.value)})} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>
<label className="space-y-0.5"><span className="text-slate-400">Design life (years)</span><input aria-label="Design life (years)" type="number" step="any" value={sbcIn.designLifeYears} onChange={e=>setSbcIn({...sbcIn,designLifeYears:Number(e.target.value)})} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Weld SCF</span>
                    <input type="number" step={0.1} value={sbcIn.scf} onChange={(e) => setSbcIn({ ...sbcIn, scf: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>

                <label className="flex items-center gap-2 pt-1 text-slate-200">
                  <input type="checkbox" checked={sbcIn.bracedTwoPlanes} onChange={(e) => setSbcIn({ ...sbcIn, bracedTwoPlanes: e.target.checked })} />
                  2-Plane Diagonal SBC Brace to Mainline
                </label>

                <button
                  type="button"
                  onClick={() => {
                    const built = buildParametricSbcDocument({ branchOdMm: sbcIn.branchOdMm, overhangLengthM: sbcIn.overhangLengthM });
                    onBuild3dModel(built.document,{...built.study,constraints:[],name:"SBC schematic geometry — rebind physical supports"},`SBC geometry-only draft ${sbcIn.branchOdMm}mm`);
                  }}
                  className="mt-2 w-full rounded bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500"
                >
                  Generate schematic SBC geometry — not analysis-equivalent → Simulate
                </button>
              </div>

              <div className="space-y-3 md:col-span-7">
                {sbcOut && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Harmonic Base-Excitation FRF &amp; BS 7608 Fatigue</span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${sbcOut.fatigue.passes ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                        {sbcOut.fatigue.passes ? "SCREEN ≤ 1 — NOT QUALIFIED" : "SCREEN > 1 — INVESTIGATE"}
                      </span>
                    </div>

                    <FrfSvgPlot frf={sbcOut.frf} naturalFreqHz={sbcOut.naturalFreqHz} enduranceLimitMpa={sbcOut.fatigue.enduranceLimitMpa} />

                    <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                      <div>Cantilever f1: <span className="text-sky-300">{sbcOut.naturalFreqHz.toFixed(1)} Hz</span></div>
                      <div>Peak Tip Disp: <span className="text-sky-300">{sbcOut.peakTipDispMm.toFixed(3)} mm</span></div>
                      <div>Stress Range Δσ: <span className="text-amber-300">{sbcOut.fatigue.effectiveStressRangeMpa.toFixed(2)} MPa</span></div>
                      <div>Endurance S0: <span className="text-slate-300">{sbcOut.fatigue.enduranceLimitMpa} MPa</span></div>
                      <div>Fatigue Life: <span className={sbcOut.fatigue.passes ? "text-emerald-300" : "text-rose-300"}>
                        {sbcOut.fatigue.infiniteLife ? "Infinite (>1e13 cyc)" : `${sbcOut.fatigue.fatigueLifeHours < 8760 ? `${sbcOut.fatigue.fatigueLifeHours.toFixed(1)} hrs` : `${sbcOut.fatigue.fatigueLifeYears.toFixed(2)} yrs`}`}
                      </span></div>
                      <div>20-Yr Damage D: <span className="text-slate-200">{sbcOut.fatigue.damageRatioAtDesignLife.toExponential(2)}</span></div>
                    </div>
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">Thermowell approximate geometry &amp; flow</div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5"><span className="text-slate-400">Length L (m)</span>
                    <input type="number" step={0.01} value={twIn.insertionLengthM} onChange={(e) => setTwIn({ ...twIn, insertionLengthM: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Root OD A (mm)</span>
                    <input type="number" step={1} value={twIn.rootOdMm} onChange={(e) => setTwIn({ ...twIn, rootOdMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Tip OD B (mm)</span>
                    <input type="number" step={1} value={twIn.tipOdMm} onChange={(e) => setTwIn({ ...twIn, tipOdMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Bore ID d (mm)</span>
                    <input type="number" step={0.2} value={twIn.boreIdMm} onChange={(e) => setTwIn({ ...twIn, boreIdMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
<label className="space-y-0.5"><span className="text-slate-400">Thermowell Young modulus (Pa)</span><input aria-label="Thermowell Young modulus (Pa)" type="number" step="any" value={twIn.youngsModulusPa} onChange={e=>setTwIn({...twIn,youngsModulusPa:Number(e.target.value)})} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>
<label className="space-y-0.5"><span className="text-slate-400">Thermowell metal density (kg/m3)</span><input aria-label="Thermowell metal density (kg/m3)" type="number" step="any" value={twIn.metalDensityKgM3} onChange={e=>setTwIn({...twIn,metalDensityKgM3:Number(e.target.value)})} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>
<label className="space-y-0.5"><span className="text-slate-400">Fluid viscosity (Pa s)</span><input aria-label="Fluid viscosity (Pa s)" type="number" step="any" value={twIn.fluidViscosityPaS} onChange={e=>setTwIn({...twIn,fluidViscosityPaS:Number(e.target.value)})} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>
<label className="space-y-0.5"><span className="text-slate-400">Thermowell damping ratio</span><input aria-label="Thermowell damping ratio" type="number" step="any" value={twIn.dampingRatio} onChange={e=>setTwIn({...twIn,dampingRatio:Number(e.target.value)})} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Fluid Vel (m/s)</span>
                    <input type="number" step={1} value={twIn.fluidVelocityMs} onChange={(e) => setTwIn({ ...twIn, fluidVelocityMs: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Fluid ρ (kg/m³)</span>
                    <input type="number" step={5} value={twIn.fluidDensityKgM3} onChange={(e) => setTwIn({ ...twIn, fluidDensityKgM3: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const built = buildParametricThermowellDocument(twIn.insertionLengthM, twIn.rootOdMm, twIn.tipOdMm);
                    onBuild3dModel(built.document,{...built.study,constraints:[],name:"Thermowell envelope only — bore depth and mounting required"},`Thermowell geometry-only draft L=${(twIn.insertionLengthM*1000).toFixed(0)}mm`);
                  }}
                  className="mt-2 w-full rounded bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500"
                >
                  Generate solid envelope — bore/mounting not modelled → Simulate
                </button>
              </div>

              <div className="space-y-3 md:col-span-7">
                {twOut && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Vortex-Shedding &amp; Frequency Separation</span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${twOut.passesFrequencyLimit ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                        {twOut.passesFrequencyLimit ? "WITHIN SCREEN — NOT PTC QUALIFIED" : "FAIL RESONANCE"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                      <div>Wake Freq fs: <span className="text-amber-300">{twOut.wakeFrequencyHz} Hz</span></div>
                      <div>Natural Freq fn (fluid): <span className="text-sky-300">{twOut.naturalFreqInFluidHz} Hz</span></div>
                      <div>Frequency Ratio fs/fn: <span className={twOut.passesFrequencyLimit ? "text-emerald-300" : "text-rose-300"}>{twOut.frequencyRatioFsFn}</span></div>
                      <div>Scranton Number Ns: <span className="text-slate-200">{twOut.scrantonNumber}</span></div>
                      <div>Reynolds Number: <span className="text-slate-300">{twOut.reynoldsNumber.toLocaleString()}</span></div>
                      <div>Steady Drag Stress: <span className="text-slate-300">{twOut.steadyDragStressMpa} MPa</span></div>
                    </div>

                    <div className={`rounded border p-2.5 font-mono text-[11px] ${twOut.passesFrequencyLimit ? "border-emerald-800 bg-emerald-950/40 text-emerald-200" : "border-rose-800 bg-rose-950/50 text-rose-200"}`}>
                      {twOut.summary}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
