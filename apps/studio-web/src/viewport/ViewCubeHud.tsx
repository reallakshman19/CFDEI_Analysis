import type { StandardViewPreset } from "@g3d/viewport-gpu";
import { forwardRef, useImperativeHandle, useRef } from "react";

export interface ViewCubeHandle {
  setOrientation: (invQuat: [number, number, number, number], projection: "perspective" | "orthographic") => void;
}

export interface ViewCubeHudProps {
  onSelectView: (preset: StandardViewPreset) => void;
  onFitView: () => void;
  onToggleProjection: () => void;
}

function quatToCssMatrix3d(q: [number, number, number, number]): string {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;

  const m00 = 1 - (yy + zz), m01 = -(xy - wz),     m02 = xz + wy;
  const m10 = -(xy + wz),    m11 = 1 - (xx + zz),  m12 = -(yz - wx);
  const m20 = xz - wy,       m21 = -(yz + wx),     m22 = 1 - (xx + yy);

  return `matrix3d(${m00.toFixed(5)},${m10.toFixed(5)},${m20.toFixed(5)},0,${m01.toFixed(5)},${m11.toFixed(5)},${m21.toFixed(5)},0,${m02.toFixed(5)},${m12.toFixed(5)},${m22.toFixed(5)},0,0,0,0,1)`;
}

const CUBE_FACES: Array<{ label: string; preset: StandardViewPreset; transform: string }> = [
  { label: "FRONT",  preset: "front",  transform: "rotateY(0deg) translateZ(34px)" },
  { label: "BACK",   preset: "back",   transform: "rotateY(180deg) translateZ(34px)" },
  { label: "RIGHT",  preset: "right",  transform: "rotateY(90deg) translateZ(34px)" },
  { label: "LEFT",   preset: "left",   transform: "rotateY(-90deg) translateZ(34px)" },
  { label: "TOP",    preset: "top",    transform: "rotateX(90deg) translateZ(34px)" },
  { label: "BOTTOM", preset: "bottom", transform: "rotateX(-90deg) translateZ(34px)" },
];

export const ViewCubeHud = forwardRef<ViewCubeHandle, ViewCubeHudProps>(function ViewCubeHud(
  { onSelectView, onFitView, onToggleProjection },
  ref
) {
  const cubeRef = useRef<HTMLDivElement | null>(null);
  const projBadgeRef = useRef<HTMLButtonElement | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      setOrientation(invQuat, projection) {
        if (cubeRef.current) cubeRef.current.style.transform = quatToCssMatrix3d(invQuat);
        if (projBadgeRef.current) {
          projBadgeRef.current.textContent = projection === "orthographic" ? "ORTHO" : "PERSP";
        }
      },
    }),
    []
  );

  return (
    <div className="pointer-events-auto absolute right-4 top-4 z-20 flex flex-col items-center gap-2 select-none">
      <div className="relative flex h-24 w-24 items-center justify-center" style={{ perspective: "260px" }}>
        <div
          ref={cubeRef}
          className="relative h-[68px] w-[68px]"
          style={{ transformStyle: "preserve-3d", willChange: "transform" }}
        >
          {CUBE_FACES.map((f) => (
            <button
              key={f.preset}
              type="button"
              onClick={() => onSelectView(f.preset)}
              title={`Snap to ${f.label} view`}
              style={{ transform: f.transform, backfaceVisibility: "hidden" }}
              className="absolute inset-0 flex items-center justify-center rounded-[3px] border border-slate-500/80 bg-slate-800/90 font-mono text-[10px] font-semibold tracking-wider text-slate-200 shadow-inner transition-colors hover:border-sky-400 hover:bg-sky-600/85 hover:text-white"
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-950/90 p-0.5 font-mono text-[10px] shadow-lg backdrop-blur">
        <select aria-label="Standard view" value="" onChange={e=>{if(e.target.value)onSelectView(e.target.value as StandardViewPreset);}} className="rounded bg-slate-900 text-slate-200"><option value="">View</option>{CUBE_FACES.map(f=><option key={f.preset} value={f.preset}>{f.label}</option>)}</select>
        <button type="button" onClick={() => onSelectView("iso")} title="Isometric view" className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-white">ISO</button>
        <button type="button" onClick={onFitView} title="Fit all geometry (F)" className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-white">FIT</button>
        <button ref={projBadgeRef} type="button" onClick={onToggleProjection} title="Toggle Perspective / Orthographic" className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300 hover:bg-sky-700 hover:text-white">PERSP</button>
      </div>
    </div>
  );
});
