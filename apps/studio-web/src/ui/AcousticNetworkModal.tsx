import type {
  AcousticNetworkPort,
  AcousticNetworkResult,
  AcousticNetworkSpec,
  CompressorCylinderSpec,
} from "@g3d/core-contracts";
import { useMemo, useState } from "react";
import { AcousticNetworkEditor, emptyAcousticNetwork, exportAcousticPhasors } from "./AcousticNetworkEditor";
import { AcousticTopologySvg } from "./AcousticTopologySvg";
import {
  BranchedPulsationSpectrumSvg,
  CompressorHarmonicsBarSvg,
  ReachShakingForcesBarSvg,
} from "./AcousticNetworkCharts";

export interface AcousticNetworkModalProps {
  open: boolean;
  acousticPort?: AcousticNetworkPort;
  onPushForcesToPipeStress?: (spec: AcousticNetworkSpec, res: AcousticNetworkResult) => void;
  onClose: () => void;
}

type NetworkPresetId = "twin_throw_header" | "helmholtz_snubber" | "looped_cooler_manifold";

function buildPresetNetwork(
  preset: NetworkPresetId,
  qSourceM3s: number,
  snubberVolM3: number,
  orificeRes: number,
  deadLegM: number,
  lineBar: number,
  soundMs: number,
  discreteFreqs: number[]
): AcousticNetworkSpec {
  if (preset === "helmholtz_snubber") {
    return {
      fluidDensityKgM3: 24,
      speedOfSoundMs: soundMs,
      linePressurePa: lineBar * 1e5,
      nodes: [
        { id: "N1_Bottle1", positionM: [0, 0, 0], bcKind: "internal", bottleVolumeM3: snubberVolM3 },
        { id: "N2_Bottle2", positionM: [1.1, 0, 0], bcKind: "internal", bottleVolumeM3: snubberVolM3 },
        { id: "N3_Header", positionM: [5.5, 0, 0], bcKind: "internal", deadLeg: deadLegM > 0 ? [deadLegM, 150] : undefined },
        { id: "N4_Exit", positionM: [10.0, 0, 0], bcKind: "anechoic", anechoicIdMm: 202.7 },
      ],
      pipes: [
        { id: "Choke_Tube", startNode: 0, endNode: 1, innerDiameterMm: 102.3, dampingFactor: 0.01 },
        { id: "Header_Run1", startNode: 1, endNode: 2, innerDiameterMm: 202.7, dampingFactor: 0.012 },
        { id: "Header_Run2", startNode: 2, endNode: 3, innerDiameterMm: 202.7, dampingFactor: 0.012 },
      ],
      orifices: orificeRes > 0 ? [{ id: "OR_1", startNode: 1, endNode: 2, resistancePaSM3: orificeRes }] : [],
      sources: [{ nodeIndex: 0, qReM3s: qSourceM3s, qImM3s: 0 }],
      freqMinHz: 4, freqMaxHz: 80, numFreqSteps: 300, discreteFreqsHz: discreteFreqs,
    };
  }

  if (preset === "looped_cooler_manifold") {
    return {
      fluidDensityKgM3: 24,
      speedOfSoundMs: soundMs,
      linePressurePa: lineBar * 1e5,
      nodes: [
        { id: "N0_CompDisch", positionM: [0, 0, 0], bcKind: "internal", bottleVolumeM3: snubberVolM3 > 0 ? snubberVolM3 : undefined },
        { id: "N1_SplitTee", positionM: [3.0, 0, 0], bcKind: "internal" },
        { id: "N2_CoolerA", positionM: [6.0, 1.8, 0], bcKind: "internal" },
        { id: "N3_CoolerB", positionM: [6.0, -1.8, 0], bcKind: "internal" },
        { id: "N4_MergeTee", positionM: [9.0, 0, 0], bcKind: "internal", deadLeg: deadLegM > 0 ? [deadLegM, 150] : undefined },
        { id: "N5_Scrubber", positionM: [13.5, 0, 0], bcKind: "open" },
      ],
      pipes: [
        { id: "Main_In", startNode: 0, endNode: 1, innerDiameterMm: 202.7, dampingFactor: 0.012 },
        { id: "LoopA_In", startNode: 1, endNode: 2, innerDiameterMm: 154.1, dampingFactor: 0.012 },
        { id: "LoopA_Out", startNode: 2, endNode: 4, innerDiameterMm: 154.1, dampingFactor: 0.012 },
        { id: "LoopB_In", startNode: 1, endNode: 3, innerDiameterMm: 154.1, dampingFactor: 0.012 },
        { id: "LoopB_Out", startNode: 3, endNode: 4, innerDiameterMm: 154.1, dampingFactor: 0.012 },
        { id: "Header_Out", startNode: 4, endNode: 5, innerDiameterMm: 202.7, dampingFactor: 0.012 },
      ],
      orifices: orificeRes > 0 ? [{ id: "OR_Exit", startNode: 4, endNode: 5, resistancePaSM3: orificeRes }] : [],
      sources: [{ nodeIndex: 0, qReM3s: qSourceM3s, qImM3s: 0 }],
      freqMinHz: 4, freqMaxHz: 80, numFreqSteps: 300, discreteFreqsHz: discreteFreqs,
    };
  }

  // twin_throw_header: 2 opposed compressor cylinders feeding a branched discharge bottle & dual-elbow run
  return {
    fluidDensityKgM3: 24,
    speedOfSoundMs: soundMs,
    linePressurePa: lineBar * 1e5,
    nodes: [
      { id: "Cyl_1", positionM: [0, 0, -1.2], bcKind: "internal" },
      { id: "Cyl_2", positionM: [0, 0, 1.2], bcKind: "internal" },
      { id: "Bottle", positionM: [1.5, 0, 0], bcKind: "internal", bottleVolumeM3: snubberVolM3 > 0 ? snubberVolM3 : undefined },
      { id: "Elbow_1", positionM: [5.5, 0, 0], bcKind: "internal", deadLeg: deadLegM > 0 ? [deadLegM, 150] : undefined },
      { id: "Elbow_2", positionM: [5.5, 3.5, 0], bcKind: "internal" },
      { id: "Vessel", positionM: [10.0, 3.5, 0], bcKind: "open" },
    ],
    pipes: [
      { id: "Nozzle_C1", startNode: 0, endNode: 2, innerDiameterMm: 128.2, dampingFactor: 0.012 },
      { id: "Nozzle_C2", startNode: 1, endNode: 2, innerDiameterMm: 128.2, dampingFactor: 0.012 },
      { id: "Run_Horiz", startNode: 2, endNode: 3, innerDiameterMm: 202.7, dampingFactor: 0.012 },
      { id: "Riser_Vert", startNode: 3, endNode: 4, innerDiameterMm: 202.7, dampingFactor: 0.012 },
      { id: "Run_Upper", startNode: 4, endNode: 5, innerDiameterMm: 202.7, dampingFactor: 0.012 },
    ],
    orifices: orificeRes > 0 ? [{ id: "OR_Disch", startNode: 2, endNode: 3, resistancePaSM3: orificeRes }] : [],
    sources: [
      { nodeIndex: 0, qReM3s: qSourceM3s * 0.5, qImM3s: 0 },
      { nodeIndex: 1, qReM3s: qSourceM3s * 0.5, qImM3s: 0 },
    ],
    freqMinHz: 4, freqMaxHz: 80, numFreqSteps: 300, discreteFreqsHz: discreteFreqs,
  };
}

