import type { FeaResultPayload } from "@g3d/core-contracts";
import type { FeaAnimationMode, FeaScalarFieldKind } from "@g3d/viewport-gpu";

export interface FeaDisplayControls {
  field: FeaScalarFieldKind;
  deformScale: number;
  isoBands: number;
  showYieldExceedance: boolean;
  showMeshWireframe: boolean;
  showHotspots: boolean;
}

export interface FeaLegendHudProps {
  result: FeaResultPayload | null;
  controls: FeaDisplayControls;
  animationMode: FeaAnimationMode;
  onChange: (next: FeaDisplayControls) => void;
  onChangeAnimation: (mode: FeaAnimationMode) => void;
}

function formatFieldValue(field: FeaScalarFieldKind, val: number): string {
  if (field === "von_mises" || field === "tresca" || field === "shell_membrane_vm" || field === "shell_bending_vm" || field === "max_principal" || field === "stress_error") {
    return `${(val / 1e6).toFixed(2)} MPa`;
  }
  if (field === "displacement") return `${(val * 1000).toFixed(3)} mm`;
  if (field === "safety_factor") return `${val.toFixed(2)}×`;
  return val.toFixed(3);
}

export function FeaLegendHud({
  result, controls, animationMode, onChange, onChangeAnimation,
}: FeaLegendHudProps) {
  if (!result) return null;

  const isInverted = controls.field === "safety_factor" || controls.field === "element_quality";
  const isMeshPreview = controls.field === "element_quality" && result.solveTimeMs === 0;
  const minVal = controls.field === "safety_factor" ? result.minSafetyFactor : 0;
  const maxVal =
    controls.field === "von_mises" ? result.maxVonMisesPa
    : controls.field === "displacement" ? result.maxDisplacementM
    : controls.field === "max_principal" ? (result.maxPrincipalPa ?? result.maxVonMisesPa)
    : controls.field === "shell_membrane_vm" ? result.nodalShellMembraneVmPaF32?.reduce((a,b)=>Math.max(a,b),0)??0
    : controls.field === "shell_bending_vm" ? result.nodalShellBendingVmPaF32?.reduce((a,b)=>Math.max(a,b),0)??0
    : controls.field === "tresca" ? result.nodalTrescaPaF32?.reduce((a,b)=>Math.max(a,b),0)??0
    : controls.field === "stress_error" ? (result.equilibriumAudit?.maxStressDiscontinuityPa ?? 0)
    : controls.field === "safety_factor" ? Math.min(10, Math.max(result.minSafetyFactor * 2, 4))
    : 1;

  const gradient = isInverted
    ? "linear-gradient(to top, #7a0403, #f05b12, #a2fc3c, #28bbec, #30123b)"
    : "linear-gradient(to top, #30123b, #28bbec, #a2fc3c, #f05b12, #7a0403)";

  return (
    <aside className="absolute right-3 top-3 z-20 flex w-64 flex-col gap-2.5 rounded-lg border border-slate-700/80 bg-slate-950/92 p-3 text-xs text-slate-200 shadow-xl backdrop-blur">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-white">{isMeshPreview ? "Mesh Quality Preview" : "Post-Processing"}</span>
        <span className="font-mono text-[10px] text-slate-400">
          {isMeshPreview ? `min J=${result.minSafetyFactor.toFixed(3)}` : `${result.solverUsed} · ${result.solveTimeMs} ms`}
        </span>
      </div>

      <select
        value={controls.field}
        onChange={(e) => onChange({ ...controls, field: e.target.value as FeaScalarFieldKind })}
        className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
      >
        <option value="von_mises">Von Mises Stress (MPa)</option>
        <option value="max_principal" disabled={!result.nodalPrincipalsPaF32}>Max Principal σ1 (MPa)</option>
        <option value="tresca" disabled={!result.nodalTrescaPaF32}>Tresca Stress (MPa)</option><option value="shell_membrane_vm" disabled={!result.nodalShellMembraneVmPaF32}>Shell membrane VM (MPa)</option><option value="shell_bending_vm" disabled={!result.nodalShellBendingVmPaF32}>Shell bending VM (MPa)</option>
        <option value="displacement">Total Displacement (mm)</option>
        <option value="safety_factor">Safety Factor (Yield)</option>
        <option value="stress_error" disabled={!result.nodalStressErrorPaF32}>Stress Discontinuity Error (MPa)</option>
        <option value="element_quality">Element Quality (Jacobian)</option>
      </select>

      <div className="flex items-stretch gap-2.5 py-1">
        <div className="h-28 w-4 shrink-0 rounded-sm ring-1 ring-slate-700" style={{ background: gradient }} />
        <div className="flex flex-1 flex-col justify-between font-mono text-[11px]">
          <span className="text-rose-300">Max: {formatFieldValue(controls.field, maxVal)}</span>
          <span className="text-slate-400">Mid: {formatFieldValue(controls.field, (minVal + maxVal) * 0.5)}</span>
          <span className="text-sky-300">Min: {formatFieldValue(controls.field, minVal)}</span>
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <div className="flex justify-between font-mono text-[11px] text-slate-300">
          <span>Deform Scale</span>
          <span>{controls.deformScale.toFixed(0)}×</span>
        </div>
        <input
          type="range" min={0} max={200} step={1} value={controls.deformScale}
          onChange={(e) => onChange({ ...controls, deformScale: Number(e.target.value) })}
          className="accent-sky-500"
        />
      </label>

      {/* Animation Playback Bar */}
      <div className="flex items-center gap-1 font-mono text-[10px]">
        <button
          type="button"
          onClick={() => onChangeAnimation(animationMode === "static_ramp" ? "off" : "static_ramp")}
          className={`flex-1 rounded px-2 py-1 ${animationMode === "static_ramp" ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
        >
          {animationMode === "static_ramp" ? "Pause Ramp" : "Play Ramp"}
        </button>
        <button
          type="button"
          onClick={() => onChangeAnimation(animationMode === "modal_harmonic" ? "off" : "modal_harmonic")}
          className={`flex-1 rounded px-2 py-1 ${animationMode === "modal_harmonic" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
        >
          {animationMode === "modal_harmonic" ? "Pause Sine" : "Harmonic"}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        <label className="flex items-center gap-1.5 text-slate-300">
          <input type="checkbox" checked={controls.isoBands > 0} onChange={(e) => onChange({ ...controls, isoBands: e.target.checked ? 10 : 0 })} />
          Iso-bands
        </label>
        <label className="flex items-center gap-1.5 text-slate-300">
          <input type="checkbox" checked={controls.showYieldExceedance} onChange={(e) => onChange({ ...controls, showYieldExceedance: e.target.checked })} />
          Yield Flag
        </label>
        <label className="flex items-center gap-1.5 text-slate-300">
          <input type="checkbox" checked={controls.showMeshWireframe} onChange={(e) => onChange({ ...controls, showMeshWireframe: e.target.checked })} />
          Wireframe
        </label>
        <label className="flex items-center gap-1.5 text-slate-300">
          <input type="checkbox" checked={controls.showHotspots} onChange={(e) => onChange({ ...controls, showHotspots: e.target.checked })} />
          Min/Max
        </label>
      </div>

      <div className="border-t border-slate-800 pt-2 font-mono text-[10px] text-slate-400">
        <div>DOFs: {result.dofCount.toLocaleString()}</div>
        <div>Reactions (N): [{result.reactionForceN.map((v) => v.toFixed(1)).join(", ")}]</div>
        {result.equilibriumAudit && (
          <div>Eq Err: F={(result.equilibriumAudit.forceBalanceRelError * 100).toExponential(1)}%</div>
        )}
      </div>
    </aside>
  );
}
