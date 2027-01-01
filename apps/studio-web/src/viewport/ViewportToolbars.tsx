import type { GizmoMode, GizmoSpace, PickFilterMode, PipingDrawOptions, PipingDrawPreviewInfo, PipingToolMode } from "@g3d/viewport-gpu";
import { useState } from "react";

export interface ViewportToolbarsProps {
  workspaceMode: "model" | "simulate" | "piping";
  pickFilter: PickFilterMode;
  gizmoMode: GizmoMode;
  gizmoSpace: GizmoSpace;
  snapEnabled: boolean;
  gridVisible: boolean;
  canvasFocused: boolean;
  pipingToolMode: PipingToolMode;
  drawOptions: PipingDrawOptions;
  drawPreview: PipingDrawPreviewInfo | null;
  onSetPickFilter: (m: PickFilterMode) => void;
  onToggleGizmo: (m: GizmoMode) => void;
  onToggleGizmoSpace: () => void;
  onToggleSnap: () => void;
  onToggleGrid: () => void;
  onFitView: () => void;
  onToggleCanvasFocus?: () => void;
  onSetPipingToolMode: (m: PipingToolMode) => void;
  onChangeDrawOptions: (patch: Partial<PipingDrawOptions>) => void;
  onCommitTypedLength: (lengthM: number) => void;
}

const PILL = "rounded px-2 py-0.5 transition-colors whitespace-nowrap";

