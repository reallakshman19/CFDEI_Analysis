import type {
  DisplayUnit,
  FeaConstraint,
  FeaLoad,
  FeaResultPayload,
  FeaStudySpec,
  Generic3dDocument,
  MaterialSpec,
  ModalResultPayload,ModalHarmonicSettings,ModalHarmonicResultPayload,
  ThermalBoundaryCondition,
  ThermalResultPayload,
  Vec3,
  VolumeMeshPayload,
  StressLinearizationPayload,
  VolumetricSlicePayload,
  WorkerProgress,
} from "@g3d/core-contracts";
import type { ViewportPickHit } from "@g3d/viewport-gpu";
import { useState } from "react";
import { MATERIAL_PRESETS } from "./materialLibrary";
import { MeshSettingsSection } from "./MeshSettingsSection";
import { analysisFaceRef } from "./analysisFaceRef";

export interface SimulationRunOutput {
  mesh: VolumeMeshPayload;
  staticResult?: FeaResultPayload;
  modalResult?: ModalResultPayload;
  thermalResult?: ThermalResultPayload;
}

export interface SimulationActions {
  solveHarmonic?:(doc:Generic3dDocument,study:FeaStudySpec,mesh:VolumeMeshPayload,settings:ModalHarmonicSettings)=>Promise<ModalHarmonicResultPayload>;
  generateMeshOnly?: (
    doc: Generic3dDocument,
    study: FeaStudySpec,
    onProgress: (ev: WorkerProgress) => void
  ) => Promise<VolumeMeshPayload>;
  runStudy: (
    doc: Generic3dDocument,
    study: FeaStudySpec,
    onProgress: (ev: WorkerProgress) => void,
    cachedMesh?: VolumeMeshPayload | null
  ) => Promise<SimulationRunOutput>;
  sliceVolumeMesh?: (
    mesh: VolumeMeshPayload,
    result: FeaResultPayload,
    scalarArray: Float32Array,
    planeNormal: Vec3,
    planeOffset: number
  ) => Promise<VolumetricSlicePayload>;
  linearizeStress?: (
    mesh: VolumeMeshPayload,
    result: FeaResultPayload,
    pointA: Vec3,
    pointB: Vec3,
    numSamples?: number
  ) => Promise<StressLinearizationPayload>;
  cancelActiveJob: () => void;
  exportStep: (doc: Generic3dDocument, nodeId: string) => Promise<void>;
  exportCalculixInp: (doc: Generic3dDocument, study: FeaStudySpec, mesh: VolumeMeshPayload) => Promise<void>;
  exportParaViewVtu: (mesh: VolumeMeshPayload, result?: FeaResultPayload) => Promise<void>;
}

export interface SimulateInspectorProps {
  selectedHit: ViewportPickHit | null;
  displayUnit?: DisplayUnit;
  study: FeaStudySpec;
  progress: WorkerProgress | null;
  errorText: string | null;
  activeResult: FeaResultPayload | null;
  simRunning?: boolean;
  hasMesh?: boolean;
  meshCached?: boolean;
  onPreviewMesh?: () => void;
  onStudyChange: (next: FeaStudySpec) => void;
  onAssignMaterial: (material: MaterialSpec) => void;
}

