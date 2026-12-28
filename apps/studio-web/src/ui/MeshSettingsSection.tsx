import type {
  DisplayUnit,
  FeaMeshFormulation,
  FeaMeshPreset,
  FeaMeshSettings,
  FeaStudySpec,
} from "@g3d/core-contracts";
import type { ViewportPickHit } from "@g3d/viewport-gpu";
import { useState } from "react";
import { analysisFaceRef } from "./analysisFaceRef";
import { displayToMeters, formatLength, metersToDisplay } from "./units";

export interface MeshSettingsSectionProps {
  selectedHit: ViewportPickHit | null;
  displayUnit: DisplayUnit;
  study: FeaStudySpec;
  simRunning: boolean;
  meshCached: boolean;
  hasMesh: boolean;
  onStudyChange: (next: FeaStudySpec) => void;
  onPreviewMesh?: () => void;
}

export function MeshSettingsSection({
  selectedHit,
  displayUnit,
  study,
  simRunning,
  meshCached,
  hasMesh,
  onStudyChange,
  onPreviewMesh,
}: MeshSettingsSectionProps) {
  const [localSizeDisp, setLocalSizeDisp] = useState(12);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const ms = study.meshSettings;
  const formulation: FeaMeshFormulation = ms.formulation ?? "solid_tet";
  const isShell = formulation === "shell_quad";
  const isCustom = ms.preset === "custom";
  const shellThickDisp = ms.shellThicknessM ? Number(metersToDisplay(ms.shellThicknessM, displayUnit).toPrecision(4)) : 0;
  const canBindFace = Boolean(selectedHit && selectedHit.faceId > 0 && selectedHit.worldPoint && selectedHit.worldNormal);
  const zones = ms.localRefinements ?? [];
  const updateMesh = (patch: Partial<FeaMeshSettings>) =>
    onStudyChange({ ...study, meshSettings: { ...ms, ...patch } });

  const addLocalZone = () => {
    if (!selectedHit || !canBindFace || localSizeDisp <= 0) return;
    const sizeM = displayToMeters(localSizeDisp, displayUnit);
    const faceKey = `${selectedHit.nodeId}:f${selectedHit.faceId}`;
    const existing = zones.filter((z) => z.target.entityId !== selectedHit.faceId || z.target.nodeId !== selectedHit.nodeId);
    updateMesh({
      localRefinements: [
        ...existing,
        {
          id: `loc_${faceKey}`,
          target: analysisFaceRef(selectedHit),
          label: `Face #${selectedHit.faceId}`,
          sizeM,
          transitionDistM: sizeM * 8,
        },
      ],
    });
  };

  const maxDisp = ms.maxElementSizeM ? Number(metersToDisplay(ms.maxElementSizeM, displayUnit).toPrecision(4)) : 60;
  const minDisp = ms.minElementSizeM ? Number(metersToDisplay(ms.minElementSizeM, displayUnit).toPrecision(4)) : 8;
  const defeatDisp = ms.defeatureBelowM ? Number(metersToDisplay(ms.defeatureBelowM, displayUnit).toPrecision(4)) : 0;

  return (
    <section className="space-y-2 border-t border-slate-800 pt-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Mesh &amp; Solver</span>
        <button
          type="button"
          onClick={() => setShowAdvanced((s) => !s)}
          className="text-[10px] text-sky-400 hover:underline"
        >
          {showAdvanced || isCustom ? "Hide Adv" : "Advanced"}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <select
          aria-label="Mesh formulation"
          value={formulation}
          onChange={(e) => updateMesh({ formulation: e.target.value as FeaMeshFormulation })}
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-emerald-300"
        >
          <option value="solid_tet">Solid Tet</option>
          <option value="shell_quad">Quad4 Shell (MITC4)</option>
        </select>
        {isShell ? (
          <label className="flex items-center justify-between gap-1 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300">
            <span>t ({displayUnit})</span>
            <input
              type="number"
              min={0}
              step="any"
              placeholder="Auto"
              value={shellThickDisp || ""}
              onChange={(e) => {
                const v = Number(e.target.value);
                updateMesh({ shellThicknessM: v > 0 ? displayToMeters(v, displayUnit) : undefined });
              }}
              className="w-14 bg-transparent text-right font-mono text-[11px] text-white outline-none"
            />
          </label>
        ) : (
          <select
            aria-label="Element order"
            value={ms.elementOrder}
            onChange={(e) => updateMesh({ elementOrder: Number(e.target.value) === 2 ? 2 : 1 })}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]"
          >
            <option value={1}>Tet4 (Linear)</option>
            <option value={2}>Tet10 (Quadratic)</option>
          </select>
        )}
      </div>

      {isShell && <div className="text-[10px] text-amber-300">MITC4 6-DOF shell meshes the selected CAD skin; no automatic midsurface extraction. Confirm geometry, normals and thickness.</div>}
      <select
        aria-label="Mesh density preset"
        value={ms.preset}
        onChange={(e) => {
          const preset = e.target.value as FeaMeshPreset;
          updateMesh({ preset });
          if (preset === "custom") setShowAdvanced(true);
        }}
        className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]"
      >
        <option value="draft">Draft Mesh</option>
        <option value="standard">Standard Mesh</option>
        <option value="fine">Fine Mesh</option>
        <option value="custom">Custom Mesh Sizes...</option>
      </select>

      {(showAdvanced || isCustom) && (
        <div className="space-y-1.5 rounded border border-slate-800 bg-slate-950/60 p-2 text-[11px]">
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10px] text-slate-400">
              <span>Max Size ({displayUnit})</span>
              <input
                type="number"
                min={0.001}
                step="any"
                disabled={!isCustom}
                value={maxDisp}
                onChange={(e) => updateMesh({ maxElementSizeM: displayToMeters(Math.max(1e-4, Number(e.target.value)), displayUnit) })}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 disabled:opacity-45"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10px] text-slate-400">
              <span>Min Size ({displayUnit})</span>
              <input
                type="number"
                min={0.0001}
                step="any"
                disabled={!isCustom}
                value={minDisp}
                onChange={(e) => updateMesh({ minElementSizeM: displayToMeters(Math.max(1e-5, Number(e.target.value)), displayUnit) })}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 disabled:opacity-45"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10px] text-slate-400">
              <span>Defeature &lt; ({displayUnit})</span>
              <input
                type="number"
                min={0}
                step="any"
                value={defeatDisp}
                onChange={(e) => {
                  const v = Math.max(0, Number(e.target.value));
                  updateMesh({ defeatureBelowM: v > 0 ? displayToMeters(v, displayUnit) : undefined });
                }}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10px] text-slate-400">
              <span>Curvature Pts / 2π</span>
              <input
                type="number"
                min={6}
                max={48}
                step={2}
                disabled={!ms.curvatureRefinement}
                value={ms.curvaturePointsPer2Pi ?? 16}
                onChange={(e) => updateMesh({ curvaturePointsPer2Pi: Math.max(6, Math.min(48, Number(e.target.value))) })}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 disabled:opacity-45"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10px] text-slate-400">
              <span>Through-Wall Layers</span>
              <input
                type="number"
                min={1}
                max={6}
                step={1}
                value={ms.thinWallLayers ?? 2}
                onChange={(e) => updateMesh({ thinWallLayers: Math.max(1, Math.min(6, Number(e.target.value))) })}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100"
              />
            </label>
            <label className="flex items-center gap-1.5 pt-3 text-[10px] text-slate-300">
              <input
                type="checkbox"
                checked={ms.optimizeQuality !== false}
                onChange={(e) => updateMesh({ optimizeQuality: e.target.checked })}
              />
              Netgen + Curved Opt
            </label>
          </div>

          <label className="flex items-center gap-1.5 text-[10px] text-slate-300">
            <input
              type="checkbox"
              checked={ms.curvatureRefinement}
              onChange={(e) => updateMesh({ curvatureRefinement: e.target.checked })}
            />
            Adaptive curvature refinement
          </label>
        </div>
      )}

      {/* Local Per-Face Refinement */}
      <div className="space-y-1 rounded border border-slate-800 bg-slate-950/40 p-2">
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span>Local Face Refinement ({zones.length})</span>
          <span className="font-mono text-sky-300">{canBindFace ? `F#${selectedHit?.faceId}` : "Pick face"}</span>
        </div>
        <div className="flex gap-1">
          <input
            type="number"
            min={0.01}
            step="any"
            value={localSizeDisp}
            onChange={(e) => setLocalSizeDisp(Math.max(0.001, Number(e.target.value)))}
            aria-label="Local refinement size"
            className="w-20 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100"
          />
          <button
            type="button"
            disabled={!canBindFace}
            onClick={addLocalZone}
            className="flex-1 rounded bg-sky-700/80 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-sky-600 disabled:opacity-35"
          >
            + Refine Face ({displayUnit})
          </button>
        </div>
        {zones.map((z) => (
          <div key={z.id} className="flex items-center justify-between rounded bg-slate-900/90 px-2 py-0.5 font-mono text-[10px] text-sky-200">
            <span>{z.label ?? `F#${z.target.entityId}`} · {formatLength(z.sizeM, displayUnit, 2)}</span>
            <button
              type="button"
              onClick={() => updateMesh({ localRefinements: zones.filter((o) => o.id !== z.id) })}
              className="text-slate-500 hover:text-rose-400"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {onPreviewMesh && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={simRunning}
            onClick={onPreviewMesh}
            className="flex-1 rounded border border-sky-700/80 bg-sky-900/50 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-800/70 disabled:opacity-40"
          >
            {simRunning ? "Working..." : hasMesh && meshCached ? "Remesh Preview" : "Preview Mesh"}
          </button>
          <span className={`rounded px-1.5 py-1 font-mono text-[10px] ${
            meshCached ? "bg-emerald-950/70 text-emerald-300" : hasMesh ? "bg-amber-950/70 text-amber-300" : "bg-slate-900 text-slate-500"
          }`}>
            {meshCached ? "Cached" : hasMesh ? "Stale" : "No mesh"}
          </span>
        </div>
      )}
    </section>
  );
}
