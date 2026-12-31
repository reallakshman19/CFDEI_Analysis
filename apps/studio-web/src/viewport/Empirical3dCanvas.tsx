import { sectionViewer, type SectionPoint, type SectionScene, type SectionViewOptions } from "@g3d/viewport-gpu";
import { useEffect, useRef, useState } from "react";

const VIEWS: Record<string, SectionPoint> = { Iso: [1, 0.65, 1.8], Plan: [0, 1, 0], Elevation: [0, 0, 1], End: [1, 0, 0] };

export default function Empirical3dCanvas({ network }: { network: SectionScene }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<ReturnType<typeof sectionViewer>>();
  const [error, setError] = useState(false);
  const [opts, setOpts] = useState<Required<SectionViewOptions>>({ showGrid: true, showHardware: true, showFlow: true });

  useEffect(() => {
    try {
      viewer.current = sectionViewer(canvas.current!);
    } catch {
      setError(true);
    }
    return () => {
      viewer.current?.dispose();
      viewer.current = undefined;
    };
  }, []);

  useEffect(() => {
    viewer.current?.draw(network);
  }, [network]);

  const toggle = (key: keyof Required<SectionViewOptions>) => {
    const next = { ...opts, [key]: !opts[key] };
    setOpts(next);
    viewer.current?.setOptions(next);
  };

  return (
    <div className="relative h-full w-full overflow-hidden rounded border border-slate-800">
      <canvas aria-label="Parametric 3D geometry" ref={canvas} className="block h-full w-full" />
      {error && <div className="absolute left-3 top-16 text-amber-300">WebGL unavailable. Use the 2D drawing.</div>}
      <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-1">
        {Object.entries(VIEWS).map(([name, v]) => (
          <button key={name} type="button" onClick={() => viewer.current?.view(v)}
            className="rounded border border-slate-700 bg-slate-900/90 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800">
            {name}
          </button>
        ))}
      </div>
      <div className="absolute bottom-3 right-3 flex flex-wrap items-center gap-1">
        {([
          ["showGrid", "Grid"],
          ["showHardware", "Hardware"],
          ["showFlow", "Flow"],
        ] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => toggle(key)}
            className={`rounded border px-2 py-1 text-[11px] ${opts[key] ? "border-sky-600 bg-sky-950/90 text-sky-200" : "border-slate-700 bg-slate-900/90 text-slate-400"}`}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
