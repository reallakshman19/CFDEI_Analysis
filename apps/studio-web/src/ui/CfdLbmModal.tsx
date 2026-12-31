import {MultiphaseBenchmarkReceiptPanel} from "./MultiphaseBenchmarkReceiptPanel";
import {VenturiCavitationFields,VENTURI_EXAMPLE,VENTURI_SPEC} from "./VenturiCavitationFields";
import {StratifiedSlugControlFields,WASP_SLUG_EXAMPLE,WASP_SLUG_SETTINGS,MOHMMED_SLUG_SETTINGS} from "./StratifiedSlugControlFields";
import {VofPlugControlFields,VOF_PLUG_EXAMPLE} from "./VofPlugControlFields";
import type {
  CfdExporterPort,
  LbmFieldView,
  LbmObstaclePreset,
  LbmPreviewSpec,
  LbmSliceFrame,
  LbmSolverPort,
  OpenFoamCaseSpec,
  OpenFoamDomainMode,
  OpenFoamSolverKind,
  OpenFoamTurbulenceModel,
} from "@g3d/core-contracts";
import { useEffect, useMemo, useRef, useState } from "react";

export interface CfdLbmModalProps {
  open: boolean;
  caseName: string;
  seedFoamSpec?: OpenFoamCaseSpec | null;
  initialDomainMode?: "cavitation_venturi"|"stratified_slug_control";
  cfdExporter?: CfdExporterPort;
  lbmSolver?: LbmSolverPort;
  onClose: () => void;
}

function turboRgb(x: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, x));
  const r = Math.max(0, Math.min(1, 0.1357 + 4.6154 * t - 42.6603 * t * t + 132.1311 * t * t * t - 152.9424 * t ** 4 + 59.2864 * t ** 5));
  const g = Math.max(0, Math.min(1, 0.0914 + 2.1942 * t + 4.843 * t * t - 14.185 * t * t * t + 4.2773 * t ** 4 + 2.8296 * t ** 5));
  const b = Math.max(0, Math.min(1, 0.1067 + 12.6419 * t - 60.582 * t * t + 110.3628 * t * t * t - 89.9031 * t ** 4 + 27.3482 * t ** 5));
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

