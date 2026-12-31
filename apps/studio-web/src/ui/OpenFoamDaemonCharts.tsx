import {
  computeSignalPsd,
  type OpenFoamForcePoint,
  type OpenFoamProbePoint,
  type OpenFoamResidualPoint,
  type OpenFoamVtkSlicePayload,
} from "@g3d/core-contracts";
import { useEffect, useMemo, useRef, useState } from "react";

export function ResidualConvergenceSvg({ points }: { points: OpenFoamResidualPoint[] }) {
  if (points.length < 2) {
    return (
      <div className="flex h-40 items-center justify-center rounded border border-slate-800 bg-slate-950 font-mono text-[10px] text-slate-500">
        Waiting for OpenFOAM solver residuals...
      </div>
    );
  }
  const w = 440, h = 165, padL = 42, padR = 12, padT = 14, padB = 22;
  const pw = w - padL - padR, ph = h - padT - padB;
  const tMin = points[0].timeStep;
  const tMax = Math.max(tMin + 1, points[points.length - 1].timeStep);
  const logMin = -6, logMax = 0;

  const sx = (t: number) => padL + ((t - tMin) / (tMax - tMin)) * pw;
  const sy = (val: number) => {
    const lv = Math.max(logMin, Math.min(logMax, Math.log10(Math.max(1e-12, val))));
    return padT + ph - ((lv - logMin) / (logMax - logMin)) * ph;
  };

  const makePath = (getter: (p: OpenFoamResidualPoint) => number | undefined) => {
    let d = "";
    for (const p of points) {
      const v = getter(p);
      if (v === undefined || v <= 0) continue;
      d += `${d ? "L" : "M"}${sx(p.timeStep).toFixed(1)},${sy(v).toFixed(1)} `;
    }
    return d;
  };

  const series: Array<{ label: string; color: string; path: string }> = [
    { label: "p", color: "#f43f5e", path: makePath((p) => p.p) },
    { label: "Ux", color: "#38bdf8", path: makePath((p) => p.ux) },
    { label: "Uy", color: "#10b981", path: makePath((p) => p.uy) },
    { label: "k", color: "#f59e0b", path: makePath((p) => p.k) },
    { label: "ω/ε", color: "#a855f7", path: makePath((p) => p.omega ?? p.epsilon) },
    { label: "T", color: "#fb923c", path: makePath((p) => p.t) },
    { label: "α_w", color: "#2dd4bf", path: makePath((p) => p.alphaWater) },
    { label: "h/e", color: "#e879f9", path: makePath((p) => p.enthalpy) },
  ].filter((s) => s.path.length > 0);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[-6, -4, -2, 0].map((exp) => {
        const y = padT + ph - ((exp - logMin) / (logMax - logMin)) * ph;
        return (
          <g key={exp}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">1e{exp}</text>
          </g>
        );
      })}
      {/* 1e-4 target convergence reference line */}
      <line x1={padL} y1={sy(1e-4)} x2={w - padR} y2={sy(1e-4)} stroke="#334155" strokeDasharray="3 3" strokeWidth="1" />
      {series.map((s) => (
        <path key={s.label} d={s.path} fill="none" stroke={s.color} strokeWidth="1.6" />
      ))}
      <text x={padL} y={10} fill="#94a3b8" fontSize="8" fontFamily="monospace">
        Live Residuals (log10): {series.map((s) => s.label).join(" · ")}
      </text>
      <text x={padL} y={h - 5} fill="#94a3b8" fontSize="8" fontFamily="monospace">Iter {tMin}</text>
      <text x={w - padR} y={h - 5} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">Iter {tMax}</text>
    </svg>
  );
}

