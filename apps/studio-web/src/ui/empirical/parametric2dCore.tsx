import { useEffect, useState } from "react";
import type { EmpiricalFieldMap, EmpiricalFieldProvenance, EmpiricalFieldSource } from "@g3d/core-contracts";

export interface Pt2D {
  x: number;
  y: number;
}

export interface SvgViewportFrame {
  vbX: number;
  vbY: number;
  vbW: number;
  vbH: number;
  originPx: number;
  originPy: number;
  pxPerMeter: number;
}

export interface ParamBound {
  min: number;
  max: number;
  step: number;
  unit: string;
  label: string;
}

/** Exact viewBox point under pointer, accounting for preserveAspectRatio="xMidYMid meet". */
export function clientToSvgPt(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  vbX: number,
  vbY: number,
  vbW: number,
  vbH: number
): Pt2D {
  const r = svg.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return { x: vbX + vbW * 0.5, y: vbY + vbH * 0.5 };
  const scale = Math.min(r.width / vbW, r.height / vbH);
  const ox = (r.width - vbW * scale) * 0.5;
  const oy = (r.height - vbH * scale) * 0.5;
  return {
    x: vbX + (clientX - r.left - ox) / scale,
    y: vbY + (clientY - r.top - oy) / scale,
  };
}

/** Convert an SVG coordinate into CSS pixel offset inside the SVG wrapper element. */
export function svgPtToClientOffset(
  svg: SVGSVGElement,
  pt: Pt2D,
  vbX: number,
  vbY: number,
  vbW: number,
  vbH: number
): Pt2D {
  const r = svg.getBoundingClientRect();
  const scale = Math.min(r.width / vbW, r.height / vbH);
  const ox = (r.width - vbW * scale) * 0.5;
  const oy = (r.height - vbH * scale) * 0.5;
  return {
    x: ox + (pt.x - vbX) * scale,
    y: oy + (pt.y - vbY) * scale,
  };
}

export function snapBoundValue(raw: number, bound: ParamBound, fine: boolean): number {
  const step = fine ? bound.step * 0.1 : bound.step;
  const snapped = step > 0 ? Math.round(raw / step) * step : raw;
  const clamped = Math.max(bound.min, Math.min(bound.max, snapped));
  return Number(clamped.toFixed(6));
}

export function formatDimValue(val: number, unit: string): string {
  if (!Number.isFinite(val)) return "—";
  if (unit === "mm") return `${val >= 100 ? val.toFixed(1) : val.toFixed(2)} mm`;
  if (unit === "m") return `${val >= 10 ? val.toFixed(2) : val.toFixed(3)} m`;
  if (unit === "in") return `${val.toFixed(3)} in`;
  if (unit === "ft") return `${val.toFixed(2)} ft`;
  if (unit === "Pa") return Math.abs(val) >= 1e5 ? `${(val / 1e5).toFixed(2)} bar` : `${Math.round(val)} Pa`;
  if (unit === "deg") return `${val.toFixed(1)}°`;
  if (unit === "MPa") return `${val.toFixed(1)} MPa`;
  if (unit === "N·m") return `${Math.round(val)} N·m`;
  if (unit === "kg") return `${val.toFixed(1)} kg`;
  return `${Number(val.toFixed(4))} ${unit}`.trim();
}

export interface HistoryStack<T> {
  past: T[];
  future: T[];
}

export function pushHistory<T>(stack: HistoryStack<T>, prev: T, maxItems = 60): HistoryStack<T> {
  const past = stack.past.length >= maxItems ? stack.past.slice(stack.past.length - maxItems + 1) : stack.past;
  return { past: [...past, prev], future: [] };
}

export function stepUndo<T>(stack: HistoryStack<T>, current: T): { stack: HistoryStack<T>; value: T } | null {
  if (stack.past.length === 0) return null;
  const prev = stack.past[stack.past.length - 1];
  return {
    stack: { past: stack.past.slice(0, -1), future: [current, ...stack.future] },
    value: prev,
  };
}

export function stepRedo<T>(stack: HistoryStack<T>, current: T): { stack: HistoryStack<T>; value: T } | null {
  if (stack.future.length === 0) return null;
  const [next, ...rest] = stack.future;
  return {
    stack: { past: [...stack.past, current], future: rest },
    value: next,
  };
}

