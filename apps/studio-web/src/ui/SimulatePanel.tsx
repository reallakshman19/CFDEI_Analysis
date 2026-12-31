import type {
  FeaConstraint,
  FeaLoad,
  FeaMeshPreset,
  FeaResultPayload,
  FeaStudySpec,
  Generic3dDocument,
  MaterialSpec,
  VolumeMeshPayload,
  WorkerProgress,
} from "@g3d/core-contracts";
import type { ViewportPickHit } from "@g3d/viewport-gpu";
import { useState } from "react";
import { MATERIAL_PRESETS } from "./materialLibrary";

export interface SimulationActions {
  runMeshAndSolve: (
    doc: Generic3dDocument,
    study: FeaStudySpec,
    onProgress: (ev: WorkerProgress) => void
  ) => Promise<{ mesh: VolumeMeshPayload; result: FeaResultPayload }>;
  cancelActiveJob: () => void;
  exportStep: (doc: Generic3dDocument, nodeId: string) => Promise<void>;
  exportCalculixInp: (doc: Generic3dDocument, study: FeaStudySpec, mesh: VolumeMeshPayload) => Promise<void>;
  exportParaViewVtu: (mesh: VolumeMeshPayload, result?: FeaResultPayload) => Promise<void>;
}

export interface SimulatePanelProps {
  doc: Generic3dDocument;
  selectedHit: ViewportPickHit | null;
  study: FeaStudySpec;
  onStudyChange: (next: FeaStudySpec) => void;
  onAssignMaterial: (material: MaterialSpec) => void;
  actions: SimulationActions;
  activeMesh: VolumeMeshPayload | null;
  activeResult: FeaResultPayload | null;
  onSimulationComplete: (mesh: VolumeMeshPayload, result: FeaResultPayload) => void;
}