export function ForceCoeffsConvergenceSvg({ points }: { points: OpenFoamForcePoint[] }) {
  if (points.length < 2) return null;
  const w = 440, h = 115, padL = 42, padR = 12, padT = 14, padB = 20;
  const pw = w - padL - padR, ph = h - padT - padB;
  const tMin = points[0].timeStep;
  const tMax = Math.max(tMin + 1, points[points.length - 1].timeStep);
  const vals = points.flatMap((p) => [p.cd, p.cl]);
  const yMin = Math.min(-0.2, ...vals) - 0.1;
  const yMax = Math.max(0.5, ...vals) + 0.15;

  const sx = (t: number) => padL + ((t - tMin) / (tMax - tMin)) * pw;
  const sy = (v: number) => padT + ph - ((v - yMin) / Math.max(1e-6, yMax - yMin)) * ph;

  const cdPath = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.timeStep).toFixed(1)},${sy(p.cd).toFixed(1)}`).join(" ");
  const clPath = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.timeStep).toFixed(1)},${sy(p.cl).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      <line x1={padL} y1={sy(0)} x2={w - padR} y2={sy(0)} stroke="#1e293b" strokeWidth="1" />
      <path d={cdPath} fill="none" stroke="#f43f5e" strokeWidth="1.8" />
      <path d={clPath} fill="none" stroke="#38bdf8" strokeWidth="1.5" />
      <text x={padL} y={10} fill="#cbd5e1" fontSize="8" fontFamily="monospace">
        Force Coeffs: Cd = {last.cd.toFixed(3)} (red) · Cl = {last.cl.toFixed(3)} (blue)
      </text>
      <text x={w - padR} y={h - 5} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">Iter {last.timeStep}</text>
    </svg>
  );
}

export function ProbePressurePsdSvg({
  probes,
  targetFreqHz,
}: {
  probes: OpenFoamProbePoint[];
  targetFreqHz?: number;
}) {
  const [requested, choose] = useState(0);
  const count = probes[0]?.pressuresPa?.length ?? (probes[0]?.probe1Pa === undefined ? 1 : 2);
  const channel = requested < count ? requested : 0;
  const spec = useMemo(
    () => computeSignalPsd(probes.map(p => ({timeS:p.timeS,value:p.pressuresPa?.[channel] ?? (channel===0?p.probe0Pa:p.probe1Pa!)}))),
    [probes,channel]
  );
  const unit=probes[0]?.rawUnit??"Pa";
  const field=probes[0]?.field??"p";
  const selector=<label>{field} · {unit} · {probes[0]?.identity}
    <select aria-label="Pressure channel" value={channel} onChange={e=>choose(+e.target.value)}>
      {Array.from({length:count},(_,i)=><option key={i} value={i}>Probe {i} · {probes[0]?.locationsM?.[i]?.join(", ") ?? "column only"}</option>)}
    </select></label>;
  if(probes[0]?.iteration||probes.length<6||spec.freqsHz.length<2)
    return <div>{selector}<p>Latest {probes.at(-1)?.pressuresPa?.[channel]} {unit} · {probes[0]?.iteration?"steady iterations":"waiting for samples"}</p></div>;

  const w = 440, h = 115, padL = 42, padR = 12, padT = 16, padB = 20;
  const pw = w - padL - padR, ph = h - padT - padB;
  const fMax = Math.max(10, spec.freqsHz[spec.freqsHz.length - 1]);
  const aMax = Math.max(1e-6, ...spec.amplitudes);
  const sx = (f: number) => padL + (f / fMax) * pw;
  const sy = (a: number) => padT + ph - (a / aMax) * ph;

  return (
    <div>
      {selector}
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      <line x1={padL} y1={padT + ph} x2={w - padR} y2={padT + ph} stroke="#1e293b" strokeWidth="1" />
      {targetFreqHz && targetFreqHz > 0 && targetFreqHz <= fMax && (
        <line x1={sx(targetFreqHz)} y1={padT} x2={sx(targetFreqHz)} y2={padT + ph} stroke="#f59e0b" strokeDasharray="3 3" strokeWidth="1.3" />
      )}
      {spec.freqsHz.map((f, i) => {
        const x = sx(f);
        const y = sy(spec.amplitudes[i]);
        return <line key={i} x1={x} y1={padT + ph} x2={x} y2={y} stroke="#38bdf8" strokeWidth="2.2" />;
      })}
      <text x={padL} y={11} fill="#cbd5e1" fontSize="8" fontFamily="monospace">
        Resampled diagnostic FFT (not force PSD): f_peak={spec.dominantFreqHz.toFixed(1)} Hz · p'_rms={spec.acRmsValue.toPrecision(4)} {unit}{targetFreqHz ? ` · Target f1=${targetFreqHz.toFixed(1)} Hz` : ""}
      </text>
      <text x={padL} y={h - 5} fill="#94a3b8" fontSize="8" fontFamily="monospace">0 Hz</text>
      <text x={w - padR} y={h - 5} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">{fMax.toFixed(0)} Hz</text>
    </svg>
    </div>
  );
}

function turboRgb(x: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, x));
  const r = Math.max(0, Math.min(1, 0.1357 + 4.6154 * t - 42.6603 * t * t + 132.1311 * t * t * t - 152.9424 * t ** 4 + 59.2864 * t ** 5));
  const g = Math.max(0, Math.min(1, 0.0914 + 2.1942 * t + 4.843 * t * t - 14.185 * t * t * t + 4.2773 * t ** 4 + 2.8296 * t ** 5));
  const b = Math.max(0, Math.min(1, 0.1067 + 12.6419 * t - 60.582 * t * t + 110.3628 * t * t * t - 89.9031 * t ** 4 + 27.3482 * t ** 5));
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

export function VtkSlicePreviewCanvas({
  slice,
  field,
}: {
  slice: OpenFoamVtkSlicePayload;
  field: "velocity" | "pressure";
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cw = canvas.width, ch = canvas.height;
    ctx.fillStyle = "#020617";
    ctx.fillRect(0, 0, cw, ch);

    const [minX, minY] = slice.boundsMin;
    const [maxX, maxY] = slice.boundsMax;
    const spanX = Math.max(1e-6, maxX - minX);
    const spanY = Math.max(1e-6, maxY - minY);
    const pad = 10;
    const scale = Math.min((cw - 2 * pad) / spanX, (ch - 2 * pad) / spanY);
    const ox = (cw - spanX * scale) * 0.5;
    const oy = (ch - spanY * scale) * 0.5;

    const toPx = (x: number, y: number): [number, number] => [
      ox + (x - minX) * scale,
      ch - (oy + (y - minY) * scale),
    ];

    const uMax = Math.max(1e-4, slice.maxSpeedMs);
    const pSpan = Math.max(1e-4, slice.maxPressure - slice.minPressure);

    for (let t = 0; t < slice.triangleCount; t += 1) {
      const i0 = slice.indicesU32[t * 3];
      const i1 = slice.indicesU32[t * 3 + 1];
      const i2 = slice.indicesU32[t * 3 + 2];

      const [x0, y0] = toPx(slice.positionsF32[i0 * 3], slice.positionsF32[i0 * 3 + 1]);
      const [x1, y1] = toPx(slice.positionsF32[i1 * 3], slice.positionsF32[i1 * 3 + 1]);
      const [x2, y2] = toPx(slice.positionsF32[i2 * 3], slice.positionsF32[i2 * 3 + 1]);

      const avg =
        field === "velocity"
          ? ((slice.speedMsF32[i0] + slice.speedMsF32[i1] + slice.speedMsF32[i2]) / 3) / uMax
          : (((slice.pressureF32[i0] + slice.pressureF32[i1] + slice.pressureF32[i2]) / 3) - slice.minPressure) / pSpan;

      const [r, g, b] = turboRgb(avg);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.fill();
    }
  }, [slice, field]);

  return (
    <canvas
      ref={canvasRef}
      width={440}
      height={190}
      className="h-48 w-full rounded border border-slate-700 bg-slate-950"
    />
  );
}