export function ViewportToolbars(p: ViewportToolbarsProps) {
  const [typedLen, setTypedLen] = useState("3.5");
  const isPiping = p.workspaceMode === "piping";

  return (
    <>
      <div className="pointer-events-auto absolute left-2.5 top-2.5 z-20 flex max-w-[calc(100%-104px)] flex-col items-start gap-1.5 font-mono text-[11px] text-slate-200">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-700/85 bg-slate-950/90 px-1.5 py-1 shadow-xl backdrop-blur">
          {p.onToggleCanvasFocus && (
            <button
              type="button"
              onClick={p.onToggleCanvasFocus}
              title="Toggle Full-Screen Canvas Focus"
              className={`${PILL} ${p.canvasFocused ? "bg-sky-600 text-white" : "bg-slate-800/90 text-slate-200 hover:bg-slate-700"}`}
            >
              {p.canvasFocused ? "Restore Panels" : "Expand 3D"}
            </button>
          )}

          {!isPiping ? (
            <>
              <span className="mx-0.5 h-3.5 w-px bg-slate-700" />
              {(["face", "edge", "body"] as const).map((m) => (
                <button key={m} type="button" onClick={() => p.onSetPickFilter(m)}
                  className={`${PILL} capitalize ${p.pickFilter === m ? "bg-sky-600 text-white" : "hover:bg-slate-800"}`}>{m}</button>
              ))}
              <span className="mx-0.5 h-3.5 w-px bg-slate-700" />
              {(["translate", "rotate", "scale"] as const).map((g) => (
                <button key={g} type="button" onClick={() => p.onToggleGizmo(g)}
                  title={g === "translate" ? "Move (G)" : g === "rotate" ? "Rotate (R)" : "Scale (S)"}
                  className={`${PILL} ${p.gizmoMode === g ? "bg-amber-600 text-white" : "hover:bg-slate-800"}`}>
                  {g === "translate" ? "Move" : g === "rotate" ? "Rotate" : "Scale"}
                </button>
              ))}
              <button type="button" onClick={p.onToggleGizmoSpace} title="Toggle World/Local Gizmo"
                className={`${PILL} bg-slate-900 text-slate-300 hover:bg-slate-800`}>{p.gizmoSpace === "world" ? "World" : "Local"}</button>
              <button type="button" onClick={p.onToggleSnap} title="Toggle Grid & Angle Snap"
                className={`${PILL} ${p.snapEnabled ? "bg-emerald-700/80 text-white" : "text-slate-400 hover:bg-slate-800"}`}>Snap</button>
            </>
          ) : (
            <>
              <span className="mx-0.5 h-3.5 w-px bg-slate-700" />
              <button type="button" onClick={() => p.onSetPipingToolMode("select")}
                className={`${PILL} ${p.pipingToolMode === "select" ? "bg-sky-600 text-white" : "hover:bg-slate-800"}`}>Select</button>
              <button type="button" onClick={() => p.onSetPipingToolMode("draw")} title="Draw pipe directly on 3D grid"
                className={`${PILL} ${p.pipingToolMode === "draw" ? "bg-amber-600 text-white" : "bg-amber-950/60 text-amber-200 hover:bg-amber-800/70"}`}>+ Draw Pipe</button>
              <button data-benchmark-edit type="button" onClick={() => p.onSetPipingToolMode("move_node")} title="Drag selected node with 3D gizmo"
                className={`${PILL} ${p.pipingToolMode === "move_node" ? "bg-emerald-600 text-white" : "hover:bg-slate-800"}`}>Drag Node</button>
            </>
          )}

          <span className="mx-0.5 h-3.5 w-px bg-slate-700" />
          <button type="button" onClick={p.onToggleGrid}
            className={`${PILL} ${p.gridVisible ? "bg-slate-800 text-sky-300" : "text-slate-500 hover:bg-slate-800"}`}>Grid</button>
          <button type="button" onClick={p.onFitView} title="Fit All (F)"
            className={`${PILL} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Fit</button>
        </div>

        {isPiping && p.pipingToolMode === "draw" && (
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-amber-600/50 bg-slate-950/92 px-2 py-1 text-[10px] shadow-xl backdrop-blur">
            <span className="text-amber-300 font-semibold">PLANE:</span>
            <button type="button" onClick={() => p.onChangeDrawOptions({ planeMode: p.drawOptions.planeMode === "horizontal" ? "vertical" : "horizontal" })}
              className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300 hover:bg-slate-700">
              {p.drawOptions.planeMode === "horizontal" ? "XZ Floor" : "Y Vertical"}
            </button>
            <span className="ml-1 text-slate-400">AXIS:</span>
            {(["auto", "X", "Y", "Z", "free"] as const).map((ax) => (
              <button key={ax} type="button" onClick={() => p.onChangeDrawOptions({ axisLock: ax })}
                className={`rounded px-1.5 py-0.5 uppercase ${p.drawOptions.axisLock === ax ? "bg-amber-600 text-white" : "bg-slate-900 text-slate-300 hover:bg-slate-800"}`}>
                {ax}
              </button>
            ))}
            <span className="ml-1 text-slate-400">SNAP:</span>
            <button type="button" onClick={() => {
              const steps = [0.1, 0.25, 0.5, 1.0];
              const idx = steps.indexOf(p.drawOptions.gridSnapM);
              p.onChangeDrawOptions({ gridSnapM: steps[(idx + 1) % steps.length] });
            }} className="rounded bg-slate-800 px-1.5 py-0.5 text-emerald-300 hover:bg-slate-700">
              {p.drawOptions.gridSnapM}m
            </button>
            <form className="ml-1 flex items-center gap-1" onSubmit={(e) => {
              e.preventDefault();
              const v = Number(typedLen);
              if (Number.isFinite(v) && v >= 0.05) p.onCommitTypedLength(v);
            }}>
              <input value={typedLen} onChange={(e) => setTypedLen(e.target.value)} aria-label="Quick length meters"
                className="w-11 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-right text-[10px] text-white" />
              <button type="submit" className="rounded bg-amber-600 px-1.5 py-0.5 font-semibold text-white hover:bg-amber-500">Add m</button>
            </form>
          </div>
        )}
      </div>

      {isPiping && p.pipingToolMode === "draw" && p.drawPreview && (
        <div className="pointer-events-none absolute right-2.5 bottom-10 z-20 rounded-md border border-sky-500/60 bg-slate-950/92 px-2.5 py-1.5 font-mono text-[11px] text-slate-100 shadow-xl backdrop-blur">
          {p.drawPreview.snapNodeId ? (
            <div className="font-semibold text-cyan-300">SNAP TIE → {p.drawPreview.snapNodeLabel} ({p.drawPreview.lengthM.toFixed(2)} m)</div>
          ) : (
            <div>
              <span className="font-bold text-amber-300">[{p.drawPreview.axisLabel}]</span>{" "}
              L={p.drawPreview.lengthM.toFixed(2)}m · Δ=[{p.drawPreview.deltaM.map((v) => v.toFixed(2)).join(", ")}]
            </div>
          )}
          <div className="text-[9px] text-slate-400">Click canvas to place · Double-click pipe to frame</div>
        </div>
      )}
    </>
  );
}