export function CfdLbmModal({ open, caseName, seedFoamSpec, initialDomainMode, cfdExporter, lbmSolver, onClose }: CfdLbmModalProps) {
  const [tab, setTab] = useState<"lbm" | "openfoam">(seedFoamSpec||initialDomainMode ? "openfoam" : "lbm");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // LBM interactive wind tunnel / cooling state
  const [lbmSpec, setLbmSpec] = useState<LbmPreviewSpec>({
    nx: 64,
    ny: 32,
    nz: 5,
    inletVelocityMs: 12.0,
    kinematicViscosityM2s: 1.5e-5,
    characteristicLengthM: 0.12,
    obstaclePreset: "cylinder",
    smagorinskyCs: 0.12,
    thermalEnabled: true,
    ambientTempC: 25,
    obstacleTempC: 95,
  });
  const [fieldView, setFieldView] = useState<LbmFieldView>("velocity");
  const [running, setRunning] = useState(false);
  const [frame, setFrame] = useState<LbmSliceFrame | null>(null);
  const [lbmError,setLbmError]=useState("");

  // OpenFOAM escape-hatch case spec
  const [foamSpec, setFoamSpec] = useState<OpenFoamCaseSpec>({
    caseName: initialDomainMode==="cavitation_venturi"?"venturi_control":initialDomainMode==="stratified_slug_control"?"slug_control":caseName || "cad_wind_tunnel",
    solver: "simpleFoam",
    turbulence: "kOmegaSST",
    inletVelocityMs: [15, 0, 0],
    kinematicViscosityM2s: 1.5e-5,
    fluidDensityKgM3: 1.225,
    ambientTempK: 298.15,
    obstacleTempK: 358.15,
    snappyRefinementLevel: 2,
    boundaryLayerCount: 3,
    maxIterations: 500,
    ...(initialDomainMode?{domainMode:initialDomainMode,...(initialDomainMode==="cavitation_venturi"?VENTURI_SPEC:WASP_SLUG_SETTINGS)}:{}),
  });
  const [selectedFileIdx, setSelectedFileIdx] = useState(0);

  const foamBuild=useMemo(()=>{try{return {bundle:cfdExporter?.generateOpenFoamCase({...foamSpec,caseName:foamSpec.caseName||caseName})??null,error:""};}catch(e){return {bundle:null,error:String(e)};}},[cfdExporter,foamSpec,caseName]);
  const foamBundle=foamBuild.bundle;

  useEffect(() => {
    if (!open) return;
    if (initialDomainMode) {
      setFoamSpec((prev) => ({
        ...prev,
        caseName: initialDomainMode === "cavitation_venturi" ? "venturi_control" : "slug_control",
        domainMode: initialDomainMode,
        ...(initialDomainMode === "cavitation_venturi" ? VENTURI_SPEC : WASP_SLUG_SETTINGS),
      }));
      setTab("openfoam");
    } else if (seedFoamSpec) {
      setFoamSpec(seedFoamSpec);
      setTab("openfoam");
    }
  }, [open, seedFoamSpec, initialDomainMode]);

  // Reset LBM grid when modal opens or geometry/physics changes
  useEffect(() => {
    if (!open || !lbmSolver) return;
    let active = true;
    void lbmSolver.init().then(() => {
      if (!active) return;
      try{lbmSolver.reset(lbmSpec);setFrame(lbmSolver.step(20));setLbmError("");}catch(e){setFrame(null);setLbmError(String(e));setRunning(false);}
    });
    return () => { active = false; };
  }, [open, lbmSolver, lbmSpec]);

  // Live animation loop when Play is active
  useEffect(() => {
    if (!open || !running || !lbmSolver) return;
    let rafId = 0;
    const tick = () => {
      try{setFrame(lbmSolver.step(6));}catch(e){setFrame(null);setLbmError(String(e));setRunning(false);return;}
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [open, running, lbmSolver]);

  // Paint 2D mid-plane slice directly onto HTML5 canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !frame) return;
    const { width, height } = frame;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(width, height);
    const data = img.data;

    const uMax = Math.max(0.5, frame.maxSpeedMs);
    const tRange = Math.max(1, lbmSpec.obstacleTempC - lbmSpec.ambientTempC);

    for (let y = 0; y < height; y += 1) {
      const flippedY = height - 1 - y;
      for (let x = 0; x < width; x += 1) {
        const i = y * width + x;
        const px = (flippedY * width + x) * 4;
        const m = frame.solidMask[i];
        if (m === 2) {
          // Obstacle body (slate-metallic highlight)
          data[px] = 226; data[px + 1] = 232; data[px + 2] = 240; data[px + 3] = 255;
          continue;
        }
        if (m === 1) {
          data[px] = 30; data[px + 1] = 41; data[px + 2] = 59; data[px + 3] = 255;
          continue;
        }
        let norm = 0;
        if (fieldView === "velocity") norm = frame.speedMs[i] / uMax;
        else if (fieldView === "vorticity") norm = 0.5 + frame.vorticity[i] / (uMax * 1.4);
        else if (fieldView === "pressure") norm = 0.5 + frame.pressureCoeff[i] * 0.35;
        else norm = (frame.temperatureC[i] - lbmSpec.ambientTempC) / tRange;

        const [r, g, b] = turboRgb(norm);
        data[px] = r; data[px + 1] = g; data[px + 2] = b; data[px + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [frame, fieldView, lbmSpec.ambientTempC, lbmSpec.obstacleTempC]);

  if (!open) return null;

  const handleDownloadOpenFoamTar = () => {
    if (!cfdExporter || !foamBundle) return;
    const tarBytes = cfdExporter.packOpenFoamTar(foamBundle);
    const safeBytes = new Uint8Array(tarBytes.byteLength);
    safeBytes.set(tarBytes);
    const blob = new Blob([safeBytes], { type: "application/x-tar" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${foamBundle.caseName}_openfoam.tar`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="M5 CFD Preview and OpenFOAM Exporter"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-white">M5: CFD Airflow Preview (D3Q19 LBM) &amp; OpenFOAM Export</span>
            <div className="flex rounded border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
              <button type="button" onClick={() => setTab("lbm")} className={`rounded px-2.5 py-0.5 ${tab === "lbm" ? "bg-cyan-600 text-white" : "text-slate-400"}`}>
                D3Q19 LBM Wind Tunnel
              </button>
              <button type="button" onClick={() => setTab("openfoam")} className={`rounded px-2.5 py-0.5 ${tab === "openfoam" ? "bg-emerald-600 text-white" : "text-slate-400"}`}>
                OpenFOAM Case Export (.tar)
              </button>
            </div>
          </div>
          <button type="button" onClick={() => { setRunning(false); onClose(); }} className="rounded bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          {tab === "lbm" ? (
            <>
              <div className="space-y-2 md:col-span-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400">D3Q19 Smagorinsky LES</div>
                <label className="block space-y-0.5">
                  <span className="text-slate-400">Obstacle Geometry</span>
                  <select value={lbmSpec.obstaclePreset} onChange={(e) => setLbmSpec({ ...lbmSpec, obstaclePreset: e.target.value as LbmObstaclePreset,thermalEnabled:e.target.value==="periodic_channel"?false:lbmSpec.thermalEnabled,smagorinskyCs:e.target.value==="periodic_channel"?0:lbmSpec.smagorinskyCs })}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">
                    <option value="periodic_channel">Analytic periodic pressure-driven channel</option>
                    <option value="cylinder">Bluff Cylinder (Vortex Street)</option>
                    <option value="box">Rectangular Bluff Body</option>
                    <option value="heatsink_fins">4-Fin Electronics Heatsink</option>
                  </select>
                </label>

                <label className="block space-y-0.5">
                  <span className="text-slate-400">Visualization Field</span>
                  <select value={fieldView} onChange={(e) => setFieldView(e.target.value as LbmFieldView)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">
                    <option value="velocity">Velocity Magnitude |U| (m/s)</option>
                    <option value="vorticity">Z-Vorticity (1/s) ω_z (Wake Shedding)</option>
                    <option value="pressure">Pressure Coefficient Cp</option>
                    <option value="temperature">Thermal Plume T (°C)</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  {([["Grid Nx","nx"],["Grid Ny","ny"],["Grid Nz","nz"],["Kinematic viscosity (m²/s)","kinematicViscosityM2s"],["Characteristic length / channel gap (m)","characteristicLengthM"]] as const).map(([label,key])=><label key={key}>{label}<input type="number" step="any" value={lbmSpec[key]} onChange={e=>setLbmSpec({...lbmSpec,[key]:Number(e.target.value)})} className="w-full bg-slate-950 rounded px-2 py-1"/></label>)}
                  <label className="space-y-0.5"><span className="text-slate-400">Inlet U (m/s)</span>
                    <input type="number" step={1} value={lbmSpec.inletVelocityMs} onChange={(e) => setLbmSpec({ ...lbmSpec, inletVelocityMs: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">LES Cs</span>
                    <input type="number" step={0.02} value={lbmSpec.smagorinskyCs} onChange={(e) => setLbmSpec({ ...lbmSpec, smagorinskyCs: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Obstacle (°C)</span>
                    <input type="number" step={5} value={lbmSpec.obstacleTempC} onChange={(e) => setLbmSpec({ ...lbmSpec, obstacleTempC: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Ambient (°C)</span>
                    <input type="number" step={5} value={lbmSpec.ambientTempC} onChange={(e) => setLbmSpec({ ...lbmSpec, ambientTempC: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>

                <div className="flex gap-1.5 pt-1">
                  <button type="button" onClick={() => setRunning((r) => !r)}
                    className={`flex-1 rounded py-1.5 font-semibold text-white ${running ? "bg-amber-600 hover:bg-amber-500" : "bg-cyan-600 hover:bg-cyan-500"}`}>
                    {running ? "Pause Flow" : "Run Live Flow"}
                  </button>
                  <button type="button" onClick={() => { if (lbmSolver) setFrame(lbmSolver.step(20)); }}
                    className="rounded bg-slate-800 px-2.5 py-1.5 text-slate-200 hover:bg-slate-700">+20</button>
                  <button type="button" onClick={() => { setRunning(false); if (lbmSolver) { lbmSolver.reset(lbmSpec); setFrame(lbmSolver.step(10)); } }}
                    className="rounded bg-slate-800 px-2.5 py-1.5 text-slate-300 hover:bg-slate-700">Reset</button>
                </div>
              </div>

              <div className="space-y-2.5 md:col-span-8">
                {lbmError&&<p role="alert">{lbmError}</p>}
                <div className="flex gap-2"><button type="button" disabled={!frame||running||!lbmSolver} onClick={()=>{try{if(lbmSolver)setFrame(lbmSolver.step(100));}catch(e){setLbmError(String(e));setFrame(null);}}}>Advance 100 LBM steps</button>
                {frame&&<button type="button" onClick={()=>{const data={method:"CPU D3Q19 LBM screening",input:lbmSpec,result:{...frame,speedMs:Array.from(frame.speedMs),pressureCoeff:Array.from(frame.pressureCoeff),vorticity:Array.from(frame.vorticity),temperatureC:Array.from(frame.temperatureC),solidMask:Array.from(frame.solidMask)}};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="lbm-receipt.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Export LBM receipt</button>}</div>
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-slate-300">
                    Mid-Plane Z={Math.floor(lbmSpec.nz / 2)} · Grid {lbmSpec.nx}×{lbmSpec.ny}×{lbmSpec.nz} · Step {frame?.step ?? 0}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-300 uppercase">
                    {frame?.backend ?? "not run"} {frame===null?"NOT RUN":frame?.stable === false ? "· UNSTABLE" : "· STABLE"}
                  </span>
                </div>

                <canvas
                  ref={canvasRef}
                  style={{ imageRendering: "auto" }}
                  className="h-60 w-full rounded border border-slate-700 bg-slate-950"
                />

                {lbmError&&<p role="alert">{lbmError}</p>}
                {frame && (
                  <div className="grid grid-cols-3 gap-2 rounded border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-[11px]">
                    <div>Drag Cd: <span className="text-rose-300">{frame.dragCoeffCd.toFixed(3)}</span></div>
                    <div>Lift Cl: <span className="text-amber-300">{frame.liftCoeffCl.toFixed(3)}</span></div>
                    <div>Max |U|: <span className="text-sky-300">{frame.maxSpeedMs.toFixed(1)} m/s</span></div>
                    <div>Requested Reynolds Re: <span className="text-slate-200">{frame.reynoldsNumber.toLocaleString()}</span></div>
                    {frame.channelMeanVelocityMs!==undefined&&<div>Channel mean: {frame.channelMeanVelocityMs.toFixed(4)} m/s; analytical {frame.channelAnalyticMeanMs?.toFixed(4)} m/s; profile RMS {frame.channelProfileRmsPct?.toFixed(3)}%; mass drift {frame.massDriftPct.toExponential(3)}%</div>}<div>Effective lattice Re: {frame.effectiveReynoldsNumber.toFixed(1)}</div><div>Mass flux mismatch: {frame.fluxMismatchPct.toFixed(2)}% (open flow; not closed mass conservation)</div><div>Max actual lattice Ma: {frame.actualMaxMach.toFixed(3)}</div><div className="text-amber-300">{frame.authority}</div><div>Lattice Ma: <span className="text-slate-300">{frame.machLattice}</span></div>
                    <div>Outlet T_avg: <span className="text-emerald-300">{frame.avgOutletTempC.toFixed(1)} °C</span></div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">OpenFOAM case setup (solver version verified at runtime)</div>
                <label className="block space-y-0.5"><span className="text-slate-400">Case Directory Name</span>
                  <input value={foamSpec.caseName} onChange={(e) => setFoamSpec({ ...foamSpec, caseName: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="block space-y-0.5"><span className="text-slate-400">Domain Topology</span>
                  <select value={foamSpec.domainMode ?? "external_tunnel"} onChange={(e) => setFoamSpec({ ...foamSpec, solver:foamSpec.domainMode==="cavitation_venturi"?"simpleFoam":foamSpec.solver, domainMode: e.target.value as OpenFoamDomainMode,forceFieldWriteIntervalSteps:e.target.value==="internal_pipe_bend"?foamSpec.forceFieldWriteIntervalSteps:undefined,internalMeshMethod:e.target.value==="internal_pipe_bend"?foamSpec.internalMeshMethod:undefined,recordPhysicalBoundaryForces:e.target.value==="internal_pipe_bend"?foamSpec.recordPhysicalBoundaryForces:false,...(e.target.value==="cavitation_venturi"?VENTURI_SPEC:e.target.value==="stratified_slug_control"?WASP_SLUG_SETTINGS:e.target.value==="laminar_channel"?{channelKind:"poiseuille",channelLengthM:2,channelGapM:.1,channelNx:40,channelNy:16,solver:"simpleFoam",turbulence:"laminar",inletVelocityMs:[.1,0,0],kinematicViscosityM2s:.001,fluidDensityKgM3:1,maxIterations:400} as const:e.target.value==="vof_plug_control"?{vofPlugControl:VOF_PLUG_EXAMPLE,solver:"interFoam",turbulence:"laminar",inletVelocityMs:[.1,0,0],kinematicViscosityM2s:1e-6,fluidDensityKgM3:1000,maxIterations:80} as const:{}) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                    <option value="laminar_channel">Analytic laminar channel (FVM)</option>
                    <option value="cavitation_venturi">3D Venturi phase-change cavitation (FVM)</option>
                    <option value="stratified_slug_control">3D stratified slug generation (WASP candidate)</option>
                    <option value="vof_plug_control">3D periodic VOF plug transport</option>
                    <option value="external_tunnel">External Bluff-Body Wind Tunnel</option>
                    <option value="internal_pipe_bend">Internal 90° Pipe Bend (FIT / Slug)</option>
                    <option value="internal_deadleg_tee">Internal Closed Dead-Leg Tee (FIP)</option>
                  </select></label>
                <div className="grid grid-cols-2 gap-2">
                  {(foamSpec.domainMode==="cavitation_venturi"||foamSpec.domainMode==="stratified_slug_control")&&<MultiphaseBenchmarkReceiptPanel/>}
                  {foamSpec.domainMode==="cavitation_venturi"&&<VenturiCavitationFields value={foamSpec.cavitationVenturi??VENTURI_EXAMPLE} onChange={v=>setFoamSpec({...foamSpec,cavitationVenturi:v,inletVelocityMs:[(v.regime==="reentrant"?13.5:13.7)*(.01667/.05)**2,0,0]})}/>}
                  {foamSpec.domainMode==="stratified_slug_control"&&<StratifiedSlugControlFields value={foamSpec.stratifiedSlugControl??WASP_SLUG_EXAMPLE} onChange={v=>setFoamSpec({...foamSpec,stratifiedSlugControl:v,inletVelocityMs:[v.superficialLiquidMs+v.superficialGasMs,0,0]})} onPreset={p=>setFoamSpec({...foamSpec,...(p==="WASP"?WASP_SLUG_SETTINGS:MOHMMED_SLUG_SETTINGS)})}/>}
                  {foamSpec.domainMode==="vof_plug_control"&&<VofPlugControlFields value={foamSpec.vofPlugControl??VOF_PLUG_EXAMPLE} onChange={v=>setFoamSpec({...foamSpec,vofPlugControl:v})}/>}
                  {foamSpec.domainMode==="laminar_channel"&&<><label>Channel benchmark<select aria-label="Channel benchmark" value={foamSpec.channelKind} onChange={e=>{const kind=e.target.value as NonNullable<OpenFoamCaseSpec["channelKind"]>;setFoamSpec({...foamSpec,channelKind:kind,solver:kind==="couette_startup"?"pimpleFoam":"simpleFoam",turbulence:"laminar",...(kind==="couette_startup"?{channelTimeStepS:foamSpec.channelTimeStepS??.025,maxIterations:256}:{})});}}><option value="poiseuille">Plane Poiseuille</option><option value="couette">Plane Couette</option><option value="couette_startup">Transient Couette force control</option></select></label>{foamSpec.channelKind==="couette_startup"&&<label>Fixed transient dt (s)<input aria-label="Fixed transient dt (s)" type="number" step="any" value={foamSpec.channelTimeStepS} onChange={e=>setFoamSpec({...foamSpec,channelTimeStepS:Number(e.target.value)})}/></label>}{([["Channel length (m)","channelLengthM"],["Channel gap (m)","channelGapM"],["Channel Nx","channelNx"],["Channel Ny","channelNy"]] as const).map(([label,key])=><label key={key}>{label}<input aria-label={label} type="number" step="any" value={foamSpec[key]} onChange={e=>setFoamSpec({...foamSpec,[key]:Number(e.target.value)})} className="w-full bg-slate-950 rounded px-2 py-1"/></label>)}</>}
                  {foamSpec.domainMode==="internal_pipe_bend"&&<><label>Elbow mesh method<select aria-label="Elbow mesh method" value={foamSpec.internalMeshMethod??"snappy"} onChange={e=>setFoamSpec({...foamSpec,internalMeshMethod:e.target.value as "snappy"|"body_fitted_elbow",forceFieldWriteIntervalSteps:e.target.value==="body_fitted_elbow"?foamSpec.forceFieldWriteIntervalSteps:undefined,recordPhysicalBoundaryForces:e.target.value==="body_fitted_elbow"?foamSpec.recordPhysicalBoundaryForces:false,bendRadiusRatio:foamSpec.bendRadiusRatio??1.5,bodyFitSectionCells:foamSpec.bodyFitSectionCells??12,bodyFitRadialCells:foamSpec.bodyFitRadialCells??6,baseCellCountX:foamSpec.baseCellCountX??76})}><option value="snappy">Surface snappy (held)</option><option value="body_fitted_elbow">Parametric body-fit O-grid (candidate)</option></select></label>{foamSpec.internalMeshMethod==="body_fitted_elbow"&&([['Bend R/D','bendRadiusRatio'],['Section cells','bodyFitSectionCells'],['Radial cells','bodyFitRadialCells'],['Total axial divisions','baseCellCountX']] as const).map(([l,k])=><label key={k}>{l}<input aria-label={l} type="number" step="any" value={foamSpec[k]} onChange={e=>setFoamSpec({...foamSpec,[k]:Number(e.target.value)})} className="w-full bg-slate-950 p-1"/></label>)}</>}
                  {foamSpec.internalMeshMethod==="body_fitted_elbow"&&foamSpec.domainMode==="internal_pipe_bend"&&<><label><input type="checkbox" aria-label="Record physical SI boundary forces" checked={foamSpec.recordPhysicalBoundaryForces??false} onChange={e=>setFoamSpec({...foamSpec,recordPhysicalBoundaryForces:e.target.checked,forceFieldWriteIntervalSteps:e.target.checked?foamSpec.forceFieldWriteIntervalSteps:undefined,forceTimeStepS:foamSpec.forceTimeStepS??.001})}/> Record signed physical wall/port forces (candidate)</label>{foamSpec.recordPhysicalBoundaryForces&&foamSpec.solver==="pimpleFoam"&&<label>Force source dt (s)<input aria-label="Force source dt (s)" type="number" step="any" value={foamSpec.forceTimeStepS} onChange={e=>setFoamSpec({...foamSpec,forceTimeStepS:Number(e.target.value)})}/></label>}{foamSpec.recordPhysicalBoundaryForces&&foamSpec.solver==="pimpleFoam"&&<label>Full face-field write interval (steps; blank = final only)<input aria-label="Full face-field write interval" type="number" min="1" step="1" value={foamSpec.forceFieldWriteIntervalSteps??""} onChange={e=>setFoamSpec({...foamSpec,forceFieldWriteIntervalSteps:e.target.value===""?undefined:Number(e.target.value)})}/><span>Must divide the total time-step count. Aggregate reference forces remain every step.</span></label>}</>}
                  {(foamSpec.domainMode === "internal_pipe_bend" || foamSpec.domainMode === "internal_deadleg_tee") && (
                    <label className="space-y-0.5"><span className="text-slate-400">Pipe ID (mm)</span>
                      <input type="number" step={1} value={foamSpec.pipeIdMm ?? 154.1} onChange={(e) => setFoamSpec({ ...foamSpec, pipeIdMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  )}
                  {foamSpec.domainMode === "internal_deadleg_tee" && (
                    <>
                      <label className="space-y-0.5"><span className="text-slate-400">Branch ID (mm)</span>
                        <input type="number" step={1} value={foamSpec.branchIdMm ?? 77.9} onChange={(e) => setFoamSpec({ ...foamSpec, branchIdMm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                      <label className="space-y-0.5"><span className="text-slate-400">Dead-Leg L (m)</span>
                        <input type="number" step={0.05} value={foamSpec.deadLegLengthM ?? 0.3048} onChange={(e) => setFoamSpec({ ...foamSpec, deadLegLengthM: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                    </>
                  )}
                  <label className="space-y-0.5"><span className="text-slate-400">Solver</span>
                    <select disabled={foamSpec.domainMode==="stratified_slug_control"||foamSpec.domainMode==="cavitation_venturi"} value={foamSpec.solver} onChange={(e) => setFoamSpec({ ...foamSpec, solver: e.target.value as OpenFoamSolverKind, forceFieldWriteIntervalSteps:e.target.value==="pimpleFoam"?foamSpec.forceFieldWriteIntervalSteps:undefined })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                      <option value="simpleFoam">simpleFoam (Steady)</option>
                      <option value="pimpleFoam">pimpleFoam (Transient)</option>
                      <option value="buoyantBoussinesqSimpleFoam">buoyantBoussinesq (CHT)</option>
                      <option value="rhoPimpleFoam">rhoPimpleFoam (Compressible)</option>
                      {foamSpec.domainMode==="cavitation_venturi"&&<option value="interPhaseChangeFoam">interPhaseChangeFoam (Isothermal cavitation)</option>}
                      <option value="interFoam">interFoam (VOF Multiphase)</option>
                    </select></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Turbulence</span>
                    <select disabled={foamSpec.domainMode==="stratified_slug_control"||foamSpec.domainMode==="cavitation_venturi"} value={foamSpec.turbulence} onChange={(e) => setFoamSpec({ ...foamSpec, turbulence: e.target.value as OpenFoamTurbulenceModel })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                      <option value="kOmegaSST">k-omega SST</option>
                      <option value="kEpsilon">k-epsilon</option>
                      <option value="dynamicKEqn">Dynamic Smagorinsky LES</option>
                      <option value="kOmegaSSTDDES">k-omega SST DDES</option>
                      <option value="SpalartAllmarasDDES">Spalart-Allmaras DDES</option>
                      <option value="laminar">Laminar</option>
                    </select></label>
                  {foamSpec.domainMode!=="stratified_slug_control"&&(foamSpec.solver === "interFoam" || foamSpec.solver === "rhoPimpleFoam") && (
                    <>
                      <label className="space-y-0.5"><span className="text-slate-400">Pressure P (barg)</span>
                        <input type="number" step={1} value={foamSpec.operatingPressureBarg ?? 25} onChange={(e) => setFoamSpec({ ...foamSpec, operatingPressureBarg: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                      <label className="space-y-0.5"><span className="text-slate-400">Sigma (N/m, VOF)</span>
                        <input type="number" step={0.005} value={foamSpec.surfaceTensionNm ?? 0.03} onChange={(e) => setFoamSpec({ ...foamSpec, surfaceTensionNm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                    </>
                  )}
                  <label>FVM kinematic viscosity<input type="number" step="any" value={foamSpec.kinematicViscosityM2s} onChange={e=>setFoamSpec({...foamSpec,kinematicViscosityM2s:Number(e.target.value)})} className="w-full bg-slate-950 rounded p-1"/></label>
                  <label>Maximum FVM iterations<input disabled={foamSpec.domainMode==="stratified_slug_control"||foamSpec.domainMode==="cavitation_venturi"} type="number" step="1" value={foamSpec.maxIterations??400} onChange={e=>setFoamSpec({...foamSpec,maxIterations:Number(e.target.value)})} className="w-full bg-slate-950 rounded p-1"/></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Inlet Ux (m/s)</span>
                    <input disabled={foamSpec.domainMode==="stratified_slug_control"||foamSpec.domainMode==="cavitation_venturi"} type="number" step={1} value={foamSpec.inletVelocityMs[0]} onChange={(e) => setFoamSpec({ ...foamSpec, inletVelocityMs: [Number(e.target.value), 0, 0] })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Density ρ (kg/m³)</span>
                    <input type="number" step={0.1} value={foamSpec.fluidDensityKgM3} onChange={(e) => setFoamSpec({ ...foamSpec, fluidDensityKgM3: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Snappy Level</span>
                    <select disabled={foamSpec.domainMode==="stratified_slug_control"||foamSpec.domainMode==="cavitation_venturi"} value={foamSpec.snappyRefinementLevel ?? 2} onChange={(e) => setFoamSpec({ ...foamSpec, snappyRefinementLevel: Number(e.target.value) as 1 | 2 | 3 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                      <option value={1}>Level 1 (Fast)</option>
                      <option value={2}>Level 2 (Standard)</option>
                      <option value={3}>Level 3 (Fine)</option>
                    </select></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Prism Layers</span>
                    <input disabled={foamSpec.domainMode==="stratified_slug_control"||foamSpec.domainMode==="cavitation_venturi"} type="number" min={0} max={10} value={foamSpec.boundaryLayerCount ?? 3} onChange={(e) => setFoamSpec({ ...foamSpec, boundaryLayerCount: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Feature Angle (°)</span>
                    <input disabled={foamSpec.domainMode==="stratified_slug_control"||foamSpec.domainMode==="cavitation_venturi"} type="number" min={10} max={85} step={5} value={foamSpec.featureAngleDeg ?? 30} onChange={(e) => setFoamSpec({ ...foamSpec, featureAngleDeg: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Prism Expansion</span>
                    <input disabled={foamSpec.domainMode==="stratified_slug_control"||foamSpec.domainMode==="cavitation_venturi"} type="number" min={1.05} max={1.5} step={0.05} value={foamSpec.expansionRatio ?? 1.2} onChange={(e) => setFoamSpec({ ...foamSpec, expansionRatio: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input disabled={foamSpec.domainMode==="stratified_slug_control"||foamSpec.domainMode==="cavitation_venturi"} type="checkbox" checked={foamSpec.enableWakeRefinement !== false} onChange={(e) => setFoamSpec({ ...foamSpec, enableWakeRefinement: e.target.checked })} />
                  Wake Box Refinement + Sharp Edge .eMesh
                </label>

                {foamBuild.error&&<p role="alert">{foamBuild.error}</p>}
                {foamBundle && (
                  <div className="rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px] text-slate-300">
                    <div>Files: {foamBundle.files.length} · Est. Cells: ~{foamBundle.cellEstimate.toLocaleString()} · Re: {foamBundle.reynoldsNumber.toLocaleString()}</div>
                  </div>
                )}

                <button type="button" onClick={handleDownloadOpenFoamTar}
                  className="w-full rounded bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500">
                  Download OpenFOAM Case (.tar)
                </button>
              </div>

              <div className="flex flex-col gap-2 md:col-span-7">
                {foamBundle && (
                  <>
                    <div className="flex flex-wrap gap-1">
                      {foamBundle.files.map((f, idx) => (
                        <button key={f.path} type="button" onClick={() => setSelectedFileIdx(idx)}
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${selectedFileIdx === idx ? "bg-emerald-700 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>
                          {f.path}
                        </button>
                      ))}
                    </div>
                    <pre className="h-64 overflow-auto rounded border border-slate-800 bg-slate-950 p-2.5 font-mono text-[10px] leading-relaxed text-slate-200">
                      {foamBundle.files[selectedFileIdx]?.content ?? ""}
                    </pre>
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