export function SimulateInspector({
  selectedHit, displayUnit = "mm", study, progress, errorText, activeResult,
  simRunning = false, hasMesh = false, meshCached = false, onPreviewMesh, onStudyChange, onAssignMaterial,
}: SimulateInspectorProps) {
  const [bcKind, setBcKind] = useState<"fixed" | "sliding" | "cylindrical" | "elastic" | "prescribed">("fixed");
  const [stiffnessNm3, setStiffnessNm3] = useState(1e8);
  const [prescribedMm, setPrescribedMm] = useState(1.0);
  const [fixAxial, setFixAxial] = useState(true);

  const [loadKind, setLoadKind] = useState<"force" | "pressure" | "gravity">("force");
  const [forceVec, setForceVec] = useState<Vec3>([0, -1000, 0]);
  const [pressureMpa, setPressureMpa] = useState(2.5);

  const [thermKind, setThermKind] = useState<"fixed_temp" | "convection" | "heat_flux">("fixed_temp");
  const [tempC, setTempC] = useState(95);
  const [convH, setConvH] = useState(25);
  const [ambientC, setAmbientC] = useState(20);
  const [fluxWm2, setFluxWm2] = useState(5000);

  const canBindFace = Boolean(selectedHit && selectedHit.faceId > 0 && selectedHit.worldPoint && selectedHit.worldNormal);
  const isThermal = study.analysisType === "thermal_steady" || study.analysisType === "coupled_thermal_static";
  const isModal = study.analysisType === "modal";

  const addSupport = () => {
    if (!selectedHit || selectedHit.faceId <= 0) return;
    const targets = [analysisFaceRef(selectedHit)];
    const id = `bc_${bcKind}_${Date.now().toString(36)}`;
    let next: FeaConstraint;
    if (bcKind === "fixed") next = { id, kind: "fixed", targets };
    else if (bcKind === "sliding") next = { id, kind: "sliding", targets, normalOverride: selectedHit.worldNormal };
    else if (bcKind === "cylindrical") {
      next = { id, kind: "cylindrical", targets, axisOrigin: selectedHit.worldPoint ?? [0, 0, 0], axisDir: [0, 1, 0], fixAxial, fixTangential: false };
    } else if (bcKind === "elastic") {
      next = { id, kind: "elastic", targets, stiffnessNm3 };
    } else {
      next = { id, kind: "prescribed", targets, direction: selectedHit.worldNormal ?? [0, 1, 0], valueM: prescribedMm * 0.001 };
    }
    onStudyChange({ ...study, constraints: [...study.constraints, next] });
  };

  const addLoad = () => {
    const id = `ld_${loadKind}_${Date.now().toString(36)}`;
    let next: FeaLoad;
    if (loadKind === "gravity") {
      next = { id, kind: "gravity", accelerationMs2: [0, -9.81, 0] };
    } else {
      if (!selectedHit || selectedHit.faceId <= 0) return;
      const targets = [analysisFaceRef(selectedHit)];
      next = loadKind === "pressure"
        ? { id, kind: "pressure", targets, pressurePa: pressureMpa * 1e6 }
        : { id, kind: "force", targets, vectorN: [...forceVec] as Vec3 };
    }
    onStudyChange({ ...study, loads: [...study.loads, next] });
  };

  const addThermalBc = () => {
    if (!selectedHit || selectedHit.faceId <= 0) return;
    const targets = [analysisFaceRef(selectedHit)];
    const id = `tb_${thermKind}_${Date.now().toString(36)}`;
    const nextBc: ThermalBoundaryCondition =
      thermKind === "fixed_temp" ? { id, kind: "fixed_temp", targets, temperatureC: tempC }
      : thermKind === "convection" ? { id, kind: "convection", targets, hWm2K: convH, ambientTempC: ambientC }
      : { id, kind: "heat_flux", targets, fluxWm2 };
    const prev = study.thermalSettings ?? { referenceTempC: 20, boundaries: [] };
    onStudyChange({ ...study, thermalSettings: { ...prev, boundaries: [...prev.boundaries, nextBc] } });
  };

  return (
    <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3 text-xs">
      <section className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Material</div>
        <select
          onChange={(e) => { const p = MATERIAL_PRESETS.find((m) => m.id === e.target.value); if (p) onAssignMaterial(p); }}
          defaultValue={MATERIAL_PRESETS[0].id}
          className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
        >
          {MATERIAL_PRESETS.map((m) => (
            <option key={m.id} value={m.id}>{m.name} ({((m.engineering?.yieldStrengthPa ?? 0) / 1e6).toFixed(0)} MPa)</option>
          ))}
        </select>
      </section>

      <div className="rounded border border-slate-800 bg-slate-950/80 px-2 py-1.5 font-mono text-[10px] text-slate-300">
        {canBindFace ? `Selected: ${selectedHit!.nodeId} · Face #${selectedHit!.faceId}` : "Click any 3D face to attach supports or loads"}
      </div>

      {/* Structural Supports */}
      {study.analysisType !== "thermal_steady" && (
        <section className="space-y-1.5 border-t border-slate-800 pt-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">Add Support</div>
          <select value={bcKind} onChange={(e) => setBcKind(e.target.value as typeof bcKind)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100">
            <option value="fixed">Fixed Support (u=0)</option>
            <option value="sliding">Sliding Plane (Local SO(3))</option>
            <option value="cylindrical" disabled={study.meshSettings.formulation==="shell_quad"}>Cylindrical Bore/Pin</option>
            <option value="elastic" disabled={study.meshSettings.formulation==="shell_quad"}>Elastic Foundation (N/m³)</option>
            <option value="prescribed" disabled={study.meshSettings.formulation==="shell_quad"}>Prescribed Displacement</option>
          </select>
          {study.meshSettings.formulation==="shell_quad" && <div className="text-amber-300 text-[10px]">MITC4 shell supports fixed and axis-aligned sliding only; no substitute supports.</div>}
          {bcKind === "cylindrical" && (
            <label className="flex items-center gap-2 text-[11px] text-slate-300">
              <input type="checkbox" checked={fixAxial} onChange={(e) => setFixAxial(e.target.checked)} />
              Fix axial translation along Y
            </label>
          )}
          {bcKind === "elastic" && (
            <input type="number" value={stiffnessNm3} onChange={(e) => setStiffnessNm3(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]" placeholder="Stiffness N/m³" />
          )}
          {bcKind === "prescribed" && (
            <input type="number" step={0.1} value={prescribedMm} onChange={(e) => setPrescribedMm(Number(e.target.value))} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px]" placeholder="Displacement (mm)" />
          )}
          <button type="button" disabled={!canBindFace} onClick={addSupport} className="w-full rounded bg-emerald-700/85 py-1 text-[11px] font-medium text-white hover:bg-emerald-600 disabled:opacity-35">
            + Apply Support to Face
          </button>
        </section>
      )}

      {/* Structural Loads */}
      {(study.analysisType === "linear_static" || study.analysisType === "coupled_thermal_static") && (
        <section className="space-y-1.5 border-t border-slate-800 pt-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Add Mechanical Load</div>
          <select value={loadKind} onChange={(e) => setLoadKind(e.target.value as typeof loadKind)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100">
            <option value="force">Total Face Force (N)</option>
            <option value="pressure">Uniform Normal Pressure (MPa, positive inward)</option>
            <option value="gravity">Gravity (-9.81 m/s² Y)</option>
          </select>
          {loadKind === "force" && (
            <div className="grid grid-cols-3 gap-1">
              {(["Fx", "Fy", "Fz"] as const).map((lbl, idx) => (
                <input key={lbl} type="number" value={forceVec[idx]} aria-label={lbl}
                  onChange={(e) => { const v: Vec3 = [...forceVec]; v[idx] = Number(e.target.value); setForceVec(v); }}
                  className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px]" />
              ))}
            </div>
          )}
          {loadKind === "pressure" && (
            <label className="flex items-center justify-between text-[11px] text-slate-300">
              <span>Pressure (MPa)</span>
              <input type="number" step={0.5} value={pressureMpa} onChange={(e) => setPressureMpa(Number(e.target.value))} className="w-24 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono" />
            </label>
          )}
          <button type="button" disabled={loadKind !== "gravity" && !canBindFace} onClick={addLoad} className="w-full rounded bg-amber-700/85 py-1 text-[11px] font-medium text-white hover:bg-amber-600 disabled:opacity-35">
            + Apply Load
          </button>
        </section>
      )}

      {/* Thermal BCs */}
      {isThermal && (
        <section className="space-y-1.5 border-t border-slate-800 pt-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">Thermal Boundary</div>
          <select value={thermKind} onChange={(e) => setThermKind(e.target.value as typeof thermKind)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100">
            <option value="fixed_temp">Fixed Temperature (°C)</option>
            <option value="convection">Convection (h, T∞)</option>
            <option value="heat_flux">Surface Heat Flux (W/m²)</option>
          </select>
          {thermKind === "fixed_temp" && (
            <label className="flex items-center justify-between text-[11px]"><span>Temp (°C)</span><input type="number" value={tempC} onChange={(e) => setTempC(Number(e.target.value))} className="w-20 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono" /></label>
          )}
          {thermKind === "convection" && (
            <div className="grid grid-cols-2 gap-1.5">
              <input type="number" value={convH} onChange={(e) => setConvH(Number(e.target.value))} className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px]" placeholder="h W/m²K" />
              <input type="number" value={ambientC} onChange={(e) => setAmbientC(Number(e.target.value))} className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px]" placeholder="T_amb °C" />
            </div>
          )}
          {thermKind === "heat_flux" && (
            <label className="flex items-center justify-between text-[11px]"><span>Flux (W/m²)</span><input type="number" value={fluxWm2} onChange={(e) => setFluxWm2(Number(e.target.value))} className="w-24 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono" /></label>
          )}
          <button type="button" disabled={!canBindFace} onClick={addThermalBc} className="w-full rounded bg-rose-700/85 py-1 text-[11px] font-medium text-white hover:bg-rose-600 disabled:opacity-35">
            + Apply Thermal BC
          </button>
        </section>
      )}

      <MeshSettingsSection
        selectedHit={selectedHit}
        displayUnit={displayUnit}
        study={study}
        simRunning={simRunning}
        meshCached={meshCached}
        hasMesh={hasMesh}
        onStudyChange={onStudyChange}
        onPreviewMesh={onPreviewMesh}
      />
      {isModal && (
        <label className="flex items-center justify-between text-[11px]">
          <span className="text-slate-400">Modes to extract</span>
          <input type="number" min={1} max={24} value={study.modalSettings?.numModes ?? 6}
            onChange={(e) => onStudyChange({ ...study, modalSettings: { ...(study.modalSettings ?? { numModes: 6 }), numModes: Math.max(1, Math.min(24, Number(e.target.value))) } })}
            className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono" />
        </label>
      )}

      {progress && (
        <div className="space-y-1 border-t border-slate-800 pt-2">
          <div className="h-1.5 w-full overflow-hidden rounded bg-slate-800">
            <div className="h-full bg-sky-500 transition-all" style={{ width: `${Math.min(100, Math.max(0, progress.progress))}%` }} />
          </div>
          <div className="truncate font-mono text-[10px] text-slate-400">{progress.stage}: {progress.detail ?? `${progress.progress}%`}</div>
        </div>
      )}
      {errorText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{errorText}</div>}
      {activeResult && activeResult.warnings.length > 0 && (
        <div className="space-y-1">
          {activeResult.warnings.map((w, idx) => (
            <div key={`${w.code}_${idx}`} className="rounded border border-amber-800/70 bg-amber-950/50 p-2 text-[10px] text-amber-200">
              <span className="font-mono font-semibold">{w.code}: </span>{w.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
