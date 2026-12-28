import type {
  AcousticFreqPoint,
  ModalTransientPoint,
  WaterHammerTimePoint,
} from "@g3d/core-contracts";

export function AcousticPulsationChart({ spectrum }: { spectrum: AcousticFreqPoint[] }) {
  const w = 440, h = 180, padL = 40, padR = 12, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const fMin = spectrum[0]?.frequencyHz ?? 1;
  const fMax = spectrum[spectrum.length - 1]?.frequencyHz ?? 100;
  const yMax = Math.max(4, ...spectrum.map((p) => Math.max(p.maxPulsationPctLine, p.api618LimitPct))) * 1.1;

  const sx = (f: number) => padL + ((f - fMin) / Math.max(1e-6, fMax - fMin)) * pw;
  const sy = (pct: number) => padT + ph - (Math.min(yMax, Math.max(0, pct)) / yMax) * ph;

  const pulsPath = spectrum
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.frequencyHz).toFixed(1)},${sy(p.maxPulsationPctLine).toFixed(1)}`)
    .join(" ");
  const limitPath = spectrum
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.frequencyHz).toFixed(1)},${sy(p.api618LimitPct).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = padT + ph * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="9" fontFamily="monospace">
              {(yMax * t).toFixed(1)}%
            </text>
          </g>
        );
      })}
      <path d={limitPath} fill="none" stroke="#f59e0b" strokeWidth="1.4" strokeDasharray="4 3" />
      <path d={pulsPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="9" fontFamily="monospace">{fMin.toFixed(0)} Hz</text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="monospace">
        Peak-to-Peak Pulsation (% Line P) vs API 618 Limit
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">{fMax.toFixed(0)} Hz</text>
    </svg>
  );
}

export function WaterHammerChart({
  history,
  joukowskyTotalBar,
  transient,
}: {
  history: WaterHammerTimePoint[];
  joukowskyTotalBar: number;
  transient?: ModalTransientPoint[];
}) {
  const w = 440, h = 180, padL = 42, padR = 12, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const tMax = Math.max(0.05, history[history.length - 1]?.timeS ?? 1);
  const pMaxBar = Math.max(joukowskyTotalBar, ...history.map((p) => p.valvePressurePa / 1e5)) * 1.1;

  const sx = (t: number) => padL + (t / tMax) * pw;
  const sy = (bar: number) => padT + ph - (Math.max(0, Math.min(pMaxBar, bar)) / pMaxBar) * ph;

  const valvePath = history
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.timeS).toFixed(1)},${sy(p.valvePressurePa / 1e5).toFixed(1)}`)
    .join(" ");
  const midPath = history
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.timeS).toFixed(1)},${sy(p.midpointPressurePa / 1e5).toFixed(1)}`)
    .join(" ");

  let dispPath = "";
  if (transient && transient.length > 1) {
    const maxU = Math.max(1e-6, ...transient.map((p) => Math.abs(p.displacementM)));
    const midY = padT + ph * 0.5;
    dispPath = transient
      .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.timeS).toFixed(1)},${(midY - (p.displacementM / maxU) * (ph * 0.35)).toFixed(1)}`)
      .join(" ");
  }

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = padT + ph * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="9" fontFamily="monospace">
              {(pMaxBar * t).toFixed(0)}
            </text>
          </g>
        );
      })}
      <line x1={padL} y1={sy(joukowskyTotalBar)} x2={w - padR} y2={sy(joukowskyTotalBar)} stroke="#f43f5e" strokeWidth="1.2" strokeDasharray="4 3" />
      <text x={w - padR - 2} y={sy(joukowskyTotalBar) - 3} textAnchor="end" fill="#fb7185" fontSize="8.5" fontFamily="monospace">
        Joukowsky ({joukowskyTotalBar.toFixed(1)} bar)
      </text>
      <path d={midPath} fill="none" stroke="#64748b" strokeWidth="1.2" />
      {dispPath && <path d={dispPath} fill="none" stroke="#10b981" strokeWidth="1.3" strokeOpacity="0.8" />}
      <path d={valvePath} fill="none" stroke="#38bdf8" strokeWidth="2" />
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="9" fontFamily="monospace">0 s</text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="monospace">
        Time (s) — Valve Pressure (bar, blue) &amp; Pipe Response (green)
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">{tMax.toFixed(2)} s</text>
    </svg>
  );
}