export const PARAM_BOUNDS: Record<string, ParamBound> = {
  span_m: { min: 0.4, max: 35, step: 0.1, unit: "m", label: "Span L" },
  od_m: { min: 0.02, max: 1.5, step: 0.002, unit: "m", label: "Outer Dia" },
  wall_m: { min: 0.001, max: 0.08, step: 0.0005, unit: "m", label: "Wall t" },
  id_m: { min: 0.01, max: 1.45, step: 0.002, unit: "m", label: "Inner Dia" },
  route_z_m: { min: -20, max: 20, step: 0.1, unit: "m", label: "Out-of-Plane Z" },
  elev_y_m: { min: -15, max: 15, step: 0.1, unit: "m", label: "Elevation dY" },
  main_od_mm: { min: 50, max: 1500, step: 2, unit: "mm", label: "Header OD" },
  main_wall_mm: { min: 2, max: 80, step: 0.25, unit: "mm", label: "Header Wall" },
  branch_wall_mm: {min:0.1,max:80,step:0.1,unit:"mm",label:"Branch wall"},
  tee_run_takeout_mm: {min:1,max:1500,step:1,unit:"mm",label:"Tee run takeout"},
  tee_branch_takeout_mm: {min:1,max:1500,step:1,unit:"mm",label:"Tee branch takeout"},
  valve_ftf_mm: {min:1,max:3000,step:1,unit:"mm",label:"Valve face-to-face"},
  valve_body_od_mm: {min:1,max:3000,step:1,unit:"mm",label:"Valve body OD"},
  axis_x_sign: {min:-1,max:1,step:2,unit:"",label:"Axis X sign (±1)"},
  branch_od_mm: { min: 15, max: 1000, step: 2, unit: "mm", label: "Branch OD" },
  main_id_m: { min: 0.02, max: 1.4, step: 0.002, unit: "m", label: "Header ID" },
  diameter_m: { min: 0.01, max: 1.0, step: 0.002, unit: "m", label: "Branch ID" },
  length_m: { min: 0.05, max: 12.0, step: 0.02, unit: "m", label: "Branch / Length" },
  reach_m: { min: 2, max: 2000, step: 5, unit: "m", label: "Reach L" },
  pipe_id_m: { min: 0.02, max: 1.5, step: 0.005, unit: "m", label: "Pipe ID" },
  root_od_m: { min: 0.01, max: 0.08, step: 0.0005, unit: "m", label: "Root OD" },
  tip_od_m: { min: 0.006, max: 0.07, step: 0.0005, unit: "m", label: "Tip OD" },
  bore_m: { min: 0.002, max: 0.04, step: 0.0005, unit: "m", label: "Bore d" },
  insertion_m: { min: 0.04, max: 1.0, step: 0.005, unit: "m", label: "Insertion L" },
  root_od_mm: { min: 10, max: 80, step: 0.5, unit: "mm", label: "Root OD" },
  tip_od_mm: { min: 6, max: 70, step: 0.5, unit: "mm", label: "Tip OD" },
  bore_id_mm: { min: 2, max: 40, step: 0.5, unit: "mm", label: "Bore ID" },
  reduced_length_m: { min: 0, max: 0.5, step: 0.005, unit: "m", label: "Reduced L" },
  reduced_od_m: { min: 0.006, max: 0.07, step: 0.0005, unit: "m", label: "Reduced OD" },
  tip_mass_kg: { min: 0, max: 250, step: 0.5, unit: "kg", label: "Tip / Valve Mass" },
  brace_station_m: { min: 0.05, max: 2.0, step: 0.02, unit: "m", label: "Brace Station" },
  od_mm: { min: 20, max: 1500, step: 2, unit: "mm", label: "Pipe OD" },
  wall_mm: { min: 1.5, max: 80, step: 0.2, unit: "mm", label: "Wall t" },
  bend_radius_m: { min: 0.05, max: 3.0, step: 0.02, unit: "m", label: "Bend Radius R" },
  bend_angle_deg: { min: 15, max: 180, step: 5, unit: "deg", label: "Bend Angle" },
  pressure_bar: { min: 0, max: 500, step: 1, unit: "bar", label: "Pressure" },
  moment_nm: { min: 0, max: 250000, step: 500, unit: "N·m", label: "In-Plane Moment" },
  scf: { min: 1.0, max: 8.0, step: 0.05, unit: "", label: "Weld SCF" },
  stress_amp_mpa: { min: 1, max: 800, step: 1, unit: "MPa", label: "Stress Amp" },
  load_n: { min: -200000, max: 200000, step: 100, unit: "N", label: "Point / UDL Force" },
  v_sl_m_s: { min: 0.05, max: 15, step: 0.1, unit: "m/s", label: "Liquid Superficial vSL" },
  v_sg_m_s: { min: 0.1, max: 60, step: 0.5, unit: "m/s", label: "Gas Superficial vSG" },
  outlet_m:{min:0.01,max:2000,step:0.1,unit:"m",label:"Outlet length"},
  station_frac: { min: 0.1, max: 0.9, step: 0.05, unit: "", label: "Station fraction" },
  density_kg_m3: { min: 0.1, max: 20000, step: 1, unit: "kg/m³", label: "Fluid Density" },
  velocity_m_s: { min: 0, max: 500, step: 0.5, unit: "m/s", label: "Flow Velocity" },
  up_pa: { min: 10000, max: 1e8, step: 10000, unit: "Pa", label: "Upstream Pressure" },
  down_pa: { min: 10000, max: 1e8, step: 10000, unit: "Pa", label: "Downstream Pressure" },
  mass_kg_s: { min: 0, max: 5000, step: 0.5, unit: "kg/s", label: "Mass Flow" },
};

