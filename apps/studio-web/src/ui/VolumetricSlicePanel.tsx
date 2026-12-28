import type { DisplayUnit, Vec3, VolumeMeshPayload, VolumetricSlicePayload } from "@g3d/core-contracts";
import { useMemo } from "react";
import { computeMeshBounds } from "./studioHelpers";
import { formatLength } from "./units";

export interface SlicePlaneState {
  enabled: boolean;
  axis: "x" | "y" | "z";
  flipped: boolean;
  fraction: number; // 0..1 across mesh bounds along chosen axis
}

export interface VolumetricSlicePanelProps {
  mesh: VolumeMeshPayload | null;
  displayUnit: DisplayUnit;
  state: SlicePlaneState;
  activeSlice: VolumetricSlicePayload | null;
  busy: boolean;
  onChange: (next: SlicePlaneState) => void;
}

export function resolveSlicePlaneEquation(
  mesh: VolumeMeshPayload,
  state: SlicePlaneState
): { normal: Vec3; offset: number } {
  const { min, max } = computeMeshBounds(mesh);
  const axisIdx = state.axis === "x" ? 0 : state.axis === "y" ? 1 : 2;
  const posAlong = min[axisIdx] + state.fraction * Math.max(1e-6, max[axisIdx] - min[axisIdx]);
  const sign = state.flipped ? -1 : 1;
  const normal: Vec3 = [
    axisIdx === 0 ? sign : 0,
    axisIdx === 1 ? sign : 0,
    axisIdx === 2 ? sign : 0,
  ];
  return { normal, offset: sign * posAlong };
}

export function VolumetricSlicePanel({
  mesh, displayUnit, state, activeSlice, busy, onChange,
}: VolumetricSlicePanelProps) {
  const bounds = useMemo(() => (mesh ? computeMeshBounds(mesh) : null), [mesh]);

  if (!mesh || !bounds) {
    return (
      <div className="p-2 font-mono text-[11px] text-slate-500">
        Run a simulation first to slice the 3D tetrahedral volume.
      </div>
    );
  }

  const axisIdx = state.axis === "x" ? 0 : state.axis === "y" ? 1 : 2;
  const coordM = bounds.min[axisIdx] + state.fraction * (bounds.max[axisIdx] - bounds.min[axisIdx]);

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 font-semibold text-slate-200">
          <input
            type="checkbox"
            checked={state.enabled}
            onChange={(e) => onChange({ ...state, enabled: e.target.checked })}
          />
          Solid Volumetric Slice
        </label>
        {busy && <span className="font-mono text-[10px] text-sky-400">Slicing...</span>}
      </div>

      <div className="flex items-center gap-1">
        {(["x", "y", "z"] as const).map((ax) => (
          <button
            key={ax}
            type="button"
            onClick={() => onChange({ ...state, axis: ax })}
            className={`flex-1 rounded py-1 font-mono text-[11px] uppercase ${
              state.axis === ax ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            {ax}-Plane
          </button>
        ))}
        <button
          type="button"
          onClick={() => onChange({ ...state, flipped: !state.flipped })}
          className={`rounded px-2 py-1 font-mono text-[11px] ${
            state.flipped ? "bg-amber-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
          }`}
          title="Flip kept solid half-space"
        >
          Flip
        </button>
      </div>

      <label className="flex flex-col gap-1">
        <div className="flex justify-between font-mono text-[11px] text-slate-300">
          <span>Position ({state.axis.toUpperCase()})</span>
          <span>{formatLength(coordM, displayUnit, 2)}</span>
        </div>
        <input
          type="range"
          min={0.02}
          max={0.98}
          step={0.01}
          disabled={!state.enabled}
          value={state.fraction}
          onChange={(e) => onChange({ ...state, fraction: Number(e.target.value) })}
          className="accent-sky-500 disabled:opacity-40"
        />
      </label>

      {state.enabled && activeSlice && (
        <div className="space-y-0.5 rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px] text-slate-300">
          <div>Cut Area: {(activeSlice.cutAreaM2 * 1e4).toFixed(3)} cm² ({activeSlice.triangleCount} tris)</div>
          <div>Interior Min: {(activeSlice.minScalar / 1e6).toFixed(2)} MPa</div>
          <div>Interior Max: {(activeSlice.maxScalar / 1e6).toFixed(2)} MPa</div>
        </div>
      )}
    </div>
  );
}