export function AcousticNetworkModal({ open, acousticPort, onClose }: AcousticNetworkModalProps) {
  const [preset, setPreset] = useState<NetworkPresetId|"custom">("looped_cooler_manifold");
  const [customSpec,setCustomSpec]=useState(emptyAcousticNetwork);
  const [lineBar, setLineBar] = useState(40);
  const [soundMs, setSoundMs] = useState(410);
  const [snubberVolM3, setSnubberVolM3] = useState(0.25);
  const [orificeRes, setOrificeRes] = useState(0);
  const [deadLegM, setDeadLegM] = useState(2.0);

  // Reciprocating compressor cylinder inputs
  const [rpm, setRpm] = useState(600);
  const [boreMm, setBoreMm] = useState(220);
  const [strokeMm, setStrokeMm] = useState(160);
  const [throwCfg, setThrowCfg] = useState<"single" | "opposed_180" | "triplex_120">("opposed_180");
  const [doubleActing, setDoubleActing] = useState(true);

  const [wasmRes, setWasmRes] = useState<AcousticNetworkResult | null>(null);
  const [runSpeedSweep, setRunSpeedSweep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errText, setErrText] = useState<string | null>(null);

  const compSpec: CompressorCylinderSpec = useMemo(
    () => ({
      rpm, boreMm, strokeMm, rodDiameterMm: 55, conrodLengthMm: strokeMm * 3,
      doubleActing, clearanceFraction: 0.12, pressureRatio: 2.8, gamma: 1.3,
      throwPhasesDeg: throwCfg === "single" ? [0] : throwCfg === "opposed_180" ? [0, 180] : [0, 120, 240],
      maxHarmonicOrder: 6,
    }),
    [rpm, boreMm, strokeMm, doubleActing, throwCfg]
  );

  const compOut = useMemo(
    () => (acousticPort ? acousticPort.synthesizeCompressorHarmonics(compSpec) : null),
    [acousticPort, compSpec]
  );

  const netSpec = useMemo(() => {
    if(preset==="custom") return customSpec;
    const peakHarmonicQ = compOut
      ? Math.max(0.005, ...compOut.harmonics.map((h) => h.amplitudeM3s))
      : 0.015;
    const discFreqs = compOut ? compOut.harmonics.map((h) => h.frequencyHz) : [];
    return buildPresetNetwork(preset, peakHarmonicQ, snubberVolM3, orificeRes, deadLegM, lineBar, soundMs, discFreqs);
  }, [preset, customSpec, compOut, snubberVolM3, orificeRes, deadLegM, lineBar, soundMs]);

  const preview = useMemo(() => {try {return {result:acousticPort?.solveNetworkFastTs(netSpec)??null,error:null};} catch(e){return {result:null,error:String(e)};}},[acousticPort,netSpec]);
  const liveRes=preview.result;

  const speedSweepRes = useMemo(() => {
    if (!runSpeedSweep || !acousticPort || preset==="custom" || !liveRes) return null;
    try {
    return acousticPort.solveApi618SpeedSweepFastTs({
      network: netSpec, compressor: compSpec, injectionNodeIndex: 0,
      rpmMin: Math.max(120, Math.round(rpm * 0.8)), rpmMax: Math.round(rpm * 1.15), numRpmSteps: 14,
    }); } catch {return null;}
  }, [runSpeedSweep, acousticPort, netSpec, compSpec, rpm,preset,liveRes]);

  const shownRes = wasmRes ?? liveRes;
  if (!open) return null;

  const handleVerifyWasm = async () => {
    if (!acousticPort) return;
    setBusy(true); setErrText(null);
    try { setWasmRes(await acousticPort.solveNetworkWasm(netSpec)); }
    catch (err) { setErrText(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Vertical 1 V1.1 Branched 3D Acoustic Network Solver"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div>
            <span className="font-semibold text-white">Vertical 1 (V1.1): Branched &amp; Looped 3D Acoustic Network — Y(ω)P = Q</span>
            <span className="ml-2 rounded bg-indigo-950 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
              Approximate acoustic screening · common-frequency phasors
            </span>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12 md:overflow-hidden">
          <div className="min-h-0 space-y-2.5 md:col-span-5 md:overflow-y-auto md:pr-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">Branched Network Topology &amp; Snubbers</div>
            <select aria-label="Acoustic network preset" disabled={busy} value={preset} onChange={(e) => { setPreset(e.target.value as NetworkPresetId|"custom"); setWasmRes(null); }}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">
              <option value="custom">Custom network from blank</option>
              <option value="looped_cooler_manifold">Looped Parallel Cooler Manifold (6 nodes, 6 pipes)</option>
              <option value="twin_throw_header">Twin-Throw Compressor Header + 3D Riser (6 nodes)</option>
              <option value="helmholtz_snubber">API 618 Helmholtz Bottle–Choke–Bottle Snubber</option>
            </select>

            {preset==="custom"?<AcousticNetworkEditor spec={customSpec} locked={busy} change={s=>{setCustomSpec(s);setWasmRes(null);setErrText(null);}}/>:<fieldset disabled={busy} className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5"><span className="text-slate-400">Line P (bar)</span>
                <input type="number" step={2} value={lineBar} onChange={(e) => { setLineBar(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Sound c (m/s)</span>
                <input type="number" step={10} value={soundMs} onChange={(e) => { setSoundMs(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Bottle Vol (m³)</span>
                <input type="number" step={0.05} value={snubberVolM3} onChange={(e) => { setSnubberVolM3(Math.max(0, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Orifice R (Pa·s/m³)</span>
                <input type="number" step={50000} value={orificeRes} onChange={(e) => { setOrificeRes(Math.max(0, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Dead-Leg L (m)</span>
                <input type="number" step={0.2} value={deadLegM} onChange={(e) => { setDeadLegM(Math.max(0, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-purple-400">Reciprocating Compressor Cylinder</div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5"><span className="text-slate-400">Speed (RPM)</span>
                  <input type="number" step={30} value={rpm} onChange={(e) => { setRpm(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="space-y-0.5"><span className="text-slate-400">Throws / Phase</span>
                  <select value={throwCfg} onChange={(e) => { setThrowCfg(e.target.value as typeof throwCfg); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                    <option value="single">1-Throw (0°)</option>
                    <option value="opposed_180">2-Throw (0°/180°)</option>
                    <option value="triplex_120">3-Throw (0°/120°/240°)</option>
                  </select></label>
                <label className="space-y-0.5"><span className="text-slate-400">Bore (mm)</span>
                  <input type="number" step={10} value={boreMm} onChange={(e) => { setBoreMm(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="space-y-0.5"><span className="text-slate-400">Stroke (mm)</span>
                  <input type="number" step={10} value={strokeMm} onChange={(e) => { setStrokeMm(Number(e.target.value)); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              </div>
              <label className="flex items-center gap-2 text-amber-300">
                <input type="checkbox" checked={runSpeedSweep} onChange={(e) => setRunSpeedSweep(e.target.checked)} />
                API 618 Approach 3 Variable-Speed Sweep (80–115% RPM)
              </label>
              <label className="flex items-center gap-2 text-slate-300">
                <input type="checkbox" checked={doubleActing} onChange={(e) => { setDoubleActing(e.target.checked); setWasmRes(null); }} />
                Double-Acting Cylinder (Head-End + Crank-End)
              </label>
            </div>

            <p className="text-amber-300">Preset sweep uses a constant peak compressor-flow envelope, not individual operating orders.</p></fieldset>}
            <p className="rounded border border-amber-700 p-2 text-amber-200">Engineering authority: 1D acoustic screening only. Stress transfer held until common-frequency phase and physical structural targets are verified. Pressure-difference reach amplitudes are not total fitting forces.</p>
            {wasmRes&&<button type="button" onClick={()=>exportAcousticPhasors(netSpec,wasmRes)} className="w-full rounded bg-teal-700 px-2 py-1.5">Export signed common-frequency phasors (JSON)</button>}
            {preview.error&&<div role="alert" className="text-amber-200">{preview.error}</div>}
            <button type="button" disabled={busy} onClick={() => void handleVerifyWasm()}
              className="w-full rounded bg-indigo-600 py-2 font-semibold text-white hover:bg-indigo-500 disabled:opacity-40">
              {busy ? "Solving Parallel Sweep in Rust WASM..." : "Verify Full Network in Rust WASM (Rayon)"}
            </button>
            {errText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{errText}</div>}
          </div>

          <div className="min-h-0 space-y-2.5 md:col-span-7 md:overflow-y-auto md:pr-2">
            <AcousticTopologySvg spec={netSpec}/>
            {shownRes && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    Global Admittance Solution ({shownRes.nodeCount} nodes · {shownRes.pipeCount} reaches {wasmRes ? "· Rust WASM" : "· Live"})
                  </span>
                  <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${shownRes.passesApi618 ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                    {shownRes.passesApi618 ? "WITHIN APPROX. SCREEN" : "EXCEEDS APPROX. SCREEN"}
                  </span>
                </div>

                <div className="text-slate-300">Continuity residual max: {Math.max(...shownRes.spectrum.map(s=>s.continuityRelError)).toExponential(2)}. Screening threshold is heuristic; API 618 compliance not established.</div>
                <BranchedPulsationSpectrumSvg spectrum={shownRes.spectrum} compressorHarmonics={preset==="custom"?undefined:compOut?.harmonics} />
                {preset!=="custom" && compOut && <CompressorHarmonicsBarSvg harmonics={compOut.harmonics} />}

                <div className="grid grid-cols-3 gap-2 rounded border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-[10px]">
                  <div>Max Pulsation: <span className="text-sky-300">{shownRes.peakPulsationPct.toFixed(2)}% ({(shownRes.peakPulsationPpPa / 1e5).toFixed(2)} bar)</span></div>
                  <div>Peak Freq: <span className="text-amber-300">{shownRes.peakFrequencyHz.toFixed(1)} Hz</span></div>
                  <div>Max reach diagnostic: <span className="text-rose-300">{shownRes.peakShakingForceN.toFixed(0)} N</span></div>
                </div>

                {speedSweepRes && (
                  <div className={`rounded border p-2 font-mono text-[10px] ${speedSweepRes.passesAllSpeeds ? "border-emerald-800 bg-emerald-950/30 text-emerald-200" : "border-rose-800 bg-rose-950/40 text-rose-200"}`}>
                    <strong>API 618 Variable-Speed Sweep ({speedSweepRes.sweep[0]?.rpm}–{speedSweepRes.sweep[speedSweepRes.sweep.length - 1]?.rpm} RPM):</strong> Worst {speedSweepRes.worstPulsationPct.toFixed(2)}% @ <strong>{speedSweepRes.worstRpm} RPM ({speedSweepRes.worstOrder}x)</strong> · Peak Force {speedSweepRes.worstShakingForceN.toFixed(0)} N · {speedSweepRes.passesAllSpeeds ? "WITHIN APPROX. SCREEN" : `${speedSweepRes.criticalRpms.length} CRITICAL SPEED(S)`}
                  </div>
                )}
                <ReachShakingForcesBarSvg reaches={shownRes.reachPeakForces} />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