const SOURCE_STYLE: Record<EmpiricalFieldSource, { label: string; cls: string }> = {
  model: { label: "3D Model", cls: "border-emerald-700/80 bg-emerald-950/70 text-emerald-300" },
  database: { label: "ASME DB", cls: "border-cyan-700/80 bg-cyan-950/70 text-cyan-300" },
  preset: { label: "Starter", cls: "border-indigo-700/80 bg-indigo-950/70 text-indigo-300" },
  override: { label: "Edited", cls: "border-amber-700/80 bg-amber-950/70 text-amber-300" },
  user: { label: "Custom", cls: "border-sky-700/80 bg-sky-950/70 text-sky-300" },
  missing: { label: "Required", cls: "border-rose-700/80 bg-rose-950/70 text-rose-300" },
};

export function ProvenanceBadge({ entry }: { entry?: EmpiricalFieldProvenance }) {
  const src: EmpiricalFieldSource = entry?.source ?? "user";
  const st = SOURCE_STYLE[src]??SOURCE_STYLE.missing;
  return (
    <span
      title={entry?.detail ?? st.label}
      className={`inline-flex items-center rounded border px-1 py-0 text-[9px] font-medium ${st.cls}`}
    >
      {st.label}
    </span>
  );
}

export const fitUsUnits: Record<string,string> = {
  od_m:"in",wall_m:"in",id_m:"in",span_m:"ft",density_kg_m3:"lb/ft³",viscosity_pa_s:"cP",velocity_m_s:"ft/s",
  gas_density_kg_m3:"lb/ft³",liquid_density_kg_m3:"lb/ft³",mass_flow_kg_s:"lb/s",gas_mass_kg_s:"lb/s",liquid_mass_kg_s:"lb/s",
};
export interface SizeFieldProps {
  onClear?:()=>void;
  label: string;
  value: number | undefined;
  bound?: ParamBound;
  unit?: string;
  provenance?: EmpiricalFieldProvenance;
  disabled?: boolean;
  onCommit: (next: number) => void;
  testId?: string;
}

/** Buffered numeric dimension field (FlangeSection pattern: commits on Enter or blur). */
export function SizeField({ onClear, label, value, bound, unit, provenance, disabled, onCommit, testId }: SizeFieldProps) {
  const fmt = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) ? String(Number(v.toPrecision(7))) : "");
  const [draft, setDraft] = useState(fmt(value));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setDraft(fmt(value));
    setErr(null);
  }, [value]);

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      if(onClear && value!==undefined){onClear();return;}
      setDraft(fmt(value));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setErr("Enter finite number");
      setDraft(fmt(value));
      return;
    }
    if (bound && (parsed < bound.min || parsed > bound.max)) {
      setErr(`Outside drawing range ${bound.min}..${bound.max} ${bound.unit}`);
    } else setErr(null);
    if (parsed !== value) onCommit(parsed);
  };

  return (
    <div className="space-y-0.5 text-[11px]">
      <div className="flex items-center justify-between gap-1">
        <span className="truncate text-slate-300" title={label}>{label}</span>
        <ProvenanceBadge entry={provenance} />
      </div>
      <div className="flex items-center gap-1">
        <input
          data-testid={testId}
          aria-label={label}
          type="text"
          inputMode="decimal"
          disabled={disabled}
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setErr(null); }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.currentTarget.blur(); }
            else if (e.key === "Escape") { setDraft(fmt(value)); setErr(null); }
          }}
          className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 disabled:opacity-50"
        />
        {(unit || bound?.unit) && <span className="shrink-0 text-[10px] text-slate-400">{unit ?? bound?.unit}</span>}
      </div>
      {err && <div className="text-[10px] text-rose-400">{err}</div>}
    </div>
  );
}

