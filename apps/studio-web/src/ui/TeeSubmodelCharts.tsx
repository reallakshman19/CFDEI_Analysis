import type {
  Iec60534SpectrumResult,
  TeeAivPolarFatigueAngle,
  TeeAivPsdFreqPoint,
  TeeWeldHotspotAngle,
} from "@g3d/core-contracts";

export function PolarWeldHotspotSvg({ points }: { points: TeeWeldHotspotAngle[] }) {
  const cx = 115, cy = 110, rMax = 80;
  const peak = Math.max(1, ...points.map((p) => Math.max(p.headerHotspotMpa, p.branchHotspotMpa)));

  const toPoly = (getter: (p: TeeWeldHotspotAngle) => number) =>
    points
      .map((p) => {
        const rad = (p.angleDeg * Math.PI) / 180;
        const r = (getter(p) / peak) * rMax;
        return `${(cx + r * Math.cos(rad)).toFixed(1)},${(cy - r * Math.sin(rad)).toFixed(1)}`;
      })
      .join(" ");

  return (
    <svg viewBox="0 0 230 220" className="h-52 w-full rounded border border-slate-800 bg-slate-950">
      {[0.33, 0.66, 1.0].map((f) => (
        <circle key={f} cx={cx} cy={cy} r={rMax * f} fill="none" stroke="#1e293b" strokeWidth="1" />
      ))}
      <line x1={cx - rMax - 6} y1={cy} x2={cx + rMax + 6} y2={cy} stroke="#334155" strokeWidth="1" />
      <line x1={cx} y1={cy - rMax - 6} x2={cx} y2={cy + rMax + 6} stroke="#334155" strokeWidth="1" />
      <polygon points={toPoly((p) => p.headerHotspotMpa)} fill="#f43f5e" fillOpacity="0.22" stroke="#f43f5e" strokeWidth="2" />
      <polygon points={toPoly((p) => p.branchHotspotMpa)} fill="#38bdf8" fillOpacity="0.16" stroke="#38bdf8" strokeWidth="1.6" />
      <text x={cx + rMax + 8} y={cy + 3} fill="#94a3b8" fontSize="8" fontFamily="monospace">0° Saddle</text>
      <text x={cx} y={cy - rMax - 10} textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">90° Crotch</text>
      <text x={10} y={210} fill="#f43f5e" fontSize="8.5" fontFamily="monospace">■ Header IIW HS</text>
      <text x={120} y={210} fill="#38bdf8" fontSize="8.5" fontFamily="monospace">■ Branch IIW HS</text>
    </svg>
  );
}

export function IecOneThirdOctaveChart({ spec }: { spec: Iec60534SpectrumResult }) {
  const w = 440, h = 152, padL = 36, padR = 12, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const maxDb = Math.max(150, Math.ceil(Math.max(...spec.bands.map((b) => b.bandPwlDb)) / 10) * 10);
  const minDb = Math.max(90, maxDb - 50);
  const barW = pw / Math.max(1, spec.bands.length) - 3;
  const sy = (db: number) => padT + ph - (Math.max(0, Math.min(1, (db - minDb) / (maxDb - minDb))) * ph);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.5, 1].map((t) => {
        const y = padT + ph * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 4} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8.5" fontFamily="monospace">
              {(minDb + t * (maxDb - minDb)).toFixed(0)}
            </text>
          </g>
        );
      })}
      {spec.bands.map((b, idx) => {
        const x = padL + idx * (barW + 3) + 1.5;
        const y = sy(b.bandPwlDb);
        const inAiv = b.centerFreqHz >= 500 && b.centerFreqHz <= 2500;
        return (
          <g key={b.centerFreqHz}>
            <rect x={x} y={y} width={Math.max(4, barW)} height={Math.max(1, padT + ph - y)} fill={inAiv ? "#f43f5e" : "#38bdf8"} rx="1.5" />
            {idx % 2 === 0 && (
              <text x={x + barW * 0.5} y={h - 7} textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">
                {b.centerFreqHz >= 1000 ? `${(b.centerFreqHz / 1000).toFixed(1)}k` : b.centerFreqHz}
              </text>
            )}
          </g>
        );
      })}
      <text x={w - padR} y={11} textAnchor="end" fill="#fbbf24" fontSize="8" fontFamily="monospace">
        IEC 60534-8-3 Regime {spec.regime} · Total {spec.totalInternalPwlDb.toFixed(1)} dB · fp={spec.peakFrequencyHz.toFixed(0)} Hz
      </text>
    </svg>
  );
}

