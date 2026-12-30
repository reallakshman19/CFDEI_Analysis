import {MultiphaseBenchmarkReceiptPanel} from "./MultiphaseBenchmarkReceiptPanel";
import {VenturiCavitationFields,VENTURI_EXAMPLE} from "./VenturiCavitationFields";
import {StratifiedSlugControlFields,WASP_SLUG_EXAMPLE,WASP_SLUG_SETTINGS,MOHMMED_SLUG_SETTINGS} from "./StratifiedSlugControlFields";
import {VofPlugControlFields,VOF_PLUG_EXAMPLE} from "./VofPlugControlFields";
import type {
  CfdExporterPort,
  MeshBufferPayload,
  OpenFoamCaseSpec,
  OpenFoamCheckMeshAudit,
  OpenFoamDaemonHealth,
  OpenFoamDaemonPort,
  OpenFoamDomainMode,
  OpenFoamForcePoint,
  OpenFoamJobStage,
  OpenFoamProbePoint,
  OpenFoamResidualPoint,
  OpenFoamSolverKind,
  OpenFoamTurbulenceModel,
  OpenFoamVtkSlicePayload,
} from "@g3d/core-contracts";
import { useEffect, useRef, useState } from "react";
import {
  ForceCoeffsConvergenceSvg,
  ProbePressurePsdSvg,
  ResidualConvergenceSvg,
  VtkSlicePreviewCanvas,
} from "./OpenFoamDaemonCharts";

export interface OpenFoamDaemonModalProps {
  open: boolean;
  caseName: string;
  seedFoamSpec?: OpenFoamCaseSpec | null;
  cfdExporter?: CfdExporterPort;
  daemonPort?: OpenFoamDaemonPort;
  activeCadMesh?: MeshBufferPayload | null;
  onDisplayVtkSlice3d?: (slice: OpenFoamVtkSlicePayload | null, field?: "velocity" | "pressure") => void;
  onClose: () => void;
}

