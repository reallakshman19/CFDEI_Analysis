import type {
  EmpiricalBenchmarkReport,
  EmpiricalFieldMap,
  EmpiricalMethodId,
  EmpiricalResult,
} from "@g3d/core-contracts";
import { lazy, Suspense, useMemo, useState } from "react";
import { renderFlowMethodSvg, type HotspotFn } from "./EmpiricalCanvasFlowDiagrams";
import { renderStructMethodSvg } from "./EmpiricalCanvasStructDiagrams";
import { buildEmpirical3dPreview } from "./empiricalToPipingPreview";

const Empirical3dCanvas = lazy(() => import("../../viewport/Empirical3dCanvas"));

export interface EmpiricalMethodCanvasProps {
  method: EmpiricalMethodId;
  title: string;
  standardRef: string;
  inputs: EmpiricalFieldMap;
  result?: EmpiricalResult;
  batchReport?: EmpiricalBenchmarkReport | null;
  focusedKey: string | null;
  onFocusField: (fieldKey: string) => void;
  onSendToAivFivApp?: () => void;
}

export function EmpiricalMethodCanvas(props: EmpiricalMethodCanvasProps) {
  const [viewMode, setViewMode] = useState<"2d" | "split" | "3d">("2d");
  const [zoomPct, setZoomPct] = useState(100);

  const preview3d = useMemo(
    () => (viewMode === "2d" ? null : buildEmpirical3dPreview(props.method, props.inputs, props.result)),
    [viewMode, props.method, props.inputs, props.result]
  );

  const hotspot: HotspotFn = (key, x, y, label, valText) => {
    const active = props.focusedKey === key;
    const text = valText ? `${label}: ${valText}` : label;
    const width = Math.max(58, text.length * 6.4 + 14);
    return (
      <g
        key={key}
        role="button"
        tabIndex={0}
        onClick={() => props.onFocusField(key)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); props.onFocusField(key); } }}
        className="cursor-pointer"
      >
        <rect
          x={x}
          y={y - 14}
          width={width}
          height="20"
          rx="4"
          fill={active ? "#4c1d95" : "#0f172a"}
          stroke={active ? "#c4b5fd" : "#334155"}
          strokeWidth={active ? 1.6 : 1}
        />
        <text x={x + 6} y={y} fill={active ? "#f5f3ff" : "#cbd5e1"} fontSize="10" fontFamily="monospace">
          {text}
        </text>
      </g>
    );
  };

  return (
    <div className="mb-3 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="rounded bg-violet-950/90 px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-300">
            Interactive CAD / Engineering Canvas
          </span>
          <span className="text-slate-400">Click any blueprint callout to edit its input</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {viewMode !== "3d" && (
            <div className="flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px]">
              <button type="button" onClick={() => setZoomPct((z) => Math.max(75, z - 15))} className="px-1 text-slate-300 hover:text-white">-</button>
              <span className="text-slate-400">{zoomPct}%</span>
              <button type="button" onClick={() => setZoomPct((z) => Math.min(145, z + 15))} className="px-1 text-slate-300 hover:text-white">+</button>
            </div>
          )}

          <div className="flex overflow-hidden rounded border border-slate-700 bg-slate-950 p-0.5 text-[10px] font-mono">
            {(["2d", "split", "3d"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`rounded px-2 py-0.5 uppercase ${viewMode === m ? "bg-violet-600 text-white" : "text-slate-400 hover:text-slate-200"}`}
              >
                {m === "2d" ? "2D Blueprint" : m === "split" ? "Split 2D+3D" : "3D WebGL"}
              </button>
            ))}
          </div>

          {props.onSendToAivFivApp && (
            <button
              type="button"
              onClick={props.onSendToAivFivApp}
              className="rounded bg-amber-700/90 px-2 py-1 font-mono text-[10px] text-white hover:bg-amber-600"
            >
              Open in AIV/FIV Network →
            </button>
          )}
        </div>
      </div>

      <div className={`grid gap-2 ${viewMode === "split" ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"}`}>
        {viewMode !== "3d" && (
          <div className="overflow-auto rounded border border-slate-800 bg-slate-950">
            <svg
              viewBox="0 0 560 250"
              style={{ width: `${zoomPct}%`, minWidth: "100%" }}
              className="block h-[230px]"
            >
              <defs>
                <pattern id="empGrid" width="20" height="20" patternUnits="userSpaceOnUse">
                  <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#0f172a" strokeWidth="1" />
                </pattern>
              </defs>
              <rect x="0" y="0" width="560" height="250" fill="url(#empGrid)" />
              {props.method === "fit" ||
              props.method === "aiv_t27" ||
              props.method === "fip_t26" ||
              props.method === "cavitation" ||
              props.method === "transient"
                ? renderFlowMethodSvg(props.method, props.inputs, props.result, hotspot)
                : renderStructMethodSvg(props.method, props.inputs, props.result, hotspot, props.batchReport)}
            </svg>
          </div>
        )}

        {viewMode !== "2d" && preview3d && (
          <div className="h-[230px]">
            <Suspense fallback={<div className="flex h-full items-center justify-center rounded border border-slate-800 bg-slate-950 text-xs text-slate-400">Initializing 3D WebGL Piping Preview...</div>}>
              <Empirical3dCanvas network={preview3d.network} report={preview3d.report} />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  );
}
