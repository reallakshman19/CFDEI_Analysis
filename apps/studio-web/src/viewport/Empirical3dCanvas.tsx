import type { PipingNetworkSpec, PipingScreeningReport } from "@g3d/core-contracts";
import { ViewportEngine, type PipingPickHit, type StandardViewPreset } from "@g3d/viewport-gpu";
import { useEffect, useRef, useState } from "react";

export interface Empirical3dCanvasProps {
  network: PipingNetworkSpec;
  report: PipingScreeningReport;
  selectedId?: string | null;
  onSelectPick?: (hit: PipingPickHit | null) => void;
}

export default function Empirical3dCanvas({
  network,
  report,
  selectedId = null,
  onSelectPick,
}: Empirical3dCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ViewportEngine | null>(null);
  const [ortho, setOrtho] = useState(false);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let disposed = false;
    let eng: ViewportEngine | null = null;
    void ViewportEngine.create(el, {
      onPipingPickClick: (hit) => onSelectPick?.(hit),
    }).then((created) => {
      if (disposed) {
        created.dispose();
        return;
      }
      eng = created;
      engineRef.current = created;
      created.setPipingNetwork(network, report, selectedId);
      created.fitToScene();
    });
    return () => {
      disposed = true;
      eng?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setPipingNetwork(network, report, selectedId);
    eng.fitToScene();
  }, [network, report, selectedId]);

  const snap = (preset: StandardViewPreset) => engineRef.current?.snapToView(preset);

  return (
    <div className="relative h-full w-full overflow-hidden rounded border border-slate-800 bg-slate-950">
      <canvas ref={canvasRef} className="block h-full w-full outline-none" />
      <div className="absolute right-2 top-2 flex flex-wrap gap-1 rounded border border-slate-700/80 bg-slate-900/90 p-1 text-[10px] font-mono">
        <button type="button" onClick={() => engineRef.current?.fitToScene()} className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300 hover:bg-slate-700">Fit</button>
        {(["iso", "front", "top", "right"] as const).map((v) => (
          <button key={v} type="button" onClick={() => snap(v)} className="rounded bg-slate-800 px-1.5 py-0.5 uppercase text-slate-300 hover:bg-slate-700">{v}</button>
        ))}
        <button
          type="button"
          onClick={() => {
            const next = !ortho;
            setOrtho(next);
            engineRef.current?.setProjection(next ? "orthographic" : "perspective");
          }}
          className="rounded bg-slate-800 px-1.5 py-0.5 text-violet-300 hover:bg-slate-700"
        >
          {ortho ? "ORTHO" : "PERSP"}
        </button>
      </div>
    </div>
  );
}
