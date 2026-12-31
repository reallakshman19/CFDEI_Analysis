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

export interface RoutePlanElevEditorProps {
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

type HandleId = "end_plan" | "end_elev" | "branch_len" | "station";

interface DragState {
  handle: HandleId;
  snapshotBefore: EmpiricalFieldMap;
  scalePxPerM: number;
  maxRunM: number;
  vbW: number;
  vbH: number;
  originX: number;
  planZeroY: number;
  elevZeroY: number;
}

const DEFAULT_X_OFFSET = 110;
const PLAN_MID_Y = 115;
const ELEV_MID_Y = 320;
const VB_W = 760;
const VB_H = 440;

export function RoutePlanElevEditor({
  method, inputs, canUndo, canRedo, onUndo, onRedo, onBeginGesture, onDragChange, onCommitGesture, onCommitField,
}: RoutePlanElevEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [activeHandle, setActiveHandle] = useState<HandleId>("end_plan");
  const [snapGrid, setSnapGrid] = useState(true);
  const [dimTarget, setDimTarget] = useState<DimClickTarget | null>(null);

  const isTransient = method === "transient";
  const lengthKey = isTransient ? "reach_m" : "span_m";
  const spanM = Math.max(0, Number(inputs[lengthKey] ?? (isTransient ? 100 : 6.4)));
  const routeZ = Number(inputs.route_z_m ?? (0));
  const elevY = Number(inputs.elev_y_m ?? 0);
  const branchLenM = Number(inputs.length_m ?? 1.5);
  const stationFrac = Math.max(0.1, Math.min(0.9, Number(inputs.station_frac ?? 0.5)));

  const odM = method === "aiv_t27"
    ? Number(inputs.main_od_mm ?? 508) / 1000
    : method === "fip_t26"
      ? Number(inputs.main_id_m ?? 0.154)
      : method === "cavitation" || method === "transient"
        ? Number(inputs.pipe_id_m ?? 0.25)
        : Number(inputs.od_m ?? 0.1683);

  const extentX = Math.max(4, spanM * 1.25);
  const extentZY = Math.max(2.5, Math.abs(routeZ) + 1.5, Math.abs(elevY) + 1.5, branchLenM + 1.0);
  const autoScale = useMemo(() => {
    const sx = 540 / extentX;
    const sy = 135 / extentZY;
    return Math.min(sx, sy);
  }, [extentX, extentZY]);

  const pxPerM=dragRef.current?.scalePxPerM??autoScale;
  const projected=Math.sqrt(Math.max(0,spanM**2-routeZ**2-elevY**2));
  const visualHalfPipe = Math.max(6, Math.min(20, odM * 36));
  const sign=inputs.axis_x_sign===-1?-1:1;
  const p0X = sign===1?DEFAULT_X_OFFSET:VB_W-DEFAULT_X_OFFSET;
  const p1X = p0X + sign*projected * pxPerM;
  const p1PlanY = PLAN_MID_Y - routeZ * pxPerM;
  const p1ElevY = ELEV_MID_Y - elevY * pxPerM;
  const stX = p0X + (p1X - p0X) * stationFrac;
  const stPlanY = PLAN_MID_Y + (p1PlanY - PLAN_MID_Y) * stationFrac;
  const stElevY = ELEV_MID_Y + (p1ElevY - ELEV_MID_Y) * stationFrac;
  const branchEndY = stPlanY - branchLenM * pxPerM;

  const openDimEditor = (key: string, label: string, unit: string, svgPt: Pt2D) => {
    const svg = svgRef.current;
    const bound = PARAM_BOUNDS[key] ?? { min: 0.001, max: 5000, step: 0.01, unit, label };
    const val = Number(inputs[key] ?? bound.min);
    if (!svg) return;
    const px = svgPtToClientOffset(svg, svgPt, 0, 0, VB_W, VB_H);
    setDimTarget({ key, label, value: Number.isFinite(val) ? val : bound.min, unit, bound, clientLeftPx: px.x, clientTopPx: px.y });
  };

  const startDrag = (handle: HandleId, e: React.PointerEvent<SVGGElement>) => {
    e.stopPropagation();
    const svg = svgRef.current;
    if (!svg) return;
    setActiveHandle(handle);
    setDimTarget(null);
    svgRef.current?.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    onBeginGesture({ ...inputs });
    dragRef.current = {
      handle,
      snapshotBefore: { ...inputs },
      scalePxPerM: pxPerM,
      maxRunM: projected,
      vbW: VB_W,
      vbH: VB_H,
      originX: p0X,
      planZeroY: PLAN_MID_Y,
      elevZeroY: ELEV_MID_Y,
    };
  };

  const moveDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    const svg = svgRef.current;
    if (!d || !svg) return;
    const pt = clientToSvgPt(svg, e.clientX, e.clientY, 0, 0, d.vbW, d.vbH);
    const fine = e.shiftKey || !snapGrid;
    const patch: EmpiricalFieldMap = {};
    if (d.handle === "end_plan" || d.handle === "end_elev") {
      const rawLen = (pt.x - d.originX) / d.scalePxPerM;
      patch[lengthKey] = snapBoundValue(rawLen, PARAM_BOUNDS[lengthKey], fine);
      if (d.handle === "end_plan") {
        patch.route_z_m = snapBoundValue((d.planZeroY - pt.y) / d.scalePxPerM, PARAM_BOUNDS.route_z_m, fine);
      } else {
        patch.elev_y_m = snapBoundValue((d.elevZeroY - pt.y) / d.scalePxPerM, PARAM_BOUNDS.elev_y_m, fine);
      }
    } else if (d.handle === "branch_len") {
      const stY = d.planZeroY - (Number(d.snapshotBefore.route_z_m ?? 0) * stationFrac) * d.scalePxPerM;
      patch.length_m = snapBoundValue(Math.max(0.08, (stY - pt.y) / d.scalePxPerM), PARAM_BOUNDS.length_m, fine);
    } else if (d.handle === "station") {
      const endX = d.originX + d.maxRunM * d.scalePxPerM;
      const frac = sign*(pt.x - d.originX) / Math.max(10, endX - d.originX);
      patch.station_frac = snapBoundValue(frac, PARAM_BOUNDS.station_frac, fine);
    }
    if(patch[lengthKey]!==undefined)patch[lengthKey]=snapBoundValue(Math.hypot(
      Math.max(0,sign*(pt.x-d.originX)/d.scalePxPerM),Number(patch.route_z_m??routeZ),Number(patch.elev_y_m??elevY)),PARAM_BOUNDS[lengthKey],fine);
    onDragChange(patch);
  };

