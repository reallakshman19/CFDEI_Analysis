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

export function CfdLbmModal({ open, caseName, seedFoamSpec, cfdExporter, lbmSolver, onClose }: CfdLbmModalProps) {
  const [tab, setTab] = useState<"lbm" | "openfoam">(seedFoamSpec ? "openfoam" : "lbm");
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

  // OpenFOAM escape-hatch case spec
  const [foamSpec, setFoamSpec] = useState<OpenFoamCaseSpec>({
    caseName: caseName || "cad_wind_tunnel",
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
  });
  const [selectedFileIdx, setSelectedFileIdx] = useState(0);

  const foamBundle = useMemo(
    () => (cfdExporter ? cfdExporter.generateOpenFoamCase({ ...foamSpec, caseName: foamSpec.caseName || caseName }) : null),
    [cfdExporter, foamSpec, caseName]
  );

  useEffect(() => {
    if (open && seedFoamSpec) {
      setFoamSpec(seedFoamSpec);
      setTab("openfoam");
    }
  }, [open, seedFoamSpec]);

  // Reset LBM grid when modal opens or geometry/physics changes
  useEffect(() => {
    if (!open || !lbmSolver) return;
    let active = true;
    void lbmSolver.init().then(() => {
      if (!active) return;
      lbmSolver.reset(lbmSpec);
      setFrame(lbmSolver.step(20));
    });
    return () => { active = false; };
  }, [open, lbmSolver, lbmSpec]);

  // Live animation loop when Play is active
  useEffect(() => {
    if (!open || !running || !lbmSolver) return;
    let rafId = 0;
    const tick = () => {
      setFrame(lbmSolver.step(6));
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
                  <select value={lbmSpec.obstaclePreset} onChange={(e) => setLbmSpec({ ...lbmSpec, obstaclePreset: e.target.value as LbmObstaclePreset })}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">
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
                    <option value="vorticity">Z-Vorticity ω_z (Wake Shedding)</option>
                    <option value="pressure">Pressure Coefficient Cp</option>
                    <option value="temperature">Thermal Plume T (°C)</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5"><span className="text-slate-400">Inlet U (m/s)</span>
                    <input type="number" step={1} value={lbmSpec.inletVelocityMs} onChange={(e) => setLbmSpec({ ...lbmSpec, inletVelocityMs: Math.max(0.5, Number(e.target.value)) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">LES Cs</span>
                    <input type="number" step={0.02} value={lbmSpec.smagorinskyCs} onChange={(e) => setLbmSpec({ ...lbmSpec, smagorinskyCs: Math.max(0, Number(e.target.value)) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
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
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-slate-300">
                    Mid-Plane Z={Math.floor(lbmSpec.nz / 2)} · Grid {lbmSpec.nx}×{lbmSpec.ny}×{lbmSpec.nz} · Step {frame?.step ?? 0}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-300 uppercase">
                    {frame?.backend ?? "cpu-f32"} {frame?.stable === false ? "· UNSTABLE" : "· STABLE"}
                  </span>
                </div>

                <canvas
                  ref={canvasRef}
                  style={{ imageRendering: "auto" }}
                  className="h-60 w-full rounded border border-slate-700 bg-slate-950"
                />

                {frame && (
                  <div className="grid grid-cols-3 gap-2 rounded border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-[11px]">
                    <div>Drag Cd: <span className="text-rose-300">{frame.dragCoeffCd.toFixed(3)}</span></div>
                    <div>Lift Cl: <span className="text-amber-300">{frame.liftCoeffCl.toFixed(3)}</span></div>
                    <div>Max |U|: <span className="text-sky-300">{frame.maxSpeedMs.toFixed(1)} m/s</span></div>
                    <div>Reynolds Re: <span className="text-slate-200">{frame.reynoldsNumber.toLocaleString()}</span></div>
                    <div>Lattice Ma: <span className="text-slate-300">{frame.machLattice}</span></div>
                    <div>Outlet T_avg: <span className="text-emerald-300">{frame.avgOutletTempC.toFixed(1)} °C</span></div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2 md:col-span-5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">OpenFOAM v11 / v2312 Case Setup</div>
                <label className="block space-y-0.5"><span className="text-slate-400">Case Directory Name</span>
                  <input value={foamSpec.caseName} onChange={(e) => setFoamSpec({ ...foamSpec, caseName: e.target.value })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                <label className="block space-y-0.5"><span className="text-slate-400">Domain Topology</span>
                  <select value={foamSpec.domainMode ?? "external_tunnel"} onChange={(e) => setFoamSpec({ ...foamSpec, domainMode: e.target.value as OpenFoamDomainMode })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                    <option value="external_tunnel">External Bluff-Body Wind Tunnel</option>
                    <option value="internal_pipe_bend">Internal 90° Pipe Bend (FIT / Slug)</option>
                    <option value="internal_deadleg_tee">Internal Closed Dead-Leg Tee (FIP)</option>
                  </select></label>
                <div className="grid grid-cols-2 gap-2">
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
                    <select value={foamSpec.solver} onChange={(e) => setFoamSpec({ ...foamSpec, solver: e.target.value as OpenFoamSolverKind })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                      <option value="simpleFoam">simpleFoam (Steady)</option>
                      <option value="pimpleFoam">pimpleFoam (Transient)</option>
                      <option value="buoyantBoussinesqSimpleFoam">buoyantBoussinesq (CHT)</option>
                      <option value="rhoPimpleFoam">rhoPimpleFoam (Compressible)</option>
                      <option value="interFoam">interFoam (VOF Multiphase)</option>
                    </select></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Turbulence</span>
                    <select value={foamSpec.turbulence} onChange={(e) => setFoamSpec({ ...foamSpec, turbulence: e.target.value as OpenFoamTurbulenceModel })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]">
                      <option value="kOmegaSST">k-omega SST</option>
                      <option value="kEpsilon">k-epsilon</option>
                      <option value="dynamicKEqn">Dynamic Smagorinsky LES</option>
                      <option value="kOmegaSSTDDES">k-omega SST DDES</option>
                      <option value="SpalartAllmarasDDES">Spalart-Allmaras DDES</option>
                      <option value="laminar">Laminar</option>
                    </select></label>
                  {(foamSpec.solver === "interFoam" || foamSpec.solver === "rhoPimpleFoam") && (
                    <>
                      <label className="space-y-0.5"><span className="text-slate-400">Pressure P (barg)</span>
                        <input type="number" step={1} value={foamSpec.operatingPressureBarg ?? 25} onChange={(e) => setFoamSpec({ ...foamSpec, operatingPressureBarg: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                      <label className="space-y-0.5"><span className="text-slate-400">Sigma (N/m, VOF)</span>
                        <input type="number" step={0.005} value={foamSpec.surfaceTensionNm ?? 0.03} onChange={(e) => setFoamSpec({ ...foamSpec, surfaceTensionNm: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                    </>
                  )}
                  <label className="space-y-0.5"><span className="text-slate-400">Inlet Ux (m/s)</span>
                    <input type="number" step={1} value={foamSpec.inletVelocityMs[0]} onChange={(e) => setFoamSpec({ ...foamSpec, inletVelocityMs: [Number(e.target.value), 0, 0] })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Density ρ (kg/m³)</span>
                    <input type="number" step={0.1} value={foamSpec.fluidDensityKgM3} onChange={(e) => setFoamSpec({ ...foamSpec, fluidDensityKgM3: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Snappy Level</span>
                    <select value={foamSpec.snappyRefinementLevel ?? 2} onChange={(e) => setFoamSpec({ ...foamSpec, snappyRefinementLevel: Number(e.target.value) as 1 | 2 | 3 })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono">
                      <option value={1}>Level 1 (Fast)</option>
                      <option value={2}>Level 2 (Standard)</option>
                      <option value={3}>Level 3 (Fine)</option>
                    </select></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Prism Layers</span>
                    <input type="number" min={0} max={10} value={foamSpec.boundaryLayerCount ?? 3} onChange={(e) => setFoamSpec({ ...foamSpec, boundaryLayerCount: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Feature Angle (°)</span>
                    <input type="number" min={10} max={85} step={5} value={foamSpec.featureAngleDeg ?? 30} onChange={(e) => setFoamSpec({ ...foamSpec, featureAngleDeg: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                  <label className="space-y-0.5"><span className="text-slate-400">Prism Expansion</span>
                    <input type="number" min={1.05} max={1.5} step={0.05} value={foamSpec.expansionRatio ?? 1.2} onChange={(e) => setFoamSpec({ ...foamSpec, expansionRatio: Number(e.target.value) })} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input type="checkbox" checked={foamSpec.enableWakeRefinement !== false} onChange={(e) => setFoamSpec({ ...foamSpec, enableWakeRefinement: e.target.checked })} />
                  Wake Box Refinement + Sharp Edge .eMesh
                </label>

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
