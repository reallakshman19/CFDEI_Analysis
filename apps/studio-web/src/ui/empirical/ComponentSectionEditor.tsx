import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

export interface ComponentSectionEditorProps {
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

type HandleId = "tip_len" | "root_r" | "tip_r" | "bore_r" | "step_len";
const VB_W = 760;
const VB_H = 440;
const CL_Y = 225;
const ROOT_X = 185;

export function ComponentSectionEditor({
  method, inputs, canUndo, canRedo, onUndo, onRedo, onBeginGesture, onDragChange, onCommitGesture, onCommitField,
}: ComponentSectionEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    handle: HandleId;
    snapshotBefore: EmpiricalFieldMap;
    pxPerM: number;
    rScale: number;
    unitDiaScale: number;
  } | null>(null);
  const [activeHandle, setActiveHandle] = useState<HandleId>("tip_len");
  const [snapGrid, setSnapGrid] = useState(true);
  const [dimTarget, setDimTarget] = useState<DimClickTarget | null>(null);

  const isPtc = method === "thermowell_ptc193";
  const isSbc = method === "sbc";
  const lenKey = isPtc ? "insertion_m" : "length_m";
  const rootKey = isPtc ? "root_od_mm" : isSbc ? "od_m" : "root_od_m";
  const tipKey = isPtc ? "tip_od_mm" : isSbc ? "id_m" : "tip_od_m";
  const boreKey = isPtc ? "bore_id_mm" : "bore_m";
  const unitDiaScale = isPtc ? 1000 : 1;

  const lenM = Math.max(0.05, Number(inputs[lenKey] ?? (isSbc ? 0.35 : 0.225)));
  const rootOdM = Math.max(0.01, Number(inputs[rootKey] ?? (isSbc ? 0.0603 : 0.0265 * unitDiaScale)) / unitDiaScale);
  const tipOdM = Math.max(0.006, Number(inputs[tipKey] ?? (isSbc ? 0.0492 : 0.018 * unitDiaScale)) / unitDiaScale);
  const boreM = isSbc ? tipOdM : Math.max(0.002, Number(inputs[boreKey] ?? 0.008 * unitDiaScale) / unitDiaScale);
  const shape = isSbc ? "straight" : String(inputs.shape ?? "tapered");
  const stepLenM = Math.max(0.02, Math.min(lenM * 0.85, Number(inputs.reduced_length_m ?? lenM * 0.45)));
  const effTipOdM = shape === "straight" ? rootOdM : Math.min(rootOdM, tipOdM);

  const autoScale = useMemo(() => Math.min(390 / Math.max(0.15, lenM), 1600), [lenM]);
  const autoRadius = useMemo(() => Math.min(115 / Math.max(0.015, rootOdM * 0.5), 4200), [rootOdM]);

  const pxPerM=dragRef.current?.pxPerM??autoScale,rScale=dragRef.current?.rScale??autoRadius;
  const tipX = ROOT_X + lenM * pxPerM;
  const rRootPx = Math.max(14, rootOdM * 0.5 * rScale);
  const rTipPx = Math.max(8, effTipOdM * 0.5 * rScale);
  const rBorePx = isSbc ? Math.max(5, rRootPx - 10) : Math.max(3, Math.min(rTipPx - 4, boreM * 0.5 * rScale));
  const stepX = ROOT_X + (lenM - stepLenM) * pxPerM;

  const upperPoly =
    shape === "stepped"
      ? `${ROOT_X},${CL_Y - rRootPx} ${stepX},${CL_Y - rRootPx} ${stepX},${CL_Y - rTipPx} ${tipX},${CL_Y - rTipPx} ${tipX},${CL_Y - rBorePx} ${ROOT_X},${CL_Y - rBorePx}`
      : `${ROOT_X},${CL_Y - rRootPx} ${tipX},${CL_Y - rTipPx} ${tipX},${CL_Y - rBorePx} ${ROOT_X},${CL_Y - rBorePx}`;