export interface DimClickTarget {
  key: string;
  label: string;
  value: number;
  unit: string;
  bound: ParamBound;
  clientLeftPx: number;
  clientTopPx: number;
}

export function SvgDimPopover({
  target,
  onCommit,
  onClose,
}: {
  target: DimClickTarget | null;
  onCommit: (key: string, val: number) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (target) setText(String(Number(target.value.toFixed(6))));
  }, [target]);

  if (!target) return null;
  const finish = () => {
    const n = Number(text.trim());
    if (text.trim() && Number.isFinite(n)) {
      onCommit(target.key,n);
    }
    onClose();
  };

  return (
    <div
      style={{ left: Math.max(8, target.clientLeftPx - 58), top: Math.max(8, target.clientTopPx - 14) }}
      className="absolute z-20 flex items-center gap-1 rounded border border-sky-500 bg-slate-950/95 px-1.5 py-1 shadow-xl"
    >
      <span className="text-[10px] font-semibold text-sky-300">{target.label}:</span>
      <input
        autoFocus
        data-testid={`svg-dim-input-${target.key}`}
        aria-label={`Edit ${target.label}`}
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish();
          else if (e.key === "Escape") onClose();
        }}
        className="w-20 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[11px] text-white outline-none"
      />
      <span className="text-[10px] text-slate-400">{target.unit}</span>
    </div>
  );
}

/** Draw clickable SVG extension + dimension line with arrow ticks. */
export function SvgClickDim({
  x1, y1, x2, y2, offsetPx = 0, label, vertical = false, active, onClick, testId,
}: {
  x1: number; y1: number; x2: number; y2: number; offsetPx?: number; label: string; vertical?: boolean; active?: boolean;
  onClick: (midSvg: Pt2D) => void; testId?: string;
}) {
  const dx = vertical ? offsetPx : 0;
  const dy = vertical ? 0 : offsetPx;
  const ax = x1 + dx, ay = y1 + dy, bx = x2 + dx, by = y2 + dy;
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  const stroke = active ? "#38bdf8" : "#7dd3fc";
  const pillW = Math.max(58, label.length * 6.8);
  return (
    <g className="select-none">
      <line x1={x1} y1={y1} x2={ax} y2={ay} stroke="#475569" strokeWidth={0.9} strokeDasharray="2 2" pointerEvents="none" />
      <line x1={x2} y1={y2} x2={bx} y2={by} stroke="#475569" strokeWidth={0.9} strokeDasharray="2 2" pointerEvents="none" />
      <g
        data-testid={testId}
        className="cursor-pointer"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); onClick({ x: mx, y: my }); }}
      >
        <line x1={ax} y1={ay} x2={bx} y2={by} stroke={stroke} strokeWidth={1.3} markerStart="url(#emp-arrow-s)" markerEnd="url(#emp-arrow-e)" />
        <rect x={mx - pillW * 0.5} y={my - 10} width={pillW} height={18} rx={3} fill="#020617" stroke={active ? "#38bdf8" : "#334155"} strokeWidth={0.9} />
        <text x={mx} y={my + 2.5} textAnchor="middle" fill={active ? "#e0f2fe" : "#bae6fd"} fontSize={10} fontFamily="ui-monospace,monospace">
          {label}
        </text>
      </g>
    </g>
  );
}

/** Synchronize coupled geometric invariants when a field is edited via 2D drag, dim edit, or form. */
export function normalizeCoupledGeometry(method: string, prev: EmpiricalFieldMap, key: string, value: number | string | boolean): EmpiricalFieldMap {
  const next: EmpiricalFieldMap = { ...prev, [key]: value };
  if (typeof value === "number" && ["fit","mechanical","multiphase_slug"].includes(method)) {
    const od=Number(next.od_m),wall=Number(next.wall_m);
    if ((key==="od_m" || key==="wall_m") && od>2*wall && wall>0)
      next.id_m = Number((od-2*wall).toPrecision(15));
    if (key==="id_m" && method!=="fit" && od>value) next.wall_m=(od-value)/2;
  }
  return next;
}
