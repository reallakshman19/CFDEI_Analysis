import {
  DEFAULT_WORKPLANE_XY_ID,
  DEFAULT_WORKPLANE_XZ_ID,
  type DisplayUnit,
  type Vec2,
} from "@g3d/core-contracts";
import { useMemo, useRef, useState } from "react";
import {
  ensureCcwLoop,
  makeCirclePolygonLoop,
  makeLBracketLoop,
  makeRectangleLoop,
  solveSketchConstraints,
  type SketchConstraint,
} from "./sketchSolver";
import { displayToMeters, formatLength, metersToDisplay } from "./units";

export interface SketchCommitPayload {
  name: string;
  mode: "extrude" | "revolve";
  workplaneId: string;
  points: Vec2[];
  depthM: number;
  revolveAngleDeg: number;
}

export interface SketchEditorModalProps {
  open: boolean;
  displayUnit: DisplayUnit;
  onCancel: () => void;
  onCommit: (payload: SketchCommitPayload) => void;
}

export function SketchEditorModal({ open, displayUnit, onCancel, onCommit }: SketchEditorModalProps) {
  const [name, setName] = useState("Sketch Extrude 1");
  const [workplaneId, setWorkplaneId] = useState<string>(DEFAULT_WORKPLANE_XZ_ID);
  const [mode, setMode] = useState<"extrude" | "revolve">("extrude");
  const [depthM, setDepthM] = useState(0.08);
  const [revolveDeg, setRevolveDeg] = useState(360);
  const [snapGrid, setSnapGrid] = useState(true);
  const [points, setPoints] = useState<Vec2[]>(() => makeRectangleLoop(0.2, 0.12));
  const [constraints, setConstraints] = useState<SketchConstraint[]>([]);
  const [selectedSegIdx, setSelectedSegIdx] = useState<number | null>(0);
  const [distInputDisplay, setDistInputDisplay] = useState(200);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Viewport scale: 1 meter = 1000 SVG px, centered at (260, 190)
  const scalePxPerM = 900;
  const cx = 260;
  const cy = 190;
  const toSvg = (p: Vec2): [number, number] => [cx + p[0] * scalePxPerM, cy - p[1] * scalePxPerM];
  const fromSvg = (sx: number, sy: number): Vec2 => {
    let x = (sx - cx) / scalePxPerM;
    let y = (cy - sy) / scalePxPerM;
    if (snapGrid) {
      const step = displayToMeters(displayUnit === "m" ? 0.01 : 5, displayUnit);
      x = Math.round(x / step) * step;
      y = Math.round(y / step) * step;
    }
    return [x, y];
  };

  const solved = useMemo(() => solveSketchConstraints(points, constraints), [points, constraints]);
  if (!open) return null;

  const activePts = solved.points;

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIdx === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * 520;
    const sy = ((e.clientY - rect.top) / rect.height) * 380;
    const nextPt = fromSvg(sx, sy);
    setPoints((prev) => prev.map((p, i) => (i === draggingIdx ? nextPt : p)));
  };

  const handleSvgDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * 520;
    const sy = ((e.clientY - rect.top) / rect.height) * 380;
    setPoints((prev) => [...prev, fromSvg(sx, sy)]);
  };

  const addSegmentConstraint = (kind: "horizontal" | "vertical" | "distance") => {
    if (selectedSegIdx === null || activePts.length < 3) return;
    const a = selectedSegIdx;
    const b = (selectedSegIdx + 1) % activePts.length;
    const id = `sc_${kind}_${Date.now().toString(36)}`;
    const next: SketchConstraint =
      kind === "distance"
        ? { id, kind, a, b, lengthM: Math.max(1e-4, displayToMeters(distInputDisplay, displayUnit)) }
        : { id, kind, a, b };
    setConstraints((prev) => [...prev, next]);
  };

  const handleCommit = () => {
    const loop = ensureCcwLoop(activePts);
    if (loop.length < 3 || Math.abs(solved.signedAreaM2) < 1e-10) return;
    onCommit({ name, mode, workplaneId, points: loop, depthM, revolveAngleDeg: revolveDeg });
  };

  const polyStr = activePts.map((p) => toSvg(p).map((v) => v.toFixed(1)).join(",")).join(" ");

  return (
    <div role="dialog" aria-modal="true" aria-label="2D Constrained Sketch Editor"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-white">2D Constrained Sketcher</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-slate-100" />
            <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${solved.converged ? "bg-emerald-950 text-emerald-300" : "bg-amber-950 text-amber-300"}`}>
              {solved.converged ? "SOLVED" : `RES ${solved.maxResidual.toExponential(1)}`}
            </span>
          </div>
          <button type="button" onClick={onCancel} className="rounded bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700">Cancel</button>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* Interactive 2D SVG Canvas */}
          <div className="relative flex-1 bg-slate-950 p-3">
            <svg
              ref={svgRef}
              viewBox="0 0 520 380"
              onPointerMove={handleSvgPointerMove}
              onPointerUp={() => setDraggingIdx(null)}
              onDoubleClick={handleSvgDoubleClick}
              className="h-[380px] w-full cursor-crosshair rounded border border-slate-800 bg-slate-950 select-none"
            >
              {/* Grid */}
              {Array.from({ length: 27 }, (_, i) => i * 20).map((x) => (
                <line key={`gx_${x}`} x1={x} y1={0} x2={x} y2={380} stroke="#1e293b" strokeWidth="1" />
              ))}
              {Array.from({ length: 20 }, (_, i) => i * 20).map((y) => (
                <line key={`gy_${y}`} x1={0} y1={y} x2={520} y2={y} stroke="#1e293b" strokeWidth="1" />
              ))}
              <line x1={0} y1={cy} x2={520} y2={cy} stroke="#ef4444" strokeOpacity="0.45" strokeWidth="1.2" />
              <line x1={cx} y1={0} x2={cx} y2={380} stroke="#22c55e" strokeOpacity="0.45" strokeWidth="1.2" />

              {/* Filled Profile */}
              <polygon points={polyStr} fill="#38bdf8" fillOpacity="0.16" stroke="none" />

              {/* Clickable Segments */}
              {activePts.map((p, i) => {
                const next = activePts[(i + 1) % activePts.length];
                const [x1, y1] = toSvg(p);
                const [x2, y2] = toSvg(next);
                const isSel = selectedSegIdx === i;
                const segLen = Math.hypot(next[0] - p[0], next[1] - p[1]);
                return (
                  <g key={`seg_${i}`} onClick={() => { setSelectedSegIdx(i); setDistInputDisplay(Number(metersToDisplay(segLen, displayUnit).toFixed(1))); }}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth="10" className="cursor-pointer" />
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={isSel ? "#f97316" : "#38bdf8"} strokeWidth={isSel ? "2.6" : "1.8"} />
                    <text x={(x1 + x2) * 0.5} y={(y1 + y2) * 0.5 - 5} textAnchor="middle" fill={isSel ? "#fdba74" : "#94a3b8"} fontSize="9" fontFamily="monospace">
                      {formatLength(segLen, displayUnit, 1)}
                    </text>
                  </g>
                );
              })}

              {/* Draggable Vertices */}
              {activePts.map((p, i) => {
                const [vx, vy] = toSvg(p);
                return (
                  <circle
                    key={`v_${i}`}
                    cx={vx} cy={vy} r={5}
                    fill={draggingIdx === i ? "#f97316" : "#f8fafc"}
                    stroke="#0284c7" strokeWidth="1.8"
                    className="cursor-grab active:cursor-grabbing"
                    onPointerDown={(e) => { e.stopPropagation(); setDraggingIdx(i); }}
                  />
                );
              })}
            </svg>
            <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400">
              <span>Drag vertices · Click edge to constrain · Double-click canvas to add vertex</span>
              <span>Area: {(Math.abs(solved.signedAreaM2) * 1e4).toFixed(2)} cm²</span>
            </div>
          </div>

          {/* Right Sketch Controls */}
          <aside className="flex w-64 shrink-0 flex-col gap-3 border-l border-slate-800 p-3 text-xs">
            <section className="space-y-1.5">
              <div className="font-semibold text-slate-200">Quick Profiles</div>
              <div className="grid grid-cols-3 gap-1">
                <button type="button" onClick={() => { setPoints(makeRectangleLoop(0.2, 0.12)); setConstraints([]); }} className="rounded bg-slate-800 py-1 text-[11px] hover:bg-slate-700">Rect</button>
                <button type="button" onClick={() => { setPoints(makeLBracketLoop(0.18, 0.16, 0.04)); setConstraints([]); }} className="rounded bg-slate-800 py-1 text-[11px] hover:bg-slate-700">L-Shape</button>
                <button type="button" onClick={() => { setPoints(makeCirclePolygonLoop(0.08, 24)); setConstraints([]); }} className="rounded bg-slate-800 py-1 text-[11px] hover:bg-slate-700">Circle</button>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-300">
                <input type="checkbox" checked={snapGrid} onChange={(e) => setSnapGrid(e.target.checked)} />
                Snap to Grid
              </label>
            </section>

            <section className="space-y-1.5 border-t border-slate-800 pt-2">
              <div className="font-semibold text-slate-200">Edge Constraints ({constraints.length})</div>
              <div className="flex gap-1">
                <button type="button" disabled={selectedSegIdx === null} onClick={() => addSegmentConstraint("horizontal")} className="flex-1 rounded bg-slate-800 py-1 text-[10px] hover:bg-slate-700 disabled:opacity-35">Horiz</button>
                <button type="button" disabled={selectedSegIdx === null} onClick={() => addSegmentConstraint("vertical")} className="flex-1 rounded bg-slate-800 py-1 text-[10px] hover:bg-slate-700 disabled:opacity-35">Vert</button>
              </div>
              <div className="flex items-center gap-1">
                <input type="number" value={distInputDisplay} onChange={(e) => setDistInputDisplay(Number(e.target.value))} className="w-20 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[11px]" />
                <span className="font-mono text-[10px] text-slate-400">{displayUnit}</span>
                <button type="button" disabled={selectedSegIdx === null} onClick={() => addSegmentConstraint("distance")} className="ml-auto rounded bg-sky-700 px-2 py-0.5 text-[10px] text-white hover:bg-sky-600 disabled:opacity-35">
                  Set Len
                </button>
              </div>
              {constraints.length > 0 && (
                <button type="button" onClick={() => setConstraints([])} className="text-[10px] text-rose-400 underline">Clear Constraints</button>
              )}
            </section>

            <section className="space-y-1.5 border-t border-slate-800 pt-2">
              <div className="font-semibold text-slate-200">3D Feature Output</div>
              <select value={workplaneId} onChange={(e) => setWorkplaneId(e.target.value)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]">
                <option value={DEFAULT_WORKPLANE_XZ_ID}>Ground Plane (XZ)</option>
                <option value={DEFAULT_WORKPLANE_XY_ID}>Front Plane (XY)</option>
              </select>
              <div className="grid grid-cols-2 gap-1">
                <button type="button" onClick={() => setMode("extrude")} className={`rounded py-1 text-[11px] ${mode === "extrude" ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300"}`}>Extrude</button>
                <button type="button" onClick={() => setMode("revolve")} className={`rounded py-1 text-[11px] ${mode === "revolve" ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300"}`}>Revolve</button>
              </div>
              {mode === "extrude" ? (
                <label className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Depth ({displayUnit})</span>
                  <input type="number" step={1} value={Number(metersToDisplay(depthM, displayUnit).toFixed(1))}
                    onChange={(e) => { const v = Number(e.target.value); if (v > 0) setDepthM(displayToMeters(v, displayUnit)); }}
                    className="w-20 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono" />
                </label>
              ) : (
                <label className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Angle (deg)</span>
                  <input type="number" min={15} max={360} value={revolveDeg} onChange={(e) => setRevolveDeg(Number(e.target.value))} className="w-20 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono" />
                </label>
              )}
            </section>

            <button
              type="button"
              onClick={handleCommit}
              className="mt-auto w-full rounded bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500"
            >
              Finish Sketch &amp; Build 3D
            </button>
          </aside>
        </div>
      </div>
    </div>
  );
}