  const lowerPoly =
    shape === "stepped"
      ? `${ROOT_X},${CL_Y + rBorePx} ${tipX},${CL_Y + rBorePx} ${tipX},${CL_Y + rTipPx} ${stepX},${CL_Y + rTipPx} ${stepX},${CL_Y + rRootPx} ${ROOT_X},${CL_Y + rRootPx}`
      : `${ROOT_X},${CL_Y + rBorePx} ${tipX},${CL_Y + rBorePx} ${tipX},${CL_Y + rTipPx} ${ROOT_X},${CL_Y + rRootPx}`;

  const openDimEditor = (key: string, label: string, unit: string, pt: Pt2D) => {
    const svg = svgRef.current;
    if (!svg) return;
    const bound = PARAM_BOUNDS[key] ?? { min: 0.001, max: 1000, step: 0.001, unit, label };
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
    dragRef.current = { handle, snapshotBefore: { ...inputs }, pxPerM, rScale, unitDiaScale };
  };

  const moveDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    const svg = svgRef.current;
    if (!d || !svg) return;
    const pt = clientToSvgPt(svg, e.clientX, e.clientY, 0, 0, VB_W, VB_H);
    const fine = e.shiftKey || !snapGrid;
    const patch: EmpiricalFieldMap = {};
    if (d.handle === "tip_len") {
      patch[lenKey] = snapBoundValue((pt.x - ROOT_X) / d.pxPerM, PARAM_BOUNDS[lenKey], fine);
    } else if (d.handle === "root_r") {
      const diaVal = (Math.abs(CL_Y - pt.y) * 2 / d.rScale) * d.unitDiaScale;
      patch[rootKey] = snapBoundValue(diaVal, PARAM_BOUNDS[rootKey], fine);
    } else if (d.handle === "tip_r") {
      const diaVal = (Math.abs(CL_Y - pt.y) * 2 / d.rScale) * d.unitDiaScale;
      patch[tipKey] = snapBoundValue(diaVal, PARAM_BOUNDS[tipKey], fine);
    } else if (d.handle === "bore_r" && !isSbc) {
      const diaVal = (Math.abs(CL_Y - pt.y) * 2 / d.rScale) * d.unitDiaScale;
      patch[boreKey] = snapBoundValue(diaVal, PARAM_BOUNDS[boreKey], fine);
    } else if (d.handle === "step_len") {
      const currL = Number(d.snapshotBefore[lenKey] ?? 0.225);
      const redL = currL - (pt.x - ROOT_X) / d.pxPerM;
      patch.reduced_length_m = snapBoundValue(redL, PARAM_BOUNDS.reduced_length_m, fine);
    }
    onDragChange(patch);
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
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const dir = e.key === "ArrowRight" ? 1 : -1;
      onCommitField(lenKey, snapBoundValue(lenM + dir * PARAM_BOUNDS[lenKey].step * mult, PARAM_BOUNDS[lenKey], fine));
    } else {
      const dir = e.key === "ArrowUp" ? 1 : -1;
      const key = activeHandle === "tip_r" ? tipKey : activeHandle === "bore_r" && !isSbc ? boreKey : rootKey;
      const curr = Number(inputs[key] ?? PARAM_BOUNDS[key].min);
      onCommitField(key, snapBoundValue(curr + dir * PARAM_BOUNDS[key].step * mult, PARAM_BOUNDS[key], fine));
    }
  }, [dimTarget, activeHandle, lenKey, lenM, tipKey, rootKey, boreKey, isSbc, inputs, onCommitField]);

  useEffect(() => { setDimTarget(null); }, [method]);

  return (
    <div className="flex h-full flex-col bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-1.5 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-sky-300">2D Appendage Half-Section &amp; Station Editor</span>
          {!isSbc && !isPtc && (
            <select aria-label="Thermowell Profile" value={shape} onChange={(e) => onCommitField("shape", e.target.value)}
              className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-200">
              <option value="tapered">Tapered</option>
              <option value="straight">Straight</option>
              <option value="stepped">Stepped</option>
            </select>
          )}
          {!isSbc && !isPtc && (
            <button type="button" onClick={() => onCommitField("gussets", inputs.gussets === "yes" ? "no" : "yes")}
              className={`rounded border px-1.5 py-0.5 text-[10px] ${inputs.gussets === "yes" ? "border-amber-600 bg-amber-950/60 text-amber-200" : "border-slate-700 text-slate-400"}`}>
              Gussets: {String(inputs.gussets ?? "no")}
            </button>
          )}
          {isSbc && (
            <button type="button" onClick={() => onCommitField("gs09_partial_support", !inputs.gs09_partial_support)}
              className={`rounded border px-1.5 py-0.5 text-[10px] ${inputs.gs09_partial_support ? "border-emerald-600 bg-emerald-950/60 text-emerald-200" : "border-slate-700 text-slate-400"}`}>
              GS09 Brace: {inputs.gs09_partial_support ? "YES" : "NO"}
            </button>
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
          data-testid="component-section-svg"
          aria-label="Component Half Section Parametric 2D Drawing"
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
          <rect x={140} y={40} width={45} height={365} fill="url(#emp-hatch)" stroke="#475569" strokeWidth={1.2} />
          <rect x={160} y={CL_Y - rBorePx - 6} width={25} height={(rBorePx + 6) * 2} fill="#020617" />
          <text x={132} y={56} textAnchor="end" fill="#64748b" fontSize={10}>HEADER WALL</text>
          <line x1={120} y1={CL_Y} x2={VB_W - 60} y2={CL_Y} stroke="#64748b" strokeWidth={1} strokeDasharray="10 4 2 4" />
          <polygon points={upperPoly} fill="url(#emp-hatch)" stroke="#38bdf8" strokeWidth={1.8} />
          <polygon points={lowerPoly} fill="url(#emp-hatch)" stroke="#38bdf8" strokeWidth={1.8} />

          {!isSbc && inputs.gussets === "yes" && (
            <>
              <polygon points={`${ROOT_X},${CL_Y - rRootPx} ${ROOT_X + 36},${CL_Y - rRootPx + 3} ${ROOT_X},${CL_Y - rRootPx - 36}`} fill="#f59e0b" fillOpacity={0.35} stroke="#f59e0b" />
              <polygon points={`${ROOT_X},${CL_Y + rRootPx} ${ROOT_X + 36},${CL_Y + rRootPx - 3} ${ROOT_X},${CL_Y + rRootPx + 36}`} fill="#f59e0b" fillOpacity={0.35} stroke="#f59e0b" />
            </>
          )}
          {isSbc && Boolean(inputs.gs09_partial_support) && (
            <line x1={ROOT_X} y1={CL_Y + 95} x2={ROOT_X + (tipX - ROOT_X) * 0.65} y2={CL_Y + rTipPx} stroke="#10b981" strokeWidth={4} strokeLinecap="round" />
          )}
          {isSbc && (
            <rect x={tipX} y={CL_Y - 26} width={28} height={52} rx={4} fill="#1e293b" stroke="#f59e0b" strokeWidth={1.6} />
          )}
          {!isSbc && (
            <g opacity={0.75}>
              <line x1={tipX - 55} y1={66} x2={tipX - 55} y2={112} stroke="#22d3ee" strokeWidth={1.6} markerEnd="url(#emp-arrow-e)" />
              <text x={tipX - 48} y={92} fill="#22d3ee" fontSize={10} fontFamily="ui-monospace,monospace">
                Flow {formatDimValue(Number(inputs[isPtc ? "fluid_velocity_ms" : "velocity_m_s"] ?? 0), "m/s")}
              </text>
            </g>
          )}

          <g data-testid="handle-tip_len" className="cursor-ew-resize" onPointerDown={(e) => startDrag("tip_len", e)}>
            <circle cx={tipX} cy={CL_Y} r={10} fill="transparent" />
            <circle cx={tipX} cy={CL_Y} r={6} fill={activeHandle === "tip_len" ? "#38bdf8" : "#0284c7"} stroke="#f8fafc" strokeWidth={1.8} />
          </g>
          <g data-testid="handle-root_r" className="cursor-ns-resize" onPointerDown={(e) => startDrag("root_r", e)}>
            <circle cx={ROOT_X} cy={CL_Y - rRootPx} r={9} fill="transparent" />
            <circle cx={ROOT_X} cy={CL_Y - rRootPx} r={5.5} fill={activeHandle === "root_r" ? "#f59e0b" : "#d97706"} stroke="#f8fafc" strokeWidth={1.5} />
          </g>
          <g data-testid="handle-tip_r" className="cursor-ns-resize" onPointerDown={(e) => startDrag("tip_r", e)}>
            <circle cx={tipX} cy={CL_Y - rTipPx} r={9} fill="transparent" />
            <circle cx={tipX} cy={CL_Y - rTipPx} r={5.5} fill={activeHandle === "tip_r" ? "#2dd4bf" : "#0d9488"} stroke="#f8fafc" strokeWidth={1.5} />
          </g>
          {!isSbc && (
            <g data-testid="handle-bore_r" className="cursor-ns-resize" onPointerDown={(e) => startDrag("bore_r", e)}>
              <circle cx={tipX - 18} cy={CL_Y - rBorePx} r={8} fill="transparent" />
              <circle cx={tipX - 18} cy={CL_Y - rBorePx} r={4.5} fill="#a855f7" stroke="#f8fafc" strokeWidth={1.4} />
            </g>
          )}
          {shape === "stepped" && !isSbc && (
            <g data-testid="handle-step_len" className="cursor-ew-resize" onPointerDown={(e) => startDrag("step_len", e)}>
              <circle cx={stepX} cy={CL_Y - rRootPx} r={5.5} fill="#fb7185" stroke="#f8fafc" strokeWidth={1.5} />
            </g>
          )}

          <SvgClickDim testId="dim-length" x1={ROOT_X} y1={CL_Y + rRootPx + 14} x2={tipX} y2={CL_Y + rRootPx + 14} offsetPx={34} label={`L = ${formatDimValue(lenM, "m")}`} active={dimTarget?.key === lenKey} onClick={(pt) => openDimEditor(lenKey, PARAM_BOUNDS[lenKey].label, "m", pt)} />
          <SvgClickDim testId="dim-root_od" x1={ROOT_X} y1={CL_Y - rRootPx} x2={ROOT_X} y2={CL_Y + rRootPx} offsetPx={-32} vertical label={`Root ${formatDimValue(isPtc ? rootOdM * 1000 : rootOdM, isPtc ? "mm" : "m")}`} active={dimTarget?.key === rootKey} onClick={(pt) => openDimEditor(rootKey, PARAM_BOUNDS[rootKey].label, isPtc ? "mm" : "m", pt)} />
          <SvgClickDim testId="dim-tip_od" x1={tipX} y1={CL_Y - rTipPx} x2={tipX} y2={CL_Y + rTipPx} offsetPx={69} vertical label={`${isSbc ? "ID" : "Tip"} ${formatDimValue(isPtc ? tipOdM * 1000 : tipOdM, isPtc ? "mm" : "m")}`} active={dimTarget?.key === tipKey} onClick={(pt) => openDimEditor(tipKey, PARAM_BOUNDS[tipKey].label, isPtc ? "mm" : "m", pt)} />
          {!isSbc && (
            <SvgClickDim testId="dim-bore" x1={ROOT_X + (tipX - ROOT_X) * 0.45} y1={CL_Y - rBorePx} x2={ROOT_X + (tipX - ROOT_X) * 0.45} y2={CL_Y + rBorePx} offsetPx={0} vertical label={`Bore ${formatDimValue(isPtc ? boreM * 1000 : boreM, isPtc ? "mm" : "m")}`} active={dimTarget?.key === boreKey} onClick={(pt) => openDimEditor(boreKey, PARAM_BOUNDS[boreKey].label, isPtc ? "mm" : "m", pt)} />
          )}
        </svg>

        <SvgDimPopover target={dimTarget} onCommit={(key, val) => onCommitField(key, val)} onClose={() => setDimTarget(null)} />
      </div>
    </div>
  );
}