  const endDrag = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    onCommitGesture(d.snapshotBefore, inputs);
  };

  const handleKeyDown = useCallback((e: React.KeyboardEvent<SVGSVGElement>) => {
    if (dimTarget) return;
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const mult = e.shiftKey ? 0.1 : 1;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const dir = e.key === "ArrowRight" ? 1 : -1;
      if (activeHandle === "station") {
        const next = snapBoundValue(stationFrac + dir * 0.05 * mult, PARAM_BOUNDS.station_frac, e.shiftKey);
        onCommitField("station_frac", next);
      } else {
        const b = PARAM_BOUNDS[lengthKey];
        const next = snapBoundValue(spanM + dir * b.step * mult, b, e.shiftKey);
        onCommitField(lengthKey, next);
      }
    } else {
      const dir = e.key === "ArrowUp" ? 1 : -1;
      if (activeHandle === "end_elev") {
        onCommitField("elev_y_m", snapBoundValue(elevY + dir * PARAM_BOUNDS.elev_y_m.step * mult, PARAM_BOUNDS.elev_y_m, e.shiftKey));
      } else if (activeHandle === "branch_len" && method === "fip_t26") {
        onCommitField("length_m", snapBoundValue(branchLenM + dir * PARAM_BOUNDS.length_m.step * mult, PARAM_BOUNDS.length_m, e.shiftKey));
      } else {
        onCommitField("route_z_m", snapBoundValue(routeZ + dir * PARAM_BOUNDS.route_z_m.step * mult, PARAM_BOUNDS.route_z_m, e.shiftKey));
      }
    }
  }, [dimTarget, activeHandle, stationFrac, spanM, lengthKey, elevY, routeZ, branchLenM, method, onCommitField]);

  useEffect(() => {
    setDimTarget(null);
  }, [method]);

  return (
    <div className="flex h-full flex-col bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-1.5 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-sky-300">2D Plan (X–Z) &amp; Elevation (X–Y) Parametric Editor</span>
          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
            Active Handle: {activeHandle}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setSnapGrid((v) => !v)} className={`rounded border px-2 py-0.5 text-[10px] ${snapGrid ? "border-sky-600 bg-sky-950/60 text-sky-200" : "border-slate-700 text-slate-400"}`}>
            Snap: {snapGrid ? "ON" : "OFF"} (Shift=1/10)
          </button>
          <button type="button" data-testid="emp-2d-undo" onClick={onUndo} disabled={!canUndo} className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-200 disabled:opacity-40">
            Undo
          </button>
          <button type="button" data-testid="emp-2d-redo" onClick={onRedo} disabled={!canRedo} className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-200 disabled:opacity-40">
            Redo
          </button>
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <svg
          ref={svgRef}
          tabIndex={0}
          data-testid="route-plan-elev-svg"
          aria-label="Route Plan and Elevation Parametric 2D Drawing"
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
            <marker id="emp-arrow-s" viewBox="0 0 8 8" refX="1" refY="4" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M8,1 L1,4 L8,7 Z" fill="#7dd3fc" />
            </marker>
            <marker id="emp-arrow-e" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M0,1 L7,4 L0,7 Z" fill="#7dd3fc" />
            </marker>
            <pattern id="bp-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#0f172a" strokeWidth="1" />
            </pattern>
          </defs>

          <rect x={0} y={0} width={VB_W} height={VB_H} fill="#020617" pointerEvents="none" />
          <rect x={12} y={8} width={VB_W - 24} height={206} fill="url(#bp-grid)" stroke="#1e293b" strokeWidth={1} rx={4} pointerEvents="none" />
          <rect x={12} y={224} width={VB_W - 24} height={206} fill="url(#bp-grid)" stroke="#1e293b" strokeWidth={1} rx={4} pointerEvents="none" />

          <text x={24} y={26} fill="#94a3b8" fontSize={10} fontWeight="600">PLAN VIEW (X – Z OUT-OF-PLANE)</text>
          <text x={VB_W - 24} y={26} textAnchor="end" fill="#64748b" fontSize={10} fontFamily="ui-monospace,monospace">+Z Up / -Z Down</text>
          <line x1={32} y1={PLAN_MID_Y} x2={VB_W - 32} y2={PLAN_MID_Y} stroke="#1e293b" strokeDasharray="6 4" />

          <line x1={p0X} y1={PLAN_MID_Y} x2={p1X} y2={p1PlanY} stroke="#38bdf8" strokeWidth={visualHalfPipe * 2} strokeOpacity={0.22} strokeLinecap="round" />
          <line x1={p0X} y1={PLAN_MID_Y} x2={p1X} y2={p1PlanY} stroke="#0284c7" strokeWidth={2} />
          <line x1={p0X} y1={PLAN_MID_Y} x2={p1X} y2={p1PlanY} stroke="#e0f2fe" strokeWidth={0.9} strokeDasharray="5 3" />

          {(method === "fip_t26" || method === "aiv_t27") && (
            <g>
              <line x1={stX} y1={stPlanY} x2={stX} y2={branchEndY} stroke="#f59e0b" strokeWidth={Math.max(4, visualHalfPipe)} strokeOpacity={0.35} />
              <line x1={stX} y1={stPlanY} x2={stX} y2={branchEndY} stroke="#fbbf24" strokeWidth={1.6} />
              <circle cx={stX} cy={stPlanY} r={5} fill="#f59e0b" />
              {(method === "fip_t26"||method==="aiv_t27") && (
                <g data-testid="handle-branch_len" className="cursor-ns-resize" onPointerDown={(e) => startDrag("branch_len", e)}>
                  <circle cx={stX} cy={branchEndY} r={7} fill={activeHandle === "branch_len" ? "#fbbf24" : "#0f172a"} stroke="#fbbf24" strokeWidth={2} />
                </g>
              )}
            </g>
          )}
          {(method === "cavitation" || method === "transient") && (
            <g data-testid="handle-station" className="cursor-ew-resize" onPointerDown={(e) => startDrag("station", e)}>
              <polygon points={`${stX - 9},${stPlanY - 7} ${stX + 9},${stPlanY + 7} ${stX + 9},${stPlanY - 7} ${stX - 9},${stPlanY + 7}`} fill="#f97316" stroke="#fed7aa" strokeWidth={1} />
            </g>
          )}

          <rect x={p0X - 7} y={PLAN_MID_Y - 7} width={14} height={14} fill="#0f172a" stroke="#10b981" strokeWidth={2} />
          <g data-testid="handle-end_plan" className="cursor-grab active:cursor-grabbing" onPointerDown={(e) => startDrag("end_plan", e)}>
            <circle cx={p1X} cy={p1PlanY} r={11} fill="transparent" />
            <circle cx={p1X} cy={p1PlanY} r={6} fill={activeHandle === "end_plan" ? "#38bdf8" : "#0284c7"} stroke="#f8fafc" strokeWidth={1.8} />
          </g>

          <SvgClickDim testId="dim-span_m" x1={p0X} y1={PLAN_MID_Y + visualHalfPipe + 10} x2={p1X} y2={PLAN_MID_Y + visualHalfPipe + 10} offsetPx={34} label={`${isTransient ? "Reach" : "Span"} ${formatDimValue(spanM, "m")}`} active={dimTarget?.key === lengthKey} onClick={(pt) => openDimEditor(lengthKey, isTransient ? "Reach L" : "Span L", "m", pt)} />
          <SvgClickDim testId="dim-route_z_m" x1={p1X + 12*sign} y1={PLAN_MID_Y} x2={p1X + 12*sign} y2={p1PlanY} offsetPx={53*sign} vertical label={`dZ ${formatDimValue(routeZ, "m")}`} active={dimTarget?.key === "route_z_m"} onClick={(pt) => openDimEditor("route_z_m", "Out-of-Plane Z", "m", pt)} />
          <SvgClickDim
            testId="dim-od"
            x1={p0X + sign*95} y1={PLAN_MID_Y - visualHalfPipe}
            x2={p0X + sign*95} y2={PLAN_MID_Y + visualHalfPipe}
            offsetPx={-32}
            vertical
            label={`${["fip_t26","cavitation","transient"].includes(method)?"ID":"OD"} ${formatDimValue(odM * 1000, "mm")}`}
            active={dimTarget?.key === (method === "aiv_t27" ? "main_od_mm" : "od_m")}
            onClick={(pt) => {
              const key = method === "aiv_t27" ? "main_od_mm" : method === "fip_t26" ? "main_id_m" : method === "cavitation" || method === "transient" ? "pipe_id_m" : "od_m";
              const unit = key === "main_od_mm" ? "mm" : "m";
              openDimEditor(key, PARAM_BOUNDS[key]?.label ?? key, unit, pt);
            }}
          />

          <text x={24} y={242} fill="#94a3b8" fontSize={10} fontWeight="600">ELEVATION VIEW (X – Y VERTICAL)</text>
          <text x={VB_W - 24} y={242} textAnchor="end" fill="#64748b" fontSize={10} fontFamily="ui-monospace,monospace">+Y Elevation / local origin</text>
          <line x1={32} y1={ELEV_MID_Y} x2={VB_W - 32} y2={ELEV_MID_Y} stroke="#1e293b" strokeDasharray="6 4" />

          <line x1={p0X} y1={ELEV_MID_Y} x2={p1X} y2={p1ElevY} stroke="#14b8a6" strokeWidth={visualHalfPipe * 2} strokeOpacity={0.22} strokeLinecap="round" />
          <line x1={p0X} y1={ELEV_MID_Y} x2={p1X} y2={p1ElevY} stroke="#0d9488" strokeWidth={2} />
          {method==="mechanical"&&inputs.boundary==="pinned_pinned"&&<polygon points={`${p0X - 7},${ELEV_MID_Y + 9} ${p0X + 7},${ELEV_MID_Y + 9} ${p0X},${ELEV_MID_Y}`} fill="#10b981" />}
          {method==="mechanical"&&inputs.boundary!=="pinned_pinned"&&<line x1={p0X} x2={p0X} y1={ELEV_MID_Y-20} y2={ELEV_MID_Y+20} stroke="#10b981" strokeWidth={5}/>}
          {method==="mechanical"&&inputs.boundary==="fixed_fixed"&&<line x1={p1X} x2={p1X} y1={p1ElevY-20} y2={p1ElevY+20} stroke="#10b981" strokeWidth={5}/>}
          {method==="mechanical" && inputs.boundary==="pinned_pinned" ? (
            <polygon points={`${p1X - 7},${p1ElevY + 9} ${p1X + 7},${p1ElevY + 9} ${p1X},${p1ElevY}`} fill="#38bdf8" />
          ) : null}

          <circle cx={stX} cy={stElevY} r={4} fill="#64748b" />
          <g data-testid="handle-end_elev" className="cursor-grab active:cursor-grabbing" onPointerDown={(e) => startDrag("end_elev", e)}>
            <circle cx={p1X} cy={p1ElevY} r={11} fill="transparent" />
            <circle cx={p1X} cy={p1ElevY} r={6} fill={activeHandle === "end_elev" ? "#2dd4bf" : "#0d9488"} stroke="#f8fafc" strokeWidth={1.8} />
          </g>

          <SvgClickDim testId="dim-elev_y_m" x1={p1X + 12*sign} y1={ELEV_MID_Y} x2={p1X + 12*sign} y2={p1ElevY} offsetPx={53*sign} vertical label={`dY ${formatDimValue(elevY, "m")}`} active={dimTarget?.key === "elev_y_m"} onClick={(pt) => openDimEditor("elev_y_m", "Elevation dY", "m", pt)} />
          {(method === "fip_t26"||method==="aiv_t27") && (
            <SvgClickDim testId="dim-branch_len" x1={stX + 8} y1={stPlanY} x2={stX + 8} y2={branchEndY} offsetPx={65} vertical label={`Branch ${formatDimValue(branchLenM, "m")}`} active={dimTarget?.key === "length_m"} onClick={(pt) => openDimEditor("length_m", "Dead-Leg L", "m", pt)} />
          )}
        </svg>

        <SvgDimPopover target={dimTarget} onCommit={(key, val) => onCommitField(key, val)} onClose={() => setDimTarget(null)} />
      </div>
    </div>
  );
}
