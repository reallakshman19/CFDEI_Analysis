import type {
  DisplayUnit,
  StressLinearizationPayload,
  Vec3,
  VolumeMeshPayload,
} from "@g3d/core-contracts";
import type { PinnedFeaProbe } from "@g3d/viewport-gpu";
import { useState } from "react";
import { exportEngineeringJson } from "./EngineeringDraftFields";
import { computeMeshBounds } from "./studioHelpers";
import { displayToMeters, formatLength, metersToDisplay } from "./units";

export interface StressLinearizationPanelProps {
  mesh: VolumeMeshPayload | null;
  displayUnit: DisplayUnit;
  pinnedProbes: readonly PinnedFeaProbe[];
  linearization: StressLinearizationPayload | null;
  busy: boolean;
  errorText: string | null;
  onRunLinearization: (pointA: Vec3, pointB: Vec3, numSamples: number) => void;
}

function SclPathSvg({ data }: { data: StressLinearizationPayload }) {
  const w = 236, h = 118, padL = 30, padR = 8, padT = 10, padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const t = Math.max(data.thicknessM, 1e-9);

  const vmTotal = data.samples.map((s) => s.vonMisesPa / 1e6);
  const vmMem = data.membraneVonMisesPa / 1e6;
  const mbA = data.membranePlusBendingAVonMisesPa / 1e6;
  const mbB = data.membranePlusBendingBVonMisesPa / 1e6;
  const yMax = Math.max(1, ...vmTotal, vmMem, mbA, mbB) * 1.1;

  const sx = (dist: number) => padL + (dist / t) * plotW;
  const sy = (mpa: number) => padT + plotH - (Math.max(0, mpa) / yMax) * plotH;

  const totalPath = data.samples
    .map((s, i) => `${i === 0 ? "M" : "L"}${sx(s.distanceM).toFixed(1)},${sy(s.vonMisesPa / 1e6).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {/* Grid lines */}
      {[0, 0.5, 1].map((f) => {
        const y = padT + plotH * (1 - f);
        return (
          <g key={f}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 3} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">
              {(yMax * f).toFixed(0)}
            </text>
          </g>
        );
      })}
      {/* Membrane (dashed emerald) */}
      <line x1={padL} y1={sy(vmMem)} x2={w - padR} y2={sy(vmMem)} stroke="#10b981" strokeWidth="1.3" strokeDasharray="3 2" />
      {/* Membrane + Bending (amber) */}
      <line x1={padL} y1={sy(mbA)} x2={w - padR} y2={sy(mbB)} stroke="#f59e0b" strokeWidth="1.5" />
      {/* Total Von Mises (sky solid) */}
      <path d={totalPath} fill="none" stroke="#38bdf8" strokeWidth="1.8" />
      <text x={padL} y={h - 4} fill="#94a3b8" fontSize="8" fontFamily="monospace">A (0)</text>
      <text x={w - padR} y={h - 4} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">B (t)</text>
    </svg>
  );
}

export function StressLinearizationPanel({
  mesh, displayUnit, pinnedProbes, linearization: raw, busy, errorText, onRunLinearization,
}: StressLinearizationPanelProps) {
  const [pointA, setPointA] = useState<Vec3>([0, 0, 0]);
  const [pointB, setPointB] = useState<Vec3>([0, 0.1, 0]);
  const [numSamples, setNumSamples] = useState(41);

  const linearization=!errorText&&raw&&JSON.stringify(raw.pointA)===JSON.stringify(pointA)&&JSON.stringify(raw.pointB)===JSON.stringify(pointB)&&raw.samples.length===numSamples?raw:null;
  if (!mesh) {
    return <div className="p-2 font-mono text-[11px] text-slate-500">Run a static solve to linearize stress along a wall thickness.</div>;
  }

  const fillMidSpanY = () => {
    const { min, max } = computeMeshBounds(mesh);
    const cx = 0.5 * (min[0] + max[0]);
    const cz = 0.5 * (min[2] + max[2]);
    setPointA([cx, min[1], cz]);
    setPointB([cx, max[1], cz]);
  };

  const fillFromPins = () => {
    if (pinnedProbes.length < 2) return;
    setPointA([...pinnedProbes[0].undeformedPos] as Vec3);
    setPointB([...pinnedProbes[1].undeformedPos] as Vec3);
  };

  const exportCsv = () => {
    if (!linearization) return;
    const rows = ["Distance_m,Inside,VonMises_MPa,Tresca_MPa,S1_MPa,S2_MPa,S3_MPa"];
    for (const s of linearization.samples) {
      rows.push([
        s.distanceM.toFixed(6), s.insideSolid ? "1" : "0",
        (s.vonMisesPa / 1e6).toFixed(4), (s.trescaPa / 1e6).toFixed(4),
        (s.principalsPa[0] / 1e6).toFixed(4), (s.principalsPa[1] / 1e6).toFixed(4), (s.principalsPa[2] / 1e6).toFixed(4),
      ].join(","));
    }
    const blob = new Blob([`${rows.join("\r\n")}\r\n`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "asme_stress_linearization.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const renderCoordRow = (label: string, vec: Vec3, setter: (v: Vec3) => void) => (
    <div className="space-y-1">
      <div className="font-mono text-[10px] text-slate-400">{label} ({displayUnit})</div>
      <div className="grid grid-cols-3 gap-1">
        {[0, 1, 2].map((i) => (
          <input
            key={i}
            aria-label={label+" "+["X","Y","Z"][i]}
            disabled={busy}
            type="number"
            step={displayUnit === "m" ? 0.01 : 1}
            value={metersToDisplay(vec[i], displayUnit)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (!Number.isFinite(n)) return;
              const next: Vec3 = [...vec];
              next[i] = displayToMeters(n, displayUnit);
              setter(next);
            }}
            className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-100"
          />
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex gap-1">
        <button type="button" onClick={fillMidSpanY} className="flex-1 rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-700">
          Auto Mid-Span
        </button>
        <button
          type="button"
          disabled={pinnedProbes.length < 2}
          onClick={fillFromPins}
          className="flex-1 rounded bg-slate-800 px-2 py-1 text-[10px] text-amber-300 hover:bg-slate-700 disabled:opacity-35"
        >
          Use Pins P1→P2
        </button>
      </div>

      {renderCoordRow("Point A", pointA, setPointA)}
      {renderCoordRow("Point B", pointB, setPointB)}

      <div className="flex items-center gap-1.5">
        <select value={numSamples} onChange={(e) => setNumSamples(Number(e.target.value))} className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[10px]">
          <option value={21}>21 pts</option>
          <option value={41}>41 pts</option>
          <option value={81}>81 pts</option>
        </select>
        <button
          type="button"
          disabled={busy}
          onClick={() => onRunLinearization(pointA, pointB, numSamples)}
          className="flex-1 rounded bg-sky-600 py-1 text-[11px] font-medium text-white hover:bg-sky-500 disabled:opacity-40"
        >
          {busy ? "Linearizing..." : "Linearize (ASME)"}
        </button>
      </div>

      {errorText && <div className="rounded border border-rose-800 bg-rose-950/60 p-1.5 font-mono text-[10px] text-rose-200">{errorText}</div>}

      {linearization && (
        <div className="space-y-2">
          <SclPathSvg data={linearization} />
          <div className="flex items-center justify-between font-mono text-[9px] text-slate-400">
            <span className="text-sky-400">― Total VM</span>
            <span className="text-emerald-400">-- Membrane</span>
            <span className="text-amber-400">― M+B</span>
            <span>t={formatLength(linearization.thicknessM, displayUnit, 1)}</span>
          </div>

          <div className="space-y-0.5 rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px] text-slate-300">
            <div className="flex justify-between"><span>Membrane (Pm):</span><span>{(linearization.membraneVonMisesPa / 1e6).toFixed(2)} MPa</span></div>
            <div className="flex justify-between"><span>Bending (Pb):</span><span>{(linearization.bendingVonMisesPa / 1e6).toFixed(2)} MPa</span></div>
            <div className="flex justify-between"><span>Pm+Pb @ A / B:</span><span>{(linearization.membranePlusBendingAVonMisesPa / 1e6).toFixed(1)} / {(linearization.membranePlusBendingBVonMisesPa / 1e6).toFixed(1)} MPa</span></div>
            <div className="flex justify-between"><span>Peak @ A / B:</span><span>{(linearization.peakAVonMisesPa / 1e6).toFixed(1)} / {(linearization.peakBVonMisesPa / 1e6).toFixed(1)} MPa</span></div>
          </div>

          <p className="text-amber-300">Signed tensor linearization; all samples must lie inside the physical solid. Code stress-category applicability not qualified.</p>
          <button type="button" onClick={()=>exportEngineeringJson({method:"Physical isoparametric solid stress line",result:linearization},"solid-scl-receipt.json")}>Export signed SCL receipt</button>
          <button type="button" onClick={exportCsv} className="w-full rounded bg-slate-800 py-1 font-mono text-[10px] text-sky-300 hover:bg-slate-700">
            Export Path .CSV
          </button>
        </div>
      )}
    </div>
  );
}