export function SimulatePanel({
  doc, selectedHit, study, onStudyChange, onAssignMaterial, actions, activeMesh, activeResult, onSimulationComplete,
}: SimulatePanelProps) {
  const [forceYNewton, setForceYNewton] = useState(-500);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<WorkerProgress | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const canBindFace = Boolean(selectedHit && selectedHit.faceId > 0);
  const primaryNodeId = study.targetNodeIds[0] ?? doc.rootNodeIds[0];

  const addFixedSupport = () => {
    if (!selectedHit || selectedHit.faceId <= 0) return;
    const next: FeaConstraint = {
      id: `fix_${Date.now().toString(36)}`, kind: "fixed",
      targets: [{ nodeId: selectedHit.nodeId, kind: "face", entityId: selectedHit.faceId }],
    };
    onStudyChange({ ...study, constraints: [...study.constraints, next] });
  };

  const addFaceForce = () => {
    if (!selectedHit || selectedHit.faceId <= 0) return;
    const next: FeaLoad = {
      id: `load_${Date.now().toString(36)}`, kind: "force",
      targets: [{ nodeId: selectedHit.nodeId, kind: "face", entityId: selectedHit.faceId }],
      vectorN: [0, forceYNewton, 0],
    };
    onStudyChange({ ...study, loads: [...study.loads, next] });
  };

  const toggleGravity = () => {
    const hasGravity = study.loads.some((l) => l.kind === "gravity");
    const loads = hasGravity
      ? study.loads.filter((l) => l.kind !== "gravity")
      : [...study.loads, { id: "grav_earth", kind: "gravity" as const, accelerationMs2: [0, -9.81, 0] as [number, number, number] }];
    onStudyChange({ ...study, loads });
  };

  const handleRun = async () => {
    setRunning(true);
    setErrorText(null);
    setProgress({ reqId: "ui", kind: "progress", progress: 2, stage: "prepare", detail: "Starting lazy FEA workers..." });
    try {
      const targetNodeIds = study.targetNodeIds.length > 0 ? study.targetNodeIds : doc.rootNodeIds.slice(0, 1);
      const { mesh, result } = await actions.runMeshAndSolve(doc, { ...study, targetNodeIds }, setProgress);
      onSimulationComplete(mesh, result);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 text-xs">
      <section className="space-y-1.5">
        <div className="font-semibold text-slate-200">1. Material Preset</div>
        <select
          onChange={(e) => { const p = MATERIAL_PRESETS.find((m) => m.id === e.target.value); if (p) onAssignMaterial(p); }}
          defaultValue={MATERIAL_PRESETS[0].id}
          className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
        >
          {MATERIAL_PRESETS.map((m) => (
            <option key={m.id} value={m.id}>{m.name} ({((m.engineering?.yieldStrengthPa ?? 0) / 1e6).toFixed(0)} MPa yield)</option>
          ))}
        </select>
      </section>

      <section className="space-y-1.5 border-t border-slate-800 pt-2.5">
        <div className="font-semibold text-slate-200">2. Boundary Conditions</div>
        <div className="rounded bg-slate-950/70 p-2 font-mono text-[11px] text-slate-400">
          {canBindFace ? `Active Face: ${selectedHit!.nodeId} · Face #${selectedHit!.faceId}` : "Click a 3D face in the viewport to bind supports or loads."}
        </div>
        <div className="flex gap-1.5">
          <button type="button" disabled={!canBindFace} onClick={addFixedSupport} className="flex-1 rounded bg-slate-800 px-2 py-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40">
            + Fixed Face
          </button>
          <button type="button" onClick={toggleGravity} className={`rounded px-2 py-1.5 ${study.loads.some((l) => l.kind === "gravity") ? "bg-sky-700 text-white" : "bg-slate-800 text-slate-200 hover:bg-slate-700"}`}>
            Gravity
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <input type="number" value={forceYNewton} onChange={(e) => setForceYNewton(Number(e.target.value))} className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100" aria-label="Vertical force in Newtons" />
          <span className="font-mono text-[11px] text-slate-400">N (Y)</span>
          <button type="button" disabled={!canBindFace} onClick={addFaceForce} className="ml-auto rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700 disabled:opacity-40">
            + Load Face
          </button>
        </div>
        <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
          <span>Supports: {study.constraints.length} · Loads: {study.loads.length}</span>
          {(study.constraints.length > 0 || study.loads.length > 0) && (
            <button type="button" onClick={() => onStudyChange({ ...study, constraints: [], loads: [] })} className="text-rose-400 underline hover:text-rose-300">
              Clear
            </button>
          )}
        </div>
      </section>

      <section className="space-y-2 border-t border-slate-800 pt-2.5">
        <div className="font-semibold text-slate-200">3. Mesh &amp; Solve</div>
        <div className="grid grid-cols-2 gap-1.5">
          <select value={study.meshSettings.preset} onChange={(e) => onStudyChange({ ...study, meshSettings: { ...study.meshSettings, preset: e.target.value as FeaMeshPreset } })} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100">
            <option value="draft">Draft Mesh</option>
            <option value="standard">Standard Mesh</option>
            <option value="fine">Fine Mesh</option>
          </select>
          <select value={study.meshSettings.elementOrder} onChange={(e) => onStudyChange({ ...study, meshSettings: { ...study.meshSettings, elementOrder: Number(e.target.value) === 2 ? 2 : 1 } })} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100">
            <option value={1}>Tet4 (Fast)</option>
            <option value={2}>Tet10 (Accurate)</option>
          </select>
        </div>

        <div className="flex gap-1.5">
          <button type="button" disabled={running || !primaryNodeId} onClick={() => void handleRun()} className="flex-1 rounded bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500 disabled:opacity-40">
            {running ? "Solving..." : "Mesh & Solve"}
          </button>
          {running && (
            <button type="button" onClick={() => actions.cancelActiveJob()} className="rounded bg-rose-600 px-2.5 py-1.5 font-medium text-white hover:bg-rose-500">
              Cancel
            </button>
          )}
        </div>

        {progress && (
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded bg-slate-800">
              <div className="h-full bg-sky-500 transition-all" style={{ width: `${Math.min(100, Math.max(0, progress.progress))}%` }} />
            </div>
            <div className="truncate font-mono text-[10px] text-slate-400">{progress.stage}: {progress.detail ?? `${progress.progress}%`}</div>
          </div>
        )}
        {errorText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[11px] text-rose-200">{errorText}</div>}
        {activeResult && activeResult.warnings.length > 0 && (
          <div className="space-y-1">
            {activeResult.warnings.map((w, idx) => (
              <div key={`${w.code}_${idx}`} className="rounded border border-amber-800/70 bg-amber-950/50 p-2 text-[11px] text-amber-200">
                <span className="font-mono font-semibold">{w.code}: </span>{w.message}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-1.5 border-t border-slate-800 pt-2.5">
        <div className="font-semibold text-slate-200">4. Engineering Exports</div>
        <div className="grid grid-cols-3 gap-1.5">
          <button type="button" disabled={!primaryNodeId} onClick={() => primaryNodeId && void actions.exportStep(doc, primaryNodeId)} className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40">.STEP</button>
          <button type="button" disabled={!activeMesh} onClick={() => activeMesh && void actions.exportCalculixInp(doc, study, activeMesh)} className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40">.INP</button>
          <button type="button" disabled={!activeMesh} onClick={() => activeMesh && void actions.exportParaViewVtu(activeMesh, activeResult ?? undefined)} className="rounded bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40">.VTU</button>
        </div>
      </section>
    </div>
  );
}