export function OpenFoamDaemonModal({
  open, caseName, seedFoamSpec, cfdExporter, daemonPort, activeCadMesh, onDisplayVtkSlice3d, onClose,
}: OpenFoamDaemonModalProps) {
  const [daemonToken,setDaemonToken]=useState("");
  const [daemonUrl, setDaemonUrl] = useState("http://127.0.0.1:7842");
  const [health, setHealth] = useState<OpenFoamDaemonHealth | null>(null);
  const [connError, setConnError] = useState<string | null>(null);

  const [venturi,setVenturi]=useState(VENTURI_EXAMPLE);
  const [vof,setVof]=useState(VOF_PLUG_EXAMPLE);
  const [slug,setSlug]=useState(WASP_SLUG_EXAMPLE);
  const [domainMode, setDomainMode] = useState<OpenFoamDomainMode>("external_tunnel");
  const [bodyFit,setBodyFit]=useState({enabled:false,ratio:1.5,section:12,radial:6,axial:76,physicalForces:false,forceDt:.001,fieldStride:undefined as number|undefined});
  const [channel,setChannel]=useState({kind:"poiseuille" as NonNullable<OpenFoamCaseSpec["channelKind"]>,lengthM:2,gapM:.1,nx:40,ny:16,dt:.025});
  const [pipeIdMm, setPipeIdMm] = useState(154.1);
  const [branchIdMm, setBranchIdMm] = useState(77.9);
  const [deadLegLengthM, setDeadLegLengthM] = useState(0.3048);
  const [operatingPressureBarg, setOperatingPressureBarg] = useState(25);
  const [surfaceTensionNm, setSurfaceTensionNm] = useState(0.03);
  const [targetFreqHz, setTargetFreqHz] = useState<number | undefined>(undefined);
  const [customCaseName, setCustomCaseName] = useState(caseName);
  const [solver, setSolver] = useState<OpenFoamSolverKind>("simpleFoam");
  const [turbulence, setTurbulence] = useState<OpenFoamTurbulenceModel>("kOmegaSST");
  const [inletUx, setInletUx] = useState(15);
  const [fluidDensity, setFluidDensity] = useState(1.225);
  const [kinematicVisc, setKinematicVisc] = useState(1.5e-5);
  const [numProcs, setNumProcs] = useState(4);
  const [refineLvl, setRefineLvl] = useState<1 | 2 | 3>(2);
  const [prismLayers, setPrismLayers] = useState(3);
  const [enableWake, setEnableWake] = useState(true);
  const [featureAngleDeg, setFeatureAngleDeg] = useState(30);
  const [maxIters, setMaxIters] = useState(300);
  const [forceMock, setForceMock] = useState(false);

  const [jobMode,setJobMode]=useState<"mock"|"real"|null>(null);
  const [caseSha,setCaseSha]=useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const [stage, setStage] = useState<OpenFoamJobStage | "idle">("idle");
  const [residuals, setResiduals] = useState<OpenFoamResidualPoint[]>([]);
  const [forces, setForces] = useState<OpenFoamForcePoint[]>([]);
  const [probes, setProbes] = useState<OpenFoamProbePoint[]>([]);
  const [checkMesh, setCheckMesh] = useState<OpenFoamCheckMeshAudit | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [vtkSlice, setVtkSlice] = useState<OpenFoamVtkSlicePayload | null>(null);
  const [sliceField, setSliceField] = useState<"velocity" | "pressure">("velocity");

  const abortRef = useRef<AbortController | null>(null);

  const probeHealth = async () => {
    if (!daemonPort) return;
    setConnError(null);
    try {
      daemonPort.setBaseUrl(daemonUrl);daemonPort.setToken(daemonToken);
      const h = await daemonPort.checkHealth();
      setHealth(h);
      if (h.cpuCount > 0) setNumProcs((cur) => Math.min(cur, h.cpuCount));
    } catch (err) {
      setHealth(null);
      setConnError(err instanceof Error ? err.message : "Daemon unreachable.");
    }
  };

  useEffect(() => {
    if (open && seedFoamSpec) {
      setCustomCaseName(seedFoamSpec.caseName);
      if((seedFoamSpec.domainMode==="laminar_channel"||seedFoamSpec.domainMode==="laminar_round_pipe"))setChannel({kind:seedFoamSpec.channelKind??"poiseuille",lengthM:seedFoamSpec.channelLengthM??2,gapM:seedFoamSpec.channelGapM??.1,nx:seedFoamSpec.channelNx??40,ny:seedFoamSpec.channelNy??16,dt:seedFoamSpec.channelTimeStepS??.025});
      setDomainMode(seedFoamSpec.domainMode ?? "external_tunnel");if(seedFoamSpec.vofPlugControl)setVof(seedFoamSpec.vofPlugControl);if(seedFoamSpec.cavitationVenturi)setVenturi(seedFoamSpec.cavitationVenturi);if(seedFoamSpec.stratifiedSlugControl)setSlug(seedFoamSpec.stratifiedSlugControl);
      setBodyFit({enabled:seedFoamSpec.internalMeshMethod==="body_fitted_elbow",ratio:seedFoamSpec.bendRadiusRatio??1.5,section:seedFoamSpec.bodyFitSectionCells??12,radial:seedFoamSpec.bodyFitRadialCells??6,axial:seedFoamSpec.baseCellCountX??76,physicalForces:seedFoamSpec.recordPhysicalBoundaryForces??false,forceDt:seedFoamSpec.forceTimeStepS??.001,fieldStride:seedFoamSpec.forceFieldWriteIntervalSteps});
      setSolver(seedFoamSpec.solver);
      setTurbulence(seedFoamSpec.turbulence);
      setInletUx(seedFoamSpec.inletVelocityMs[0]);
      setFluidDensity(seedFoamSpec.fluidDensityKgM3);
      setKinematicVisc(seedFoamSpec.kinematicViscosityM2s);
      if (seedFoamSpec.pipeIdMm) setPipeIdMm(seedFoamSpec.pipeIdMm);
      if (seedFoamSpec.branchIdMm) setBranchIdMm(seedFoamSpec.branchIdMm);
      if (seedFoamSpec.deadLegLengthM) setDeadLegLengthM(seedFoamSpec.deadLegLengthM);
      if (seedFoamSpec.operatingPressureBarg !== undefined) setOperatingPressureBarg(seedFoamSpec.operatingPressureBarg);
      if (seedFoamSpec.surfaceTensionNm !== undefined) setSurfaceTensionNm(seedFoamSpec.surfaceTensionNm);
      setTargetFreqHz(seedFoamSpec.analyticalQuarterWaveHz);
    }
  }, [open, seedFoamSpec]);

  useEffect(() => {
    if (open) void probeHealth();
    return () => { abortRef.current?.abort(); };
  }, [open]);

  if (!open) return null;

  const isRunning = !["idle", "completed", "cancelled", "failed"].includes(stage);

  const buildCurrentSpec = (): OpenFoamCaseSpec => ({
    caseName: (customCaseName || caseName || "cad_wind_tunnel").replace(/[^A-Za-z0-9_-]/g, "_"),
    domainMode,
    ...(domainMode==="vof_plug_control"?{vofPlugControl:vof}:{}),
    ...(domainMode==="cavitation_venturi"?{cavitationVenturi:venturi}:{}),
    ...(domainMode==="stratified_slug_control"?{stratifiedSlugControl:slug}:{}),
    ...(domainMode==="internal_pipe_bend"&&bodyFit.enabled?{internalMeshMethod:"body_fitted_elbow" as const,bendRadiusRatio:bodyFit.ratio,bodyFitSectionCells:bodyFit.section,bodyFitRadialCells:bodyFit.radial,baseCellCountX:bodyFit.axial,recordPhysicalBoundaryForces:bodyFit.physicalForces,...(bodyFit.physicalForces&&solver==="pimpleFoam"?{forceTimeStepS:bodyFit.forceDt,forceFieldWriteIntervalSteps:bodyFit.fieldStride}:{})}:{}),
    ...((domainMode==="laminar_channel"||domainMode==="laminar_round_pipe")?{channelKind:channel.kind,channelLengthM:channel.lengthM,channelGapM:channel.gapM,channelNx:channel.nx,channelNy:channel.ny,...(channel.kind==="couette_startup"?{channelTimeStepS:channel.dt}:{})}:{}),
    solver,
    turbulence,
    inletVelocityMs: [domainMode==="stratified_slug_control"?slug.superficialLiquidMs+slug.superficialGasMs:inletUx, 0, 0],
    kinematicViscosityM2s: kinematicVisc,
    fluidDensityKgM3: fluidDensity,
    pipeIdMm,
    branchIdMm,
    deadLegLengthM,
    operatingPressureBarg,
    surfaceTensionNm,
    analyticalQuarterWaveHz: targetFreqHz,
    ambientTempK: 298.15,
    obstacleTempK: 358.15,
    snappyRefinementLevel: refineLvl,
    boundaryLayerCount: prismLayers,
    enableWakeRefinement: enableWake,
    featureAngleDeg,
    maxIterations: maxIters,
  });

  const handleDownloadTar = () => {
    if (!cfdExporter) return;
    try{setConnError(null);
    const bundle = cfdExporter.generateOpenFoamCase(buildCurrentSpec(), activeCadMesh ?? undefined);
    const bytes = cfdExporter.packOpenFoamTar(bundle);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: "application/x-tar" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${bundle.caseName}_openfoam.tar`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    }catch(e){setConnError(String(e));}
  };

  const handleSubmitAndStream = async () => {
    if (!cfdExporter || !daemonPort || domainMode==="vof_plug_control" || domainMode==="stratified_slug_control" || domainMode==="cavitation_venturi") return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setConnError(null);
    setResiduals([]);
    setForces([]);
    setProbes([]);
    setCheckMesh(null);
    setLogs([]);
    setVtkSlice(null);
    setStage("queued");

    try {
      daemonPort.setBaseUrl(daemonUrl);daemonPort.setToken(daemonToken);
      const bundle = cfdExporter.generateOpenFoamCase(buildCurrentSpec(), activeCadMesh ?? undefined);
      const tarBytes = cfdExporter.packOpenFoamTar(bundle);
      const handle = await daemonPort.submitCaseTar(tarBytes, {
        caseName: bundle.caseName,
        solver,
        numProcs,
        mockMode: forceMock,
      });
      setJobId(handle.jobId);setJobMode(handle.mode??null);setCaseSha(handle.caseSha256??"");
      setStage(handle.stage);

      await daemonPort.streamJob(
        handle.jobId,
        (ev) => {
          if (ev.type === "stage") setStage(ev.stage);
          else if (ev.type === "log") setLogs((prev) => [...prev.slice(-140), ev.line]);
          else if (ev.type === "residual") setResiduals((prev) => [...prev.slice(-400), ev.point]);
          else if (ev.type === "force") setForces((prev) => [...prev.slice(-400), ev.point]);
          else if (ev.type === "probe") setProbes((prev) => [...prev.slice(-400), ev.point]);
          else if (ev.type === "checkMesh") setCheckMesh(ev.audit);
          else if (ev.type === "error") { setStage("failed"); setConnError(ev.message); }
          else if (ev.type === "done") {
            setStage(ev.stage);
            if (ev.hasSlice) {
              void daemonPort.fetchSliceVtk(handle.jobId).then((s) => { if (s) setVtkSlice(s); }).catch(() => {});
            }
          }
        },
        ctrl.signal
      );
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setStage("failed");
        setConnError(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleCancel = async () => {
    abortRef.current?.abort();
    if (daemonPort && jobId) {
      try { await daemonPort.cancelJob(jobId); } catch { /* ignore */ }
    }
    setStage("cancelled");
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Vertical 3 Live WSL2 OpenFOAM CFD Daemon"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="font-semibold text-white">Vertical 3: Live WSL2 OpenFOAM CFD Daemon</span>
            <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${health?.ok ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>
              {health?.ok ? `${health.openFoamVersion} · ${health.cpuCount} CPUs${health.mockMode ? " (MOCK)" : ""}` : "DAEMON OFFLINE"}
            </span>
            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-sky-300 uppercase">{stage}</span>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12">
          {/* Left: Connection + Solver Config + Actions */}
          <div className="space-y-2.5 md:col-span-5">
            <div className="rounded border border-slate-800 bg-slate-950/75 px-2 py-1 font-mono text-[10px] text-slate-300">
              Domain: {domainMode === "internal_deadleg_tee" ? (
                <strong className="text-cyan-300">Internal Closed Dead-Leg Tee (ID {pipeIdMm} / Br {branchIdMm} mm)</strong>
              ) : domainMode === "internal_pipe_bend" ? (
                <strong className="text-cyan-300">Internal 90° Pipe Elbow (ID {pipeIdMm} mm)</strong>
              ) : activeCadMesh ? (
                <strong className="text-emerald-300">Active 3D Solid ({Math.floor(activeCadMesh.indices.length / 3).toLocaleString()} tris)</strong>
              ) : (
                <span className="text-amber-300">Default 0.2m cube (or switch to Internal Pipe)</span>
              )}
            </div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400">WSL2 Daemon Endpoint</div>
            <div className="flex gap-1.5">
              <input aria-label="Local daemon URL" value={daemonUrl} onChange={(e) => {setDaemonUrl(e.target.value);setHealth(null);}} className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]" />
              <button type="button" onClick={() => void probeHealth()} className="rounded bg-slate-800 px-2.5 py-1 text-sky-300 hover:bg-slate-700">Ping</button>
            </div>
            <label>Local daemon token<input aria-label="Local daemon token" type="password" autoComplete="off" value={daemonToken} onChange={e=>{setDaemonToken(e.target.value);setHealth(null);}} className="w-full bg-slate-950 rounded px-2 py-1"/></label>
            <p className="text-amber-300">Real execution requires an exact locally approved case archive SHA-256; mock is explicit and never qualifies CFD.</p>
            {!health && (
              <div className="rounded border border-amber-800/70 bg-amber-950/40 p-2 font-mono text-[10px] text-amber-200">
                Start daemon in WSL2:<br />
                <code>bash services/openfoam-daemon/start_daemon_wsl.sh</code><br />
                (or add <code>--mock</code> to test without OpenFOAM installed)
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 border-t border-slate-800 pt-2">
              <label>Case name<input aria-label="Case name" value={customCaseName} onChange={e=>setCustomCaseName(e.target.value)} className="w-full bg-slate-950 rounded p-1"/></label>
              <label>Fluid density (kg/m³)<input aria-label="FVM fluid density" type="number" step="any" value={fluidDensity} onChange={e=>setFluidDensity(Number(e.target.value))} className="w-full bg-slate-950 rounded p-1"/></label>
              <label>Kinematic viscosity (m²/s)<input aria-label="FVM kinematic viscosity" type="number" step="any" value={kinematicVisc} onChange={e=>setKinematicVisc(Number(e.target.value))} className="w-full bg-slate-950 rounded p-1"/></label>
              <label className="col-span-2 space-y-0.5"><span className="text-slate-400">Domain Topology</span>
                <select aria-label="Domain Topology" value={domainMode} onChange={(e) => {setDomainMode(e.target.value as OpenFoamDomainMode);if(domainMode==="cavitation_venturi")setSolver("simpleFoam");if(e.target.value==="cavitation_venturi"){setSolver("interPhaseChangeFoam");setTurbulence("kOmegaSST");setVenturi(VENTURI_EXAMPLE);setFluidDensity(997);setKinematicVisc(1.004e-6);setInletUx(13.7*(.01667/.05)**2);setNumProcs(1);}if(e.target.value==="stratified_slug_control"){setSolver("interFoam");setTurbulence("kOmegaSST");setInletUx(5.251);setKinematicVisc(.00098/997.1);setFluidDensity(997.1);setNumProcs(1);setSlug(WASP_SLUG_EXAMPLE);}if(e.target.value==="vof_plug_control"){setSolver("interFoam");setTurbulence("laminar");setInletUx(.1);setKinematicVisc(1e-6);setFluidDensity(1000);setMaxIters(80);setNumProcs(1);setVof(VOF_PLUG_EXAMPLE);}if(e.target.value==="laminar_channel"){setSolver("simpleFoam");setTurbulence("laminar");setInletUx(.1);setKinematicVisc(.001);setFluidDensity(1);setMaxIters(2000);setNumProcs(1);}if(e.target.value==="laminar_round_pipe"){setSolver("simpleFoam");setTurbulence("laminar");setPipeIdMm(40);setInletUx(.05);setKinematicVisc(1e-5);setFluidDensity(1000);setChannel(v=>({...v,lengthM:2,nx:40,ny:32}));setMaxIters(2000);setNumProcs(1);}}} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                  <option value="laminar_round_pipe">Analytic round pipe (FVM)</option>
                  <option value="cavitation_venturi">3D Venturi phase-change cavitation (FVM)</option>
                  <option value="stratified_slug_control">3D stratified slug generation (WASP candidate)</option>
                  <option value="vof_plug_control">3D periodic VOF plug transport</option>
                  <option value="laminar_channel">Analytic laminar channel (FVM)</option>
                  <option value="external_tunnel">External Bluff-Body Wind Tunnel</option>
                  <option value="internal_pipe_bend">Internal 90° Pipe Bend (FIT / Slug)</option>
                  <option value="internal_deadleg_tee">Internal Closed Dead-Leg Tee (FIP)</option>
                </select></label>
              {(domainMode==="cavitation_venturi"||domainMode==="stratified_slug_control")&&<MultiphaseBenchmarkReceiptPanel/>}
              {domainMode==="cavitation_venturi"&&<VenturiCavitationFields value={venturi} onChange={v=>{setVenturi(v);setInletUx((v.regime==="reentrant"?13.5:13.7)*(.01667/.05)**2);}}/>}
              {domainMode==="stratified_slug_control"&&<StratifiedSlugControlFields value={slug} onChange={setSlug} onPreset={p=>{const v=p==="WASP"?WASP_SLUG_SETTINGS:MOHMMED_SLUG_SETTINGS;setSlug(v.stratifiedSlugControl);setFluidDensity(v.fluidDensityKgM3);setKinematicVisc(v.kinematicViscosityM2s);setInletUx(v.inletVelocityMs[0]);}}/>}
              {domainMode==="vof_plug_control"&&<><VofPlugControlFields value={vof} onChange={setVof}/><p className="text-amber-300 col-span-2">Export-only control: initialization requires setFields before interFoam (included in Allrun). Live daemon path held until separately qualified.</p></>}
              {domainMode==="internal_pipe_bend"&&<><label>Elbow mesh method<select aria-label="Elbow mesh method" value={bodyFit.enabled?"body_fitted_elbow":"snappy"} onChange={e=>setBodyFit(v=>({...v,enabled:e.target.value==="body_fitted_elbow"}))} className="w-full bg-slate-950 p-1"><option value="snappy">Surface snappy (mesh qualification held)</option><option value="body_fitted_elbow">Parametric body-fit O-grid (candidate)</option></select></label>{bodyFit.enabled&&<>{([['Bend R/D','ratio'],['Section cells','section'],['Radial cells','radial'],['Total axial divisions','axial']] as const).map(([l,k])=><label key={k}>{l}<input aria-label={l} type="number" step="any" value={bodyFit[k]} onChange={e=>setBodyFit(v=>({...v,[k]:Number(e.target.value)}))} className="w-full bg-slate-950 p-1"/></label>)}<p className="text-sky-300">Body-fitted parametric elbow only. No snappy/prism settings applied. Strict mesh check before flow.</p><label><input aria-label="Record physical SI boundary forces" type="checkbox" checked={bodyFit.physicalForces} onChange={e=>setBodyFit(v=>({...v,physicalForces:e.target.checked}))}/> Record signed physical wall/port forces (candidate)</label>{bodyFit.physicalForces&&solver==="pimpleFoam"&&<label>Force source dt (s)<input aria-label="Force source dt (s)" type="number" step="any" value={bodyFit.forceDt} onChange={e=>setBodyFit(v=>({...v,forceDt:Number(e.target.value)}))}/></label>}{bodyFit.physicalForces&&solver==="pimpleFoam"&&<label>Full face-field write interval (steps; blank = final only)<input aria-label="Full face-field write interval" type="number" min="1" step="1" value={bodyFit.fieldStride??""} onChange={e=>setBodyFit(v=>({...v,fieldStride:e.target.value===""?undefined:Number(e.target.value)}))}/><span>Must divide total time steps. Aggregate references remain every step.</span></label>}</>}</>}
              {(domainMode==="internal_pipe_bend"||domainMode==="internal_deadleg_tee")&&<p role="status" className="text-amber-300">Conformal fluid boundary is a geometry candidate; CAD-domain flow and self-intersection qualification require separate checkMesh / actual FVM evidence.</p>}
              {domainMode==="laminar_channel"&&<><label>Channel benchmark<select aria-label="Channel benchmark" value={channel.kind} onChange={e=>{const kind=e.target.value as typeof channel.kind;setChannel({...channel,kind});setSolver(kind==="couette_startup"?"pimpleFoam":"simpleFoam");setTurbulence("laminar");if(kind==="couette_startup")setMaxIters(256);}}><option value="poiseuille">Plane Poiseuille</option><option value="couette">Plane Couette</option><option value="couette_startup">Transient Couette force control</option></select></label>{channel.kind==="couette_startup"&&<label>Fixed transient dt (s)<input aria-label="Fixed transient dt (s)" type="number" step="any" value={channel.dt} onChange={e=>setChannel({...channel,dt:Number(e.target.value)})}/></label>}{([["Channel length (m)","lengthM"],["Channel gap (m)","gapM"],["Channel Nx","nx"],["Channel Ny","ny"]] as const).map(([label,key])=><label key={key}>{label}<input aria-label={label} type="number" step="any" value={channel[key]} onChange={e=>setChannel({...channel,[key]:Number(e.target.value)})} className="w-full bg-slate-950 px-2 py-1"/></label>)}</>}
              {domainMode==="laminar_round_pipe"&&<><p className="col-span-2 text-sky-300">Hagen–Poiseuille axisymmetric wedge, pressure-gradient driven. 40 mm, Re 200 benchmark. Independent numerical qualification pending.</p>{([["Pipe length (m)","lengthM"],["Axial divisions","nx"],["Radial divisions","ny"]] as const).map(([label,key])=><label key={key}>{label}<input aria-label={label} type="number" step="any" value={channel[key]} onChange={e=>setChannel({...channel,[key]:Number(e.target.value)})} className="w-full bg-slate-950 px-2 py-1"/></label>)}</>}
              {(domainMode === "internal_pipe_bend" || domainMode === "internal_deadleg_tee" || domainMode==="laminar_round_pipe") && (
                <label className="space-y-0.5"><span className="text-slate-400">Pipe ID (mm)</span>
                  <input aria-label="Pipe ID (mm)" type="number" step={1} value={pipeIdMm} onChange={(e) => setPipeIdMm(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              )}
              {domainMode === "internal_deadleg_tee" && (
                <>
                  <label className="space-y-0.5"><span className="text-slate-400">Branch ID (mm)</span>
                    <input type="number" step={1} value={branchIdMm} onChange={(e) => setBranchIdMm(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Dead-Leg L (m)</span>
                    <input type="number" step={0.05} value={deadLegLengthM} onChange={(e) => setDeadLegLengthM(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </>
              )}
              <label className="space-y-0.5"><span className="text-slate-400">OpenFOAM Solver</span>
                <select disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} aria-label="OpenFOAM Solver" value={solver} onChange={(e) => setSolver(e.target.value as OpenFoamSolverKind)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                  <option value="simpleFoam">simpleFoam (Steady)</option>
                  <option value="pimpleFoam">pimpleFoam (Transient)</option>
                  <option value="buoyantBoussinesqSimpleFoam">buoyantBoussinesq</option>
                  <option value="rhoPimpleFoam">rhoPimpleFoam (Compressible)</option>
                  {domainMode==="cavitation_venturi"&&<option value="interPhaseChangeFoam">interPhaseChangeFoam (Isothermal cavitation)</option>}
                  <option value="interFoam">interFoam (VOF Slug)</option>
                </select></label>
              <label className="space-y-0.5"><span className="text-slate-400">Turbulence Model</span>
                <select disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} aria-label="Turbulence Model" value={turbulence} onChange={(e) => setTurbulence(e.target.value as OpenFoamTurbulenceModel)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                  <option value="kOmegaSST">k-ω SST</option>
                  <option value="kEpsilon">k-ε</option>
                  <option value="dynamicKEqn">Dynamic Smagorinsky LES</option>
                  <option value="kOmegaSSTDDES">k-ω SST DDES</option>
                  <option value="SpalartAllmarasDDES">Spalart-Allmaras DDES</option>
                  <option value="laminar">Laminar</option>
                </select></label>
              <label className="space-y-0.5"><span className="text-slate-400">{domainMode==="laminar_round_pipe"?"Reference mean U (m/s)":"Inlet Ux (m/s)"}</span>
                <input disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} aria-label={domainMode==="laminar_round_pipe"?"Reference mean U (m/s)":"Inlet Ux (m/s)"} type="number" step={1} value={inletUx} onChange={(e) => setInletUx(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">MPI Cores (-np)</span>
                <input disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} type="number" min={1} max={health?.cpuCount ?? 16} value={numProcs} onChange={(e) => setNumProcs(Math.max(1, Number(e.target.value)))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Snappy Refine Lvl</span>
                <select disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} value={refineLvl} onChange={(e) => setRefineLvl(Number(e.target.value) as 1 | 2 | 3)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                  <option value={1}>Level 1 (Fast)</option>
                  <option value={2}>Level 2 (Std)</option>
                  <option value={3}>Level 3 (Fine)</option>
                </select></label>
              <label className="space-y-0.5"><span className="text-slate-400">Prism Layers / Iter</span>
                <div className="flex gap-1">
                  <input disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} type="number" min={0} max={10} value={prismLayers} onChange={(e) => setPrismLayers(Number(e.target.value))} className="w-12 rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono" />
                  <input disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} aria-label="Maximum FVM iterations" type="number" step={50} value={maxIters} onChange={(e) => setMaxIters(Number(e.target.value))} className="flex-1 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono" />
                </div></label>
              <label className="space-y-0.5"><span className="text-slate-400">Feature Angle (°)</span>
                <input disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} type="number" min={10} max={85} step={5} value={featureAngleDeg} onChange={(e) => setFeatureAngleDeg(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="flex items-center gap-1.5 pt-4 text-[11px] text-slate-300">
                <input disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} type="checkbox" checked={enableWake} onChange={(e) => setEnableWake(e.target.checked)} />
                Wake Box + .eMesh
              </label>
            </div>

            <button type="button" disabled={!cfdExporter} onClick={async()=>{try{if(!cfdExporter)return;const b=cfdExporter.generateOpenFoamCase(buildCurrentSpec(),activeCadMesh??undefined),t=cfdExporter.packOpenFoamTar(b),bytes=new Uint8Array(t),sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).map(v=>v.toString(16).padStart(2,"0")).join("");setCaseSha(sha);const url=URL.createObjectURL(new Blob([bytes],{type:"application/x-tar"})),a=document.createElement("a");a.href=url;a.download=b.caseName+".tar";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setConnError(String(e));}}}>Prepare input archive and SHA-256 for local approval</button>
            {!jobId&&caseSha&&<p className="break-all">Prepared case SHA-256: {caseSha}</p>}
            <label className="flex items-center gap-2 text-slate-300">
              <input disabled={domainMode==="stratified_slug_control"||domainMode==="cavitation_venturi"} type="checkbox" checked={forceMock} onChange={(e) => setForceMock(e.target.checked)} />
              Force Dry-Run Mock Simulation (pipeline verification)
            </label>

            <div className="flex gap-1.5">
              <button type="button" disabled={isRunning || !health || domainMode==="vof_plug_control" || domainMode==="stratified_slug_control" || domainMode==="cavitation_venturi"} onClick={() => void handleSubmitAndStream()}
                className="flex-1 rounded bg-cyan-600 py-2 font-semibold text-white hover:bg-cyan-500 disabled:opacity-40">
                {isRunning ? `Running (${stage})...` : "Submit & Solve in WSL2 OpenFOAM"}
              </button>
              <button type="button" onClick={handleDownloadTar}
                className="rounded bg-emerald-700 px-2.5 py-2 font-semibold text-white hover:bg-emerald-600" title="Download ready-to-run OpenFOAM case .tar">
                .tar
              </button>
              {isRunning && (
                <button type="button" onClick={() => void handleCancel()} className="rounded bg-rose-600 px-3 py-2 font-semibold text-white hover:bg-rose-500">
                  Stop
                </button>
              )}
            </div>

            {jobId&&<p role="status" className="text-amber-300">{jobMode==="real"?"REAL FVM":jobMode==="mock"?"MOCK — no CFD authority":"Mode not verified"}; case SHA-256: {caseSha||"not verified"}</p>}
            {jobId && stage === "completed" && daemonPort && (
              <button type="button" onClick={async()=>{try{const blob=await daemonPort.fetchSolvedArchive(jobId),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=caseName+"_solved.tar";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(err){setConnError(String(err));}}}
                className="block w-full rounded bg-emerald-600 py-1.5 text-center font-semibold text-white hover:bg-emerald-500"
              >
                Download Solved OpenFOAM Case (.tar for ParaView)
              </button>
            )}

            {checkMesh && (
              <div className={`rounded border p-2 font-mono text-[10px] ${checkMesh.passed ? "border-emerald-800 bg-emerald-950/30 text-emerald-200" : "border-rose-800 bg-rose-950/40 text-rose-200"}`}>
                <div className="font-semibold">checkMesh: {checkMesh.passed ? "MESH OK" : "CHECK FAILED"}</div>
                <div>Cells: {checkMesh.cells.toLocaleString()} · Non-Ortho Max: {checkMesh.maxNonOrthoDeg.toFixed(1)}°</div>
                <div>Max Skewness: {checkMesh.maxSkewness.toFixed(2)} · Max AR: {checkMesh.maxAspectRatio.toFixed(1)}</div>
              </div>
            )}

            {connError && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{connError}</div>}
          </div>

          {/* Right: Live Residual Chart, Force Coeffs, VTK Midplane Slice & Solver Console */}
          <div className="space-y-2.5 md:col-span-7">
            <ResidualConvergenceSvg points={residuals} />
            {probes.length >= 6 && <ProbePressurePsdSvg probes={probes} targetFreqHz={targetFreqHz} />}
            {forces.length > 1 && <ForceCoeffsConvergenceSvg points={forces} />}

            {vtkSlice && (
              <div className="space-y-1">
                <div className="flex items-center justify-between font-mono text-[10px] text-slate-300">
                  <span>OpenFOAM VTK Mid-Plane Cut ({vtkSlice.triangleCount.toLocaleString()} tris · Max |U| = {vtkSlice.maxSpeedMs.toFixed(1)} m/s)</span>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => { setSliceField("velocity"); onDisplayVtkSlice3d?.(vtkSlice, "velocity"); }} className={`rounded px-1.5 py-0.5 ${sliceField === "velocity" ? "bg-sky-600 text-white" : "bg-slate-800"}`}>|U|</button>
                    <button type="button" onClick={() => { setSliceField("pressure"); onDisplayVtkSlice3d?.(vtkSlice, "pressure"); }} className={`rounded px-1.5 py-0.5 ${sliceField === "pressure" ? "bg-sky-600 text-white" : "bg-slate-800"}`}>p</button>
                    {onDisplayVtkSlice3d && <button type="button" onClick={() => onDisplayVtkSlice3d(vtkSlice, sliceField)} className="rounded bg-emerald-700 px-1.5 py-0.5 text-white hover:bg-emerald-600">3D Overlay</button>}
                  </div>
                </div>
                <VtkSlicePreviewCanvas slice={vtkSlice} field={sliceField} />
              </div>
            )}

            <pre className="h-32 overflow-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[10px] leading-snug text-slate-300">
              {logs.length > 0 ? logs.join("\n") : "OpenFOAM daemon console output will stream here in real time..."}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
