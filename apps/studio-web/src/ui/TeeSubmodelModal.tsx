import type {
  Bs7608WeldClass,
  Iec60534AcousticSpec,
  TeeAiv3dPsdResult,
  TeeModalBandResult,
  TeeSubmodelMeshSpec,
  TeeSubmodelPort,
  TeeSubmodelProjectState,
  TeeSubmodelStaticResult,
} from "@g3d/core-contracts";
import type { ShellSubmodelRenderData } from "@g3d/viewport-gpu";
import { useEffect, useMemo, useState } from "react";
import { exportEngineeringJson, ReceiptInput } from "./EngineeringDraftFields";
import {
  AivTensorPsdChart,
  IecOneThirdOctaveChart,
  PolarAivRmsSvg,
  PolarWeldHotspotSvg,
} from "./TeeSubmodelCharts";

export interface TeeSubmodelModalProps {
  open: boolean;
  teePort?: TeeSubmodelPort;
  savedSeed?: TeeSubmodelProjectState;
  onDisplayInViewport: (data: ShellSubmodelRenderData | null, fit?: boolean) => void;
  onClose: () => void;
}

export function TeeSubmodelModal({ open, teePort, savedSeed, onDisplayInViewport, onClose }: TeeSubmodelModalProps) {
  const [tab, setTab] = useState<"static" | "aiv3d">("aiv3d");

  const [spec, setSpec] = useState<TeeSubmodelMeshSpec>({
    headerOdMm: 508.0,
    headerWallMm: 9.53,
    headerLengthM: 1.8,
    branchOdMm: 219.1,
    branchWallMm: 8.18,
    branchLengthM: 0.6,
    padThicknessMm: 0,
    padOuterRadiusMm: 165,
    nCirc: 24,
    nRings: 6,
    nBack: 8,
    nEnd: 4,
    nBranch: 6,
  });

  // Static pressure + branch moment inputs
  const [pressureBar, setPressureBar] = useState(40);
  const [branchMomentKnm, setBranchMomentKnm] = useState(0);
  const [deformScale, setDeformScale] = useState(40);

  // V2.2 IEC 60534-8-3 + 3D AIV Tensor-PSD inputs
  const [p1Bar, setP1Bar] = useState(80);
  const [p2Bar, setP2Bar] = useState(4);
  const [massFlowKgS, setMassFlowKgS] = useState(38);
  const [attenDb, setAttenDb] = useState(2.0);
  const [gasTempK,setGasTempK]=useState(315),[gasMw,setGasMw]=useState(19.5),[gasGamma,setGasGamma]=useState(1.28),[gasFl,setGasFl]=useState(.85),[gasFd,setGasFd]=useState(.45);
  const [dampingRatio, setDampingRatio] = useState(0.015);
  const [weldClass, setWeldClass] = useState<Bs7608WeldClass>("F2");
  const [scf, setScf] = useState(1.2);
  const [exposureHours, setExposureHours] = useState(24);
  const [bandMinHz, setBandMinHz] = useState(450);
  const [bandMaxHz, setBandMaxHz] = useState(2000);

  useEffect(() => {
    if (!savedSeed) return;
    setSpec(savedSeed.mesh);
    if (savedSeed.internalPressurePa !== undefined) setPressureBar(savedSeed.internalPressurePa / 1e5);
    if (savedSeed.acoustic) {
      setP1Bar(savedSeed.acoustic.p1Pa / 1e5);
      setP2Bar(savedSeed.acoustic.p2Pa / 1e5);
      setMassFlowKgS(savedSeed.acoustic.massFlowKgS);
      setAttenDb(savedSeed.acoustic.upstreamAttenuationDb ?? 0);
      setGasTempK(savedSeed.acoustic.tempK);setGasMw(savedSeed.acoustic.molecularWeight);setGasGamma(savedSeed.acoustic.gamma??0);setGasFl(savedSeed.acoustic.flFactor??0);setGasFd(savedSeed.acoustic.fdModifier??0);
    }else{setP1Bar(0);setP2Bar(0);setMassFlowKgS(0);setAttenDb(0);setGasTempK(0);setGasMw(0);setGasGamma(0);setGasFl(0);setGasFd(0);}
  }, [savedSeed]);

  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [staticRes, setStaticRes] = useState<TeeSubmodelStaticResult | null>(null);
  useEffect(()=>setStaticRes(null),[spec,pressureBar,branchMomentKnm]);
  const [modalRes, setModalRes] = useState<TeeModalBandResult | null>(null);
  const [aivRes, setAivRes] = useState<TeeAiv3dPsdResult | null>(null);

  const acousticSpec: Iec60534AcousticSpec = useMemo(
    () => ({
      p1Pa: p1Bar * 1e5,
      p2Pa: p2Bar * 1e5,
      massFlowKgS,
      tempK:gasTempK,molecularWeight:gasMw,gamma:gasGamma,flFactor:gasFl,fdModifier:gasFd,
      pipeIdMm: spec.headerOdMm - 2 * spec.headerWallMm,
      upstreamAttenuationDb: attenDb,
    }),
    [p1Bar,p2Bar,massFlowKgS,attenDb,gasTempK,gasMw,gasGamma,gasFl,gasFd,spec.headerOdMm,spec.headerWallMm]
  );

  const acousticReady=[acousticSpec.p1Pa,acousticSpec.p2Pa,acousticSpec.massFlowKgS,acousticSpec.tempK,acousticSpec.molecularWeight,gasGamma,gasFl,gasFd,acousticSpec.pipeIdMm].every(v=>Number.isFinite(v)&&v>0)&&acousticSpec.p1Pa>acousticSpec.p2Pa&&gasGamma>1&&gasFl<=1&&Number.isFinite(attenDb)&&attenDb>=0;
  useEffect(()=>{setAivRes(null);setModalRes(null);},[spec,acousticSpec,dampingRatio,weldClass,scf,exposureHours,bandMinHz,bandMaxHz]);
  const iecPreview = useMemo(() => {
    if (!teePort||!acousticReady) return null;
    try { return teePort.computeIec60534Spectrum(acousticSpec); }
    catch { return null; }
  }, [teePort, acousticSpec,acousticReady]);

  if (!open) return null;

  const handlePreviewMesh = () => {
    if (!teePort) return;
    setErrorText(null);
    try {
      const m = teePort.buildPreviewMesh(spec);
      onDisplayInViewport({
        nodeCoordsF32: m.nodeCoordsF32, quadConnU32: m.quadConnU32,
        elemRegion: m.elemRegion, weldToeRing: m.weldToeRing,
      }, true);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSolveStatic = async () => {
    if (!teePort) return;
    setBusy(true); setErrorText(null);
    try {
      const res = await teePort.solveStaticSubmodel({
        mesh: spec, youngsModulusPa: 200e9, poissonsRatio: 0.3, densityKgM3: 7850,
        internalPressurePa: pressureBar * 1e5, branchMomentNm: [branchMomentKnm * 1000, 0, 0],
      });
      setStaticRes(res);
      onDisplayInViewport({
        nodeCoordsF32: res.nodeCoordsF32, quadConnU32: res.quadConnU32,
        elemRegion: res.elemRegion, weldToeRing: res.weldToeRing,
        nodalDispF32: res.nodalDispF32, nodalVonMisesF32: res.nodalVonMisesF32, deformScale,
      }, true);
    } catch (err) { setErrorText(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  const handleSolveModalBand = async () => {
    if (!teePort) return;
    setBusy(true); setErrorText(null);
    try {
      setModalRes(await teePort.solveModalBand({
        mesh: spec, youngsModulusPa: 200e9, poissonsRatio: 0.3, densityKgM3: 7850,
        freqMinHz: bandMinHz, freqMaxHz: bandMaxHz, modesPerShift: 5, numShifts: 3,
      }));
    } catch (err) { setErrorText(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  const handleSolveAiv3dPsd = async () => {
    if (!teePort) return;
    if(!acousticReady){setErrorText("AIV HELD: complete explicit gas, pressure, flow and valve coefficients.");return;}
    setBusy(true); setErrorText(null);
    try {
      const res = await teePort.solveTeeAiv3dPsd({
        mesh: spec, acoustic: acousticSpec,
        youngsModulusPa: 200e9, poissonsRatio: 0.3, densityKgM3: 7850,
        dampingRatio, weldClass, scf, exposureHours,
        freqMinHz: bandMinHz, freqMaxHz: bandMaxHz, modesPerShift: 5, numShifts: 3,
      });
      setAivRes(res);
      onDisplayInViewport({
        nodeCoordsF32: res.nodeCoordsF32, quadConnU32: res.quadConnU32,
        elemRegion: res.elemRegion, weldToeRing: res.weldToeRing,
        nodalVonMisesF32: res.nodalRmsVmPaF32, deformScale: 0,
      }, true);
    } catch (err) { setErrorText(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Vertical 2 3D Pipe-Tee MITC4 Sub-Model & AIV Tensor-PSD"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-white">Vertical 2: 3D Pipe-Tee MITC4 Sub-Model</span>
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
              <button type="button" onClick={() => setTab("aiv3d")} className={`rounded px-2.5 py-0.5 ${tab === "aiv3d" ? "bg-rose-600 text-white" : "text-slate-400"}`}>
                3D AIV Tensor-PSD (V2.2)
              </button>
              <button type="button" onClick={() => setTab("static")} className={`rounded px-2.5 py-0.5 ${tab === "static" ? "bg-emerald-600 text-white" : "text-slate-400"}`}>
                Pressure + Band Modes (V2.1)
              </button>
            </div>
          </div>
          <div className="flex gap-1.5">
            <button type="button" onClick={handlePreviewMesh} className="rounded bg-sky-700 px-2 py-1 text-white hover:bg-sky-600">Preview 3D Mesh</button>
            <button type="button" onClick={() => onDisplayInViewport(null)} className="rounded bg-slate-800 px-2 py-1 text-slate-300 hover:bg-slate-700">Clear 3D</button>
            <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700">Close</button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          {/* Left Column: Shared 3D Tee Geometry + Mode-Specific Inputs */}
          <div className="space-y-2.5 md:col-span-5">
            {savedSeed?.sourceLabel && (
              <div className="rounded border border-rose-700/70 bg-rose-950/40 px-2 py-1 font-mono text-[10px] text-rose-200">
                Coupled ← {savedSeed.sourceLabel} (P_WL {savedSeed.propagatedPwlDb?.toFixed(1) ?? "—"} dB)
              </div>
            )}
            <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">3D Conformal Tee &amp; Pad Geometry</div>
            <div className="grid grid-cols-2 gap-1.5">
              {([["Header length (m)","headerLengthM"],["Branch length (m)","branchLengthM"],["Circumferential divisions","nCirc"],["Radial rings","nRings"],["Back divisions","nBack"],["End divisions","nEnd"],["Branch divisions","nBranch"]] as const).map(([label,key])=><label key={key}>{label}<input disabled={busy} type="number" step="any" value={spec[key]} onChange={e=>setSpec({...spec,[key]:Number(e.target.value)})} className="w-full bg-slate-950 rounded px-2 py-1"/></label>)}
              <label className="space-y-0.5"><span className="text-slate-400">Header OD (mm)</span>
                <input disabled={busy} type="number" step={10} value={spec.headerOdMm} onChange={(e) => setSpec({ ...spec, headerOdMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Header t (mm)</span>
                <input disabled={busy} type="number" step={0.5} value={spec.headerWallMm} onChange={(e) => setSpec({ ...spec, headerWallMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Branch OD (mm)</span>
                <input disabled={busy} type="number" step={5} value={spec.branchOdMm} onChange={(e) => setSpec({ ...spec, branchOdMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Branch t (mm)</span>
                <input disabled={busy} type="number" step={0.5} value={spec.branchWallMm} onChange={(e) => setSpec({ ...spec, branchWallMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Pad Thick (mm)</span>
                <input disabled={busy} type="number" step={1} value={spec.padThicknessMm ?? 0} onChange={(e) => setSpec({ ...spec, padThicknessMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Pad Radius (mm)</span>
                <input disabled={busy} type="number" step={5} value={spec.padOuterRadiusMm ?? 165} onChange={(e) => setSpec({ ...spec, padOuterRadiusMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
            </div>

            {tab === "aiv3d" ? (
              <div className="space-y-2 border-t border-slate-800 pt-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">IEC 60534-8-3 Acoustic &amp; Fatigue Setup</div>
                {savedSeed?.transferWarnings?.map(w=><p key={w} className="text-amber-200">{w}</p>)}
                {!acousticReady&&<p role="alert" className="text-amber-200">AIV HELD: source values missing or invalid. Enter explicit screening assumptions.</p>}
                <div className="grid grid-cols-2 gap-1.5">
                  {([["Gas temperature K",gasTempK,setGasTempK],["Molecular weight kg/kmol",gasMw,setGasMw],["Specific heat ratio",gasGamma,setGasGamma],["Valve recovery FL",gasFl,setGasFl],["Valve style factor Fd",gasFd,setGasFd]] as const).map(([label,v,set])=><label key={label}>{label}<input aria-label={label} disabled={busy} type="number" step="any" value={v} onChange={e=>set(Number(e.target.value))} className="w-full rounded bg-slate-950 px-2 py-1 font-mono"/></label>)}
                  <label className="space-y-0.5"><span className="text-slate-400">P1 Upstream (bar)</span>
                    <input disabled={busy} type="number" step={2} value={p1Bar} onChange={(e) => setP1Bar(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">P2 Downstr. (bar)</span>
                    <input disabled={busy} type="number" step={0.5} value={p2Bar} onChange={(e) => setP2Bar(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Gas Flow (kg/s)</span>
                    <input disabled={busy} type="number" step={2} value={massFlowKgS} onChange={(e) => setMassFlowKgS(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Attenuation (dB)</span>
                    <input disabled={busy} type="number" step={0.5} value={attenDb} onChange={(e) => setAttenDb(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Damping ζ</span>
                    <input disabled={busy} type="number" step={0.005} value={dampingRatio} onChange={(e) => setDampingRatio(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">BS 7608 Class</span>
                    <select disabled={busy} value={weldClass} onChange={(e) => setWeldClass(e.target.value as Bs7608WeldClass)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                      {(["D", "E", "F", "F2", "G", "W"] as const).map((c) => <option key={c} value={c}>Class {c}</option>)}
                    </select></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Weld SCF</span>
                    <input disabled={busy} type="number" step={0.1} value={scf} onChange={(e) => setScf(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Exposure (hrs)</span>
                    <input disabled={busy} type="number" step={1} value={exposureHours} onChange={(e) => setExposureHours(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>
                <button type="button" onClick={()=>exportEngineeringJson({schema:"tee-aiv-draft-v1",mesh:spec,acoustic:acousticSpec,transferWarnings:savedSeed?.transferWarnings??[],authority:"screening draft"},"tee-aiv-input-draft.json")}>Export AIV input draft</button>
                <button type="button" disabled={busy||!acousticReady} onClick={() => void handleSolveAiv3dPsd()}
                  className="w-full rounded bg-rose-600 py-2 font-semibold text-white hover:bg-rose-500 disabled:opacity-40">
                  {busy ? "Solving 3D MITC4 Tensor-PSD in Rust WASM..." : "Run 3D AIV Tensor-PSD + Dirlik Fatigue (Rust WASM)"}
                </button>
              </div>
            ) : (
              <div className="space-y-2 border-t border-slate-800 pt-2">
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="space-y-0.5"><span className="text-slate-400">Pressure (bar)</span>
                    <input disabled={busy} type="number" step={5} value={pressureBar} onChange={(e) => setPressureBar(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Branch M_x (kN·m)</span>
                    <input disabled={busy} type="number" step={1} value={branchMomentKnm} onChange={(e) => setBranchMomentKnm(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Band Min (Hz)</span>
                    <input disabled={busy} type="number" step={50} value={bandMinHz} onChange={(e) => setBandMinHz(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Band Max (Hz)</span>
                    <input disabled={busy} type="number" step={50} value={bandMaxHz} onChange={(e) => setBandMaxHz(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>
                <ReceiptInput label="Open tee static receipt inputs" template={{mesh:spec,pressureBar,branchMomentKnm}} disabled={busy} onOpen={v=>{setSpec(v.mesh);setPressureBar(v.pressureBar);setBranchMomentKnm(v.branchMomentKnm);}} onError={setErrorText}/>
                <button type="button" disabled={busy} onClick={() => void handleSolveStatic()} className="w-full rounded bg-emerald-600 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-40">
                  {busy ? "Solving Static MITC4..." : "Solve 3D MITC4 Pressure + IIW Hot-Spots"}
                </button>
                <button type="button" disabled={busy} onClick={() => void handleSolveModalBand()} className="w-full rounded bg-indigo-600 py-1.5 font-semibold text-white hover:bg-indigo-500 disabled:opacity-40">
                  {busy ? "Running sp_lu Shift-Invert..." : "Extract Shifted AIV Shell Modes (sp_lu)"}
                </button>
              </div>
            )}

            {errorText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{errorText}</div>}
          </div>

          {/* Right Column: Live IEC Spectrum + 3D Tensor-PSD Results OR Static/Modal Results */}
          <div className="space-y-3 md:col-span-7">
            {tab === "aiv3d" ? (
              <>
                {iecPreview && <IecOneThirdOctaveChart spec={iecPreview} />}
                {aivRes ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">
                        3D MITC4 Cross-Modal Preumont/Segalman PSD ({aivRes.extractedModeCount} modes · {aivRes.dofCount.toLocaleString()} DOFs)
                      </span>
                      <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${aivRes.passesDirlik ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
                        {aivRes.passesDirlik ? "PASS DIRLIK" : "FAIL AIV FATIGUE"}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <PolarAivRmsSvg points={aivRes.polarFatigue} />
                      <AivTensorPsdChart curve={aivRes.governingPsdCurve} />
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-[11px]">
                      <div>Header IIW 1σ RMS: <span className="text-rose-300">{aivRes.governingHeaderHotspotRmsMpa.toFixed(2)} MPa</span></div>
                      <div>Branch IIW 1σ RMS: <span className="text-sky-300">{aivRes.governingBranchHotspotRmsMpa.toFixed(2)} MPa</span></div>
                      <div>Dirlik Life: <span className={aivRes.passesDirlik ? "text-emerald-300" : "text-rose-300"}>
                        {aivRes.governingDirlikLifeHours > 1e6 ? "> 1e6 hrs" : `${aivRes.governingDirlikLifeHours.toFixed(1)} hrs`}
                      </span></div>
                      <div>Rayleigh Life: <span className="text-slate-300">
                        {aivRes.governingRayleighLifeHours > 1e6 ? "> 1e6 hrs" : `${aivRes.governingRayleighLifeHours.toFixed(1)} hrs`}
                      </span></div>
                      <div>Governing Angle: <span className="text-amber-300">{aivRes.governingHotspotAngleDeg.toFixed(0)}°</span></div>
                      <div>Dirlik Damage D: <span className="text-slate-200">{aivRes.governingDirlikDamage.toExponential(2)}</span></div>
                    </div>
                  </>
                ) : (
                  <div className="rounded border border-slate-800 bg-slate-950/70 p-3 font-mono text-[10px] text-slate-400">
                    Live IEC 60534-8-3 1/3-octave acoustic wall excitation shown above (Cut-on f₁₀ = {iecPreview?.cutOnModes[1]?.cutOnFreqHz.toFixed(0) ?? "—"} Hz, f₂₀ = {iecPreview?.cutOnModes[2]?.cutOnFreqHz.toFixed(0) ?? "—"} Hz). Click <strong className="text-rose-300">Run 3D AIV Tensor-PSD</strong> to project travelling acoustic waves onto the 3D MITC4 pipe-tee shell in Rust WASM and paint 3D RMS Von Mises contours directly in the viewport.
                  </div>
                )}
              </>
            ) : (
              <>
                {staticRes && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">360° Weld-Toe IIW Hot-Spot ({staticRes.dofCount.toLocaleString()} DOFs)</span>
                      <span className="rounded bg-rose-950 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-300">SCF = {staticRes.governingScf===null?"undefined (zero pressure)":staticRes.governingScf.toFixed(2)}×</span>
                    </div>
                    <p className="text-amber-300">Local stress qualification requires independent geometry/mesh-matched evidence.</p>
                    <button type="button" onClick={()=>exportEngineeringJson({method:"MITC4 shell static pressure/moment screen",input:{mesh:spec,pressureBar,branchMomentKnm},result:staticRes},"tee-static-receipt.json")}>Export tee static receipt</button>
                    <PolarWeldHotspotSvg points={staticRes.polarHotspots} />
                    <div className="grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-[11px]">
                      <div>Barlow Hoop: <span className="text-slate-300">{staticRes.barlowHoopMpa.toFixed(1)} MPa</span></div>
                      <div>Max Surface VM: <span className="text-amber-300">{staticRes.maxVonMisesMpa.toFixed(1)} MPa</span></div>
                      <div>Header IIW HS: <span className="text-rose-300">{staticRes.maxHeaderHotspotMpa.toFixed(1)} MPa</span></div>
                      <div>Branch IIW HS: <span className="text-sky-300">{staticRes.maxBranchHotspotMpa.toFixed(1)} MPa</span></div>
                    </div>
                    <label className="flex items-center justify-between gap-3 font-mono text-[10px] text-slate-400">
                      <span>3D Deform Scale ({deformScale}×)</span>
                      <input disabled={busy} type="range" min={0} max={150} value={deformScale} onChange={(e) => {
                        const sc = Number(e.target.value);
                        setDeformScale(sc);
                        onDisplayInViewport({
                          nodeCoordsF32: staticRes.nodeCoordsF32, quadConnU32: staticRes.quadConnU32,
                          elemRegion: staticRes.elemRegion, weldToeRing: staticRes.weldToeRing,
                          nodalDispF32: staticRes.nodalDispF32, nodalVonMisesF32: staticRes.nodalVonMisesF32, deformScale: sc,
                        }, false);
                      }} className="flex-1 accent-emerald-500" />
                    </label>
                  </>
                )}
                {modalRes && (
                  <div className="space-y-1.5 rounded border border-indigo-900/70 bg-indigo-950/30 p-2.5 font-mono text-[10px]">
                    <div className="font-semibold text-indigo-300">Indefinite sp_lu Band Modes ({modalRes.modes.length} verified)</div>
                    <div className="grid max-h-28 grid-cols-3 gap-1 overflow-y-auto">
                      {modalRes.modes.map((m) => (
                        <div key={m.modeIndex} className="rounded bg-slate-950/80 px-2 py-1 text-slate-200">
                          M{m.modeIndex}: <strong>{m.frequencyHz.toFixed(1)} Hz</strong>
                          <div className="text-[9px] text-emerald-400">res {m.residualNorm.toExponential(1)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
