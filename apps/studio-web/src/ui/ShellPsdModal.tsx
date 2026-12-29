import type {
  AivJunctionPsdInput,
  Bs7608WeldClass,
  HotspotExtrapInput,
  ShellPsdPort,
} from "@g3d/core-contracts";
import { useMemo, useState } from "react";
import { ShellModesBarChart, StressPsdChart } from "./ShellPsdCharts";

export interface ShellPsdModalProps {
  open: boolean;
  shellPsdEngine?: ShellPsdPort;
  onClose: () => void;
}

export function ShellPsdModal({ open, shellPsdEngine, onClose }: ShellPsdModalProps) {
  const [tab, setTab] = useState<"psd" | "modes" | "hotspot">("psd");

  const [aivIn, setAivIn] = useState<AivJunctionPsdInput>({
    outerDiameterMm: 508.0, // 20" Sch 20 flare header (D/t ~ 53)
    wallThicknessMm: 9.53,
    unsupportedLengthM: 2.2,
    soundPowerPwlDb: 162.0,
    gasDensityKgM3: 14.0,
    speedOfSoundMs: 420.0,
    dampingRatio: 0.015,
    weldClass: "F2",
    scf: 1.6,
    exposureHours: 24.0, // 24-hour blowdown fatigue life check
  });

  const [hsIn, setHsIn] = useState<HotspotExtrapInput>({
    sigma04tMpa: 132.0,
    sigma10tMpa: 94.0,
    sigma09tMpa: 98.5,
    sigma14tMpa: 79.0,
  });

  const aivCheck=useMemo(()=>{try{return {value:shellPsdEngine?.evaluateAivJunctionPsd(aivIn)??null,error:null};}catch(e){return {value:null,error:String(e)};}},[shellPsdEngine,aivIn]);
  const aivOut=aivCheck.value;

  const hsCheck=useMemo(()=>{try{return {value:shellPsdEngine?.extrapolateHotspotStress(hsIn)??null,error:null};}catch(e){return {value:null,error:String(e)};}},[shellPsdEngine,hsIn]);
  const hsOut=hsCheck.value;

  if (!open) return null;

  return (
    <div role="dialog" aria-modal="true" aria-label="M4 Thin-Shell MITC4 & Modal PSD Dirlik Fatigue"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-white">AIV analytical shell/PSD fatigue screening (not MITC4 FEA)</span>
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
              <button type="button" onClick={() => setTab("psd")} className={`rounded px-2.5 py-0.5 ${tab === "psd" ? "bg-rose-600 text-white" : "text-slate-400"}`}>
                Modal PSD &amp; Dirlik
              </button>
              <button type="button" onClick={() => setTab("modes")} className={`rounded px-2.5 py-0.5 ${tab === "modes" ? "bg-sky-600 text-white" : "text-slate-400"}`}>
                Shell Modes (n,m)
              </button>
              <button type="button" onClick={() => setTab("hotspot")} className={`rounded px-2.5 py-0.5 ${tab === "hotspot" ? "bg-amber-600 text-white" : "text-slate-400"}`}>
                Weld Hot-Spot (IIW)
              </button>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700">Close</button>
        </div>

        <div className="px-4 py-2 text-amber-300 text-xs">Analytical thin-cylinder modes, assumed modal stress coupling and shaped PSD; no qualified local-junction fatigue or code claim. {tab==="hotspot"?hsCheck.error:aivCheck.error}</div><div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          {tab !== "hotspot" ? (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">
                  Thin-Wall Pipe Header &amp; AIV Acoustic Source
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5"><span className="text-slate-400">Header OD (mm)</span>
                    <input type="number" step={10} value={aivIn.outerDiameterMm} onChange={(e) => setAivIn({ ...aivIn, outerDiameterMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Wall t (mm)</span>
                    <input type="number" step={0.5} value={aivIn.wallThicknessMm} onChange={(e) => setAivIn({ ...aivIn, wallThicknessMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Span L (m)</span>
                    <input type="number" step={0.2} value={aivIn.unsupportedLengthM} onChange={(e) => setAivIn({ ...aivIn, unsupportedLengthM: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Sound P_WL (dB)</span>
                    <input type="number" step={1} value={aivIn.soundPowerPwlDb} onChange={(e) => setAivIn({ ...aivIn, soundPowerPwlDb: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Damping ζ</span>
                    <input type="number" step={0.005} value={aivIn.dampingRatio} onChange={(e) => setAivIn({ ...aivIn, dampingRatio: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
<label className="space-y-0.5"><span className="text-slate-400">Gas density (kg/m3)</span><input aria-label="Gas density (kg/m3)" type="number" step="any" value={aivIn.gasDensityKgM3} onChange={e=>setAivIn({...aivIn,gasDensityKgM3:Number(e.target.value)})} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>
<label className="space-y-0.5"><span className="text-slate-400">Sound speed (m/s)</span><input aria-label="Sound speed (m/s)" type="number" step="any" value={aivIn.speedOfSoundMs} onChange={e=>setAivIn({...aivIn,speedOfSoundMs:Number(e.target.value)})} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Weld SCF</span>
                    <input type="number" step={0.1} value={aivIn.scf} onChange={(e) => setAivIn({ ...aivIn, scf: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">BS 7608 Class</span>
                    <select value={aivIn.weldClass} onChange={(e) => setAivIn({ ...aivIn, weldClass: e.target.value as Bs7608WeldClass })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                      {(["D", "E", "F", "F2", "G", "W"] as const).map((c) => <option key={c} value={c}>Class {c}</option>)}
                    </select></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Exposure (hrs)</span>
                    <input type="number" step={1} value={aivIn.exposureHours} onChange={(e) => setAivIn({ ...aivIn, exposureHours: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>

                {aivOut && (
                  <div className="rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px] text-slate-300">
                    <div>D/t = {aivOut.shellModes.dOverT} · Ring Freq = {aivOut.shellModes.ringFrequencyHz} Hz</div>
                    <div>Internal Wall Acoustic p_rms = {aivOut.acousticRmsPressurePa.toLocaleString()} Pa</div><div>Pressure PSD integral: {aivOut.acousticPsdVariancePa2?.toExponential(5)} Pa²; target {aivOut.acousticTargetVariancePa2?.toExponential(5)} Pa²</div>
                    <div>Modes in 500–2500 Hz AIV Band: <span className="text-rose-300">{aivOut.shellModes.aivBandModeCount}</span></div>
                  </div>
                )}
              </div>

              <div className="space-y-3 md:col-span-7">
                {aivOut && tab === "psd" && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Broadband Stress PSD &amp; Dirlik Rainflow Fatigue</span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${aivOut.psdFatigue.passesDirlik ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                        {aivOut.psdFatigue.passesDirlik ? "SCREEN ≤ 1 — NOT QUALIFIED" : "SCREEN > 1 — INVESTIGATE"}
                      </span>
                    </div>
                    <StressPsdChart spectrum={aivOut.psdFatigue.spectrum} />
                    <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                      <div>1σ RMS Stress: <span className="text-sky-300">{aivOut.psdFatigue.rmsStressMpa.toFixed(2)} MPa</span></div>
                      <div>3σ Peak Stress: <span className="text-amber-300">{aivOut.psdFatigue.peak3SigmaStressMpa.toFixed(2)} MPa</span></div>
                      <div>Dirlik Life: <span className={aivOut.psdFatigue.passesDirlik ? "text-emerald-300" : "text-rose-300"}>
                        {aivOut.psdFatigue.dirlikLifeHours > 1e6 ? "> 1e6 hrs" : `${aivOut.psdFatigue.dirlikLifeHours.toFixed(1)} hrs`}
                      </span></div>
                      <div>Rayleigh Life (NB): <span className="text-slate-300">
                        {aivOut.psdFatigue.rayleighLifeHours > 1e6 ? "> 1e6 hrs" : `${aivOut.psdFatigue.rayleighLifeHours.toFixed(1)} hrs`}
                      </span></div>
                      <div>Dirlik Damage D: <span className="text-slate-200">{aivOut.psdFatigue.dirlikDamage.toExponential(2)}</span></div>
                      <div>Irregularity γ / E[0]: <span className="text-slate-300">{aivOut.psdFatigue.irregularityFactorGamma.toFixed(3)} · {aivOut.psdFatigue.zeroCrossingFreqHz.toFixed(0)} Hz</span></div>
                    </div>
                  </>
                )}

                {aivOut && tab === "modes" && (
                  <>
                    <div className="font-semibold text-slate-200">Circumferential Shell Lobar Modes (n, m)</div>
                    <ShellModesBarChart modes={aivOut.shellModes.modes} />
                    <div className="grid max-h-36 grid-cols-3 gap-1.5 overflow-y-auto rounded border border-slate-800 bg-slate-950/80 p-2 font-mono text-[10px]">
                      {aivOut.shellModes.modes.slice(0, 12).map((m) => (
                        <div key={`${m.circOrderN}_${m.axialOrderM}`} className={`rounded px-2 py-1 ${m.inAivBand ? "bg-rose-950/60 text-rose-200" : "bg-slate-900 text-slate-300"}`}>
                          (n={m.circOrderN}, m={m.axialOrderM}): <strong>{m.frequencyHz} Hz</strong>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                  IIW / DNV-RP-C203 Surface Stress Samples (MPa)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5"><span className="text-slate-400">σ @ 0.4t (MPa)</span>
                    <input type="number" step={1} value={hsIn.sigma04tMpa} onChange={(e) => setHsIn({ ...hsIn, sigma04tMpa: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">σ @ 1.0t (MPa)</span>
                    <input type="number" step={1} value={hsIn.sigma10tMpa} onChange={(e) => setHsIn({ ...hsIn, sigma10tMpa: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">σ @ 0.9t (Quad)</span>
                    <input type="number" step={1} value={hsIn.sigma09tMpa ?? 0} onChange={(e) => setHsIn({ ...hsIn, sigma09tMpa: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">σ @ 1.4t (Quad)</span>
                    <input type="number" step={1} value={hsIn.sigma14tMpa ?? 0} onChange={(e) => setHsIn({ ...hsIn, sigma14tMpa: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>
              </div>

              <div className="space-y-3 md:col-span-7">
                {hsOut && (
                  <div className="space-y-2.5 rounded border border-slate-800 bg-slate-950/80 p-4 font-mono text-xs">
                    <div className="font-semibold text-amber-300">Weld-Toe Extrapolated Hot-Spot Stress</div>
                    <div className="flex justify-between"><span>Linear (1.67·σ₀.₄t − 0.67·σ₁.₀t):</span><span className="text-sky-300">{hsOut.linearHotspotMpa.toFixed(2)} MPa</span></div>
                    <div className="flex justify-between"><span>Quadratic (2.52·σ₀.₄t − 2.24·σ₀.₉t + 0.72·σ₁.₄t):</span><span className="text-emerald-300">{hsOut.quadraticHotspotMpa?.toFixed(2) ?? "—"} MPa</span></div>
                    <div className="flex justify-between border-t border-slate-800 pt-2 text-sm font-bold">
                      <span>Governing Structural Hot-Spot σ_hs:</span>
                      <span className="text-rose-300">{hsOut.governingHotspotMpa.toFixed(2)} MPa</span>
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