export function PolarAivRmsSvg({ points }: { points: TeeAivPolarFatigueAngle[] }) {
  const cx = 115, cy = 105, rMax = 74;
  const peak = Math.max(0.1, ...points.map((p) => Math.max(p.headerHotspotRmsMpa, p.branchHotspotRmsMpa)));
  const toPoly = (getter: (p: TeeAivPolarFatigueAngle) => number) =>
    points
      .map((p) => {
        const rad = (p.angleDeg * Math.PI) / 180;
        const r = (getter(p) / peak) * rMax;
        return `${(cx + r * Math.cos(rad)).toFixed(1)},${(cy - r * Math.sin(rad)).toFixed(1)}`;
      })
      .join(" ");

  return (
    <svg viewBox="0 0 230 210" className="h-44 w-full rounded border border-slate-800 bg-slate-950">
      {[0.33, 0.66, 1.0].map((f) => (
        <circle key={f} cx={cx} cy={cy} r={rMax * f} fill="none" stroke="#1e293b" strokeWidth="1" />
      ))}
      <line x1={cx - rMax - 6} y1={cy} x2={cx + rMax + 6} y2={cy} stroke="#334155" strokeWidth="1" />
      <line x1={cx} y1={cy - rMax - 6} x2={cx} y2={cy + rMax + 6} stroke="#334155" strokeWidth="1" />
      <polygon points={toPoly((p) => p.headerHotspotRmsMpa)} fill="#f43f5e" fillOpacity="0.25" stroke="#f43f5e" strokeWidth="1.9" />
      <polygon points={toPoly((p) => p.branchHotspotRmsMpa)} fill="#38bdf8" fillOpacity="0.18" stroke="#38bdf8" strokeWidth="1.5" />
      <text x={cx + rMax + 6} y={cy + 3} fill="#94a3b8" fontSize="7.5" fontFamily="monospace">0°</text>
      <text x={cx} y={cy - rMax - 8} textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">90° Crotch</text>
      <text x={10} y={202} fill="#f43f5e" fontSize="8" fontFamily="monospace">■ Header 1σ RMS</text>
      <text x={122} y={202} fill="#38bdf8" fontSize="8" fontFamily="monospace">■ Branch 1σ RMS</text>
    </svg>
  );
}

export function AivTensorPsdChart({ curve }: { curve: TeeAivPsdFreqPoint[] }) {
  if (curve.length < 2) return null;
  const w = 230, h = 176, padL = 34, padR = 8, padT = 12, padB = 22;
  const pw = w - padL - padR, ph = h - padT - padB;
  const fMin = curve[0].frequencyHz;
  const fMax = curve[curve.length - 1].frequencyHz;
  const maxS = Math.max(1e-6, ...curve.map((p) => p.governingHotspotPsdMpa2Hz));
  const logMax = Math.ceil(Math.log10(maxS));
  const logMin = logMax - 5;

  const sx = (f: number) => padL + ((f - fMin) / Math.max(1e-6, fMax - fMin)) * pw;
  const sy = (s: number) => padT + ph - ((Math.log10(Math.max(Math.pow(10, logMin), s)) - logMin) / 5) * ph;
  const path = curve.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.frequencyHz).toFixed(1)},${sy(p.governingHotspotPsdMpa2Hz).toFixed(1)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full rounded border border-slate-800 bg-slate-950">
      {[0, 2.5, 5].map((d) => {
        const y = padT + ph * (1 - d / 5);
        return (
          <g key={d}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 4} y={y + 3} textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="monospace">1e{(logMin + d).toFixed(0)}</text>
          </g>
        );
      })}
      <path d={path} fill="none" stroke="#fb7185" strokeWidth="1.7" />
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="7.5" fontFamily="monospace">{fMin.toFixed(0)}Hz</text>
      <text x={w * 0.54} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">Preumont S_EQV (MPa²/Hz)</text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="7.5" fontFamily="monospace">{fMax.toFixed(0)}Hz</text>
    </svg>
  );
}
