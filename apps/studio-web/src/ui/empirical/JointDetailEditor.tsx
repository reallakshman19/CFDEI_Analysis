import { useCallback, useEffect, useRef, useState } from "react";
import type { EmpiricalFieldMap, EmpiricalFieldProvenance, EmpiricalWorkspaceTabId } from "@g3d/core-contracts";
import {
  PARAM_BOUNDS,
  type DimClickTarget,
  type Pt2D,
  SvgClickDim,
  SvgDimPopover,
  clientToSvgPt,
  formatDimValue,
  snapBoundValue,
  svgPtToClientOffset,
} from "./parametric2dCore";

export interface JointDetailEditorProps {
  method: Exclude<EmpiricalWorkspaceTabId, "benchmarks">;
  inputs: EmpiricalFieldMap;
  provenance: Record<string, EmpiricalFieldProvenance>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBeginGesture: (snapshot: EmpiricalFieldMap) => void;
  onDragChange: (patch: EmpiricalFieldMap) => void;
  onCommitGesture: (snapshotBefore: EmpiricalFieldMap, next: EmpiricalFieldMap) => void;
  onCommitField: (key: string, value: number | string | boolean) => void;
}

type HandleId = "bend_r" | "bend_angle" | "wall_t" | "scf_handle";
const VB_W = 760;
const VB_H = 440;

export function JointDetailEditor({
  method, inputs, canUndo, canRedo, onUndo, onRedo, onBeginGesture, onDragChange, onCommitGesture, onCommitField,
}: JointDetailEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ handle: HandleId; snapshotBefore: EmpiricalFieldMap; pxPerM: number } | null>(null);
  const [activeHandle, setActiveHandle] = useState<HandleId>(method === "bs7608_fatigue" ? "wall_t" : "bend_r");
  const [snapGrid, setSnapGrid] = useState(true);
  const [dimTarget, setDimTarget] = useState<DimClickTarget | null>(null);

  const isFatigue = method === "bs7608_fatigue";
  const odMm = Math.max(25, Number(inputs.od_mm ?? 273.05));
  const wallMm = Math.max(1.5, Number(inputs.wall_mm ?? (isFatigue ? 12 : 9.27)));
  const bendRm = Math.max(0.08, Number(inputs.bend_radius_m ?? 0.381));
  const bendDeg = Math.max(15, Math.min(180, Number(inputs.bend_angle_deg ?? 90)));
  const bendPlane = String(inputs.bend_plane ?? "XZ");
  const scf = Math.max(1.0, Number(inputs.scf ?? 1.4));
  const stressAmp = Math.max(1, Number(inputs.stress_amp_mpa ?? 28));
  const weldClass = String(inputs.weld_class ?? "F2");
  const weldToe = String(inputs.weld_toe ?? "TOP");

  const pxPerM = dragRef.current?.pxPerM??Math.min(260, 150 / Math.max(0.25, bendRm));
  const cx = 240, cy = 305;
  const radPx = bendRm * pxPerM;
  const halfPipePx = Math.max(14, Math.min(48, (odMm / 1000) * pxPerM * 0.48));
  const wallPx = Math.max(3, Math.min(halfPipePx * 0.42, (wallMm / 1000) * pxPerM));
  const radRad = (bendDeg * Math.PI) / 180;
  const arcEndX = cx + radPx * Math.sin(radRad);
  const arcEndY = cy - radPx * Math.cos(radRad);
  const tangentInX = cx - 105;
  const tangentInY = cy - radPx;
  const arcStartX = cx;
  const arcStartY = cy - radPx;

  const openDimEditor = (key: string, label: string, unit: string, pt: Pt2D) => {
    const svg = svgRef.current;
    if (!svg) return;
    const bound = PARAM_BOUNDS[key] ?? { min: 0.1, max: 100000, step: 0.1, unit, label };
    const off = svgPtToClientOffset(svg, pt, 0, 0, VB_W, VB_H);
    setDimTarget({ key, label, value: Number(inputs[key] ?? bound.min), unit, bound, clientLeftPx: off.x, clientTopPx: off.y });
  };

  const startDrag = (handle: HandleId, e: React.PointerEvent<SVGGElement>) => {
    e.stopPropagation();
    setActiveHandle(handle);
    setDimTarget(null);
    svgRef.current?.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    onBeginGesture({ ...inputs });
    dragRef.current = { handle, snapshotBefore: { ...inputs }, pxPerM };
  };

  const moveDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    const svg = svgRef.current;
    if (!d || !svg) return;
    const pt = clientToSvgPt(svg, e.clientX, e.clientY, 0, 0, VB_W, VB_H);
    const fine = e.shiftKey || !snapGrid;
    if (d.handle === "bend_r") {
      onDragChange({ bend_radius_m: snapBoundValue((cy - pt.y) / d.pxPerM, PARAM_BOUNDS.bend_radius_m, fine) });
    } else if (d.handle === "bend_angle") {
      const ang = (Math.atan2(pt.x - cx, cy - pt.y) * 180) / Math.PI;
      onDragChange({ bend_angle_deg: snapBoundValue(ang, PARAM_BOUNDS.bend_angle_deg, fine) });
    } else if (d.handle === "wall_t") {
      const tMm = isFatigue ? Math.max(2, (310 - pt.y) * 0.25) : Math.max(2, (pt.y - (arcStartY - halfPipePx)) * 1.1);
      onDragChange({ wall_mm: snapBoundValue(tMm, PARAM_BOUNDS.wall_mm, fine) });
    } else if (d.handle === "scf_handle") {
      const nextScf = 1.0 + Math.max(0, (pt.x - 360) / 38);
      onDragChange({ scf: snapBoundValue(nextScf, PARAM_BOUNDS.scf, fine) });
    }
  };

  const endDrag = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    onCommitGesture(d.snapshotBefore, inputs);
  };

  const handleKeyDown = useCallback((e: React.KeyboardEvent<SVGSVGElement>) => {
    if (dimTarget || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const fine = e.shiftKey;
    const mult = fine ? 0.1 : 1;
    const dir = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : -1;
    if (isFatigue) {
      if (activeHandle === "scf_handle") onCommitField("scf", snapBoundValue(scf + dir * 0.05 * mult, PARAM_BOUNDS.scf, fine));
      else onCommitField("wall_mm", snapBoundValue(wallMm + dir * 0.5 * mult, PARAM_BOUNDS.wall_mm, fine));
    } else if (activeHandle === "bend_angle") {
      onCommitField("bend_angle_deg", snapBoundValue(bendDeg + dir * 5 * mult, PARAM_BOUNDS.bend_angle_deg, fine));
    } else if (activeHandle === "wall_t") {
      onCommitField("wall_mm", snapBoundValue(wallMm + dir * 0.5 * mult, PARAM_BOUNDS.wall_mm, fine));
    } else {
      onCommitField("bend_radius_m", snapBoundValue(bendRm + dir * 0.02 * mult, PARAM_BOUNDS.bend_radius_m, fine));
    }
  }, [dimTarget, isFatigue, activeHandle, scf, wallMm, bendDeg, bendRm, onCommitField]);

  useEffect(() => { setDimTarget(null); }, [method]);

  const plateThickPx = Math.max(18, Math.min(82, wallMm * 3.2));
  const scfToeX = 360 + Math.min(95, (scf - 1) * 38);

  return (
    <div className="flex h-full flex-col bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-1.5 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-sky-300">
            {isFatigue ? "BS 7608:2014 Weld Joint & Hot-Spot Editor" : "ASME B31.3 Elbow Geometry & Moment Editor"}
          </span>
          {!isFatigue ? (
            <select aria-label="Bend Local Plane" value={bendPlane} onChange={(e) => onCommitField("bend_plane", e.target.value)}
              className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-200">
              <option value="XZ">Plan XZ</option>
              <option value="XY">Elevation XY</option>
              <option value="YZ">Cross YZ</option>
            </select>
          ) : (
            <>
              <select aria-label="Weld Class" value={weldClass} onChange={(e) => onCommitField("weld_class", e.target.value)}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-200">
                {["B", "C", "D", "E", "F", "F2", "G", "W"].map((c) => <option key={c} value={c}>Class {c}</option>)}
              </select>
              <button type="button" onClick={() => onCommitField("weld_toe", weldToe === "TOP" ? "BOTTOM" : "TOP")}
                className="rounded border border-amber-700 bg-amber-950/60 px-1.5 py-0.5 text-[10px] text-amber-200">
                Toe Face: {weldToe}
              </button>
            </>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setSnapGrid((v) => !v)} className={`rounded border px-2 py-0.5 text-[10px] ${snapGrid ? "border-sky-600 bg-sky-950/60 text-sky-200" : "border-slate-700 text-slate-400"}`}>
            Snap: {snapGrid ? "ON" : "OFF"}
          </button>
          <button type="button" data-testid="emp-2d-undo" onClick={onUndo} disabled={!canUndo} className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] disabled:opacity-40">Undo</button>
          <button type="button" data-testid="emp-2d-redo" onClick={onRedo} disabled={!canRedo} className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] disabled:opacity-40">Redo</button>
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <svg
          ref={svgRef}
          tabIndex={0}
          data-testid="joint-detail-svg"
          aria-label="Elbow or Weld Joint Parametric 2D Drawing"
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={handleKeyDown}
          onClick={() => setDimTarget(null)}
          className="h-full w-full touch-none select-none outline-none focus:ring-1 focus:ring-sky-500"
        >
          <defs>
            <marker id="emp-arrow-s" viewBox="0 0 8 8" refX="1" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M8,1 L1,4 L8,7 Z" fill="#7dd3fc" /></marker>
            <marker id="emp-arrow-e" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,1 L7,4 L0,7 Z" fill="#7dd3fc" /></marker>
            <pattern id="emp-hatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="#38bdf8" strokeWidth="1.2" strokeOpacity="0.45" />
            </pattern>
          </defs>
          <rect x={0} y={0} width={VB_W} height={VB_H} fill="#020617" pointerEvents="none" />

          {!isFatigue ? (
            <g>
              <circle cx={cx} cy={cy} r={3} fill="#64748b" />
              <line x1={cx} y1={cy} x2={arcStartX} y2={arcStartY} stroke="#475569" strokeDasharray="4 4" />
              <line x1={cx} y1={cy} x2={arcEndX} y2={arcEndY} stroke="#475569" strokeDasharray="4 4" />
              <path d={`M ${tangentInX} ${tangentInY} L ${arcStartX} ${arcStartY} A ${radPx} ${radPx} 0 ${bendDeg > 180 ? 1 : 0} 1 ${arcEndX} ${arcEndY}`} fill="none" stroke="#38bdf8" strokeOpacity={0.28} strokeWidth={halfPipePx * 2} />
              <path d={`M ${tangentInX} ${tangentInY} L ${arcStartX} ${arcStartY} A ${radPx} ${radPx} 0 ${bendDeg > 180 ? 1 : 0} 1 ${arcEndX} ${arcEndY}`} fill="none" stroke="#e0f2fe" strokeWidth={1.2} strokeDasharray="6 4" />
              <line x1={tangentInX} y1={tangentInY - halfPipePx} x2={arcStartX} y2={arcStartY - halfPipePx} stroke="#0284c7" strokeWidth={wallPx} />
              <line x1={tangentInX} y1={tangentInY + halfPipePx} x2={arcStartX} y2={arcStartY + halfPipePx} stroke="#0284c7" strokeWidth={wallPx} />
              <g data-testid="handle-bend_r" className="cursor-ns-resize" onPointerDown={(e) => startDrag("bend_r", e)}><circle cx={arcStartX} cy={arcStartY} r={10} fill="transparent" /><circle cx={arcStartX} cy={arcStartY} r={6} fill={activeHandle === "bend_r" ? "#38bdf8" : "#0284c7"} stroke="#f8fafc" strokeWidth={1.8} /></g>
              <g data-testid="handle-bend_angle" className="cursor-grab active:cursor-grabbing" onPointerDown={(e) => startDrag("bend_angle", e)}><circle cx={arcEndX} cy={arcEndY} r={10} fill="transparent" /><circle cx={arcEndX} cy={arcEndY} r={6} fill={activeHandle === "bend_angle" ? "#2dd4bf" : "#0d9488"} stroke="#f8fafc" strokeWidth={1.8} /></g>
              <g data-testid="handle-wall_t" className="cursor-ns-resize" onPointerDown={(e) => startDrag("wall_t", e)}><circle cx={tangentInX + 36} cy={arcStartY - halfPipePx + wallPx} r={5} fill="#f59e0b" stroke="#f8fafc" strokeWidth={1.5} /></g>
              <SvgClickDim testId="dim-bend_radius" x1={cx} y1={cy} x2={arcStartX} y2={arcStartY} offsetPx={-46} vertical label={`R ${formatDimValue(bendRm, "m")}`} active={dimTarget?.key === "bend_radius_m"} onClick={(pt) => openDimEditor("bend_radius_m", "Bend Radius R", "m", pt)} />
              <SvgClickDim testId="dim-od_mm" x1={tangentInX + 12} y1={tangentInY - halfPipePx} x2={tangentInX + 12} y2={tangentInY + halfPipePx} offsetPx={-34} vertical label={`OD ${formatDimValue(odMm, "mm")}`} active={dimTarget?.key === "od_mm"} onClick={(pt) => openDimEditor("od_mm", "Pipe OD", "mm", pt)} />
              <SvgClickDim testId="dim-moment" x1={arcEndX + 20} y1={arcEndY - 35} x2={arcEndX + 85} y2={arcEndY - 35} offsetPx={0} label={`M ${formatDimValue(Number(inputs.moment_nm ?? 8500), "N·m")}`} active={dimTarget?.key === "moment_nm"} onClick={(pt) => openDimEditor("moment_nm", "Moment", "N·m", pt)} />
            </g>
          ) : (
            <g>
              <rect x={140} y={310 - plateThickPx} width={480} height={plateThickPx} fill="url(#emp-hatch)" stroke="#38bdf8" strokeWidth={1.8} />
              <rect x={320} y={95} width={42} height={215 - plateThickPx} fill="url(#emp-hatch)" stroke="#38bdf8" strokeWidth={1.8} />
              <polygon points={`362,${310 - plateThickPx} ${scfToeX},${310 - plateThickPx} 362,${275 - plateThickPx}`} fill="#f59e0b" fillOpacity={0.55} stroke="#fbbf24" strokeWidth={1.6} />
              <polygon points={`320,${310 - plateThickPx} 285,${310 - plateThickPx} 320,${275 - plateThickPx}`} fill="#f59e0b" fillOpacity={0.55} stroke="#fbbf24" strokeWidth={1.6} />
              <circle cx={scfToeX} cy={weldToe === "TOP" ? 310 - plateThickPx : 310} r={8} fill="#f43f5e" fillOpacity={0.35} stroke="#fb7185" strokeWidth={2} />
              <text x={scfToeX + 14} y={weldToe === "TOP" ? 298 - plateThickPx : 326} fill="#fda4af" fontSize={10} fontFamily="ui-monospace,monospace">
                Hot-Spot SCF {scf.toFixed(2)} ({weldToe}) · σₐ {stressAmp.toFixed(1)} MPa
              </text>
              <g data-testid="handle-wall_t" className="cursor-ns-resize" onPointerDown={(e) => startDrag("wall_t", e)}><circle cx={210} cy={310 - plateThickPx} r={6} fill="#f59e0b" stroke="#f8fafc" strokeWidth={1.6} /></g>
              <g data-testid="handle-scf" className="cursor-ew-resize" onPointerDown={(e) => startDrag("scf_handle", e)}><circle cx={scfToeX} cy={310 - plateThickPx} r={6} fill="#fb7185" stroke="#f8fafc" strokeWidth={1.6} /></g>
              <SvgClickDim testId="dim-wall_mm" x1={580} y1={310 - plateThickPx} x2={580} y2={310} offsetPx={34} vertical label={`t = ${formatDimValue(wallMm, "mm")}`} active={dimTarget?.key === "wall_mm"} onClick={(pt) => openDimEditor("wall_mm", "Wall t", "mm", pt)} />
              <SvgClickDim testId="dim-stress" x1={380} y1={140} x2={500} y2={140} offsetPx={0} label={`σₐ ${formatDimValue(stressAmp, "MPa")}`} active={dimTarget?.key === "stress_amp_mpa"} onClick={(pt) => openDimEditor("stress_amp_mpa", "Stress Amp", "MPa", pt)} />
            </g>
          )}
        </svg>

        <SvgDimPopover target={dimTarget} onCommit={(key, val) => onCommitField(key, val)} onClose={() => setDimTarget(null)} />
      </div>
    </div>
  );
}
