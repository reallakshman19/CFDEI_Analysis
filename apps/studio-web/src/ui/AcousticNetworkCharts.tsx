import type {
  AcousticNetworkSweepPoint,
  AcousticReachPeakForce,
  CompressorHarmonicOrder,
} from "@g3d/core-contracts";

export function BranchedPulsationSpectrumSvg({
  spectrum,
  compressorHarmonics,
}: {
  spectrum: AcousticNetworkSweepPoint[];
  compressorHarmonics?: CompressorHarmonicOrder[];
}) {
  if (spectrum.length < 2) return null;
  const w = 440, h = 180, padL = 40, padR = 12, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const fMin = spectrum[0].frequencyHz;
  const fMax = spectrum[spectrum.length - 1].frequencyHz;
  const yMax = Math.max(4, ...spectrum.map((p) => Math.max(p.maxPulsationPct, p.api618LimitPct))) * 1.1;

  const sx = (f: number) => padL + ((f - fMin) / Math.max(1e-6, fMax - fMin)) * pw;
  const sy = (pct: number) => padT + ph - (Math.min(yMax, Math.max(0, pct)) / yMax) * ph;

  const pulsPath = spectrum
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.frequencyHz).toFixed(1)},${sy(p.maxPulsationPct).toFixed(1)}`)
    .join(" ");
  const limPath = spectrum
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.frequencyHz).toFixed(1)},${sy(p.api618LimitPct).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = padT + ph * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8.5" fontFamily="monospace">
              {(yMax * t).toFixed(1)}%
            </text>
          </g>
        );
      })}
      {/* Vertical markers for compressor operating harmonics (1x..6x RPM) */}
      {(compressorHarmonics ?? []).map((hOrd) => {
        if (hOrd.frequencyHz < fMin || hOrd.frequencyHz > fMax || hOrd.amplitudeM3s < 1e-5) return null;
        const x = sx(hOrd.frequencyHz);
        return (
          <g key={hOrd.order}>
            <line x1={x} y1={padT} x2={x} y2={padT + ph} stroke="#a855f7" strokeOpacity="0.45" strokeDasharray="2 2" strokeWidth="1" />
            <text x={x + 2} y={padT + 9} fill="#c084fc" fontSize="7.5" fontFamily="monospace">{hOrd.order}x</text>
          </g>
        );
      })}
      <path d={limPath} fill="none" stroke="#f59e0b" strokeDasharray="4 3" strokeWidth="1.4" />
      <path d={pulsPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">{fMin.toFixed(0)} Hz</text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
        Branched Network Max Pulsation (% Line P) vs screening threshold
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">{fMax.toFixed(0)} Hz</text>
    </svg>
  );
}

export function CompressorHarmonicsBarSvg({ harmonics }: { harmonics: CompressorHarmonicOrder[] }) {
  if (harmonics.length === 0) return null;
  const w = 440, h = 132, padL = 38, padR = 12, padT = 14, padB = 22;
  const pw = w - padL - padR, ph = h - padT - padB;
  const maxQ = Math.max(1e-4, ...harmonics.map((o) => o.amplitudeM3s)) * 1.15;
  const barW = pw / harmonics.length - 6;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {harmonics.map((o, i) => {
        const x = padL + i * (barW + 6) + 3;
        const bh = (o.amplitudeM3s / maxQ) * ph;
        const y = padT + ph - bh;
        return (
          <g key={o.order}>
            <rect x={x} y={y} width={Math.max(8, barW)} height={Math.max(1, bh)} fill="#a855f7" rx="2" />
            <text x={x + barW * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">
              {o.order}x ({o.frequencyHz.toFixed(0)}Hz)
            </text>
          </g>
        );
      })}
      <text x={padL} y={10} fill="#c084fc" fontSize="8" fontFamily="monospace">
        Multi-Throw Reciprocating Cylinder Harmonic Flow |Q_n| (max {(maxQ * 1000).toFixed(1)} L/s)
      </text>
    </svg>
  );
}

export function ReachShakingForcesBarSvg({ reaches }: { reaches: AcousticReachPeakForce[] }) {
  if (reaches.length === 0) return null;
  const maxF = Math.max(10, ...reaches.map((r) => r.peakForceN));
  return (
    <div className="space-y-1 rounded border border-slate-800 bg-slate-950/80 p-2 font-mono text-[10px]">
      <div className="font-semibold text-amber-300">Peak 3D Unbalanced Acoustic Shaking Forces by Pipe Reach</div>
      {reaches.map((r) => (
        <div key={r.pipeId} className="flex items-center gap-2">
          <span className="w-20 truncate text-slate-300">{r.pipeId}</span>
          <div className="h-2.5 flex-1 overflow-hidden rounded bg-slate-800">
            <div className="h-full bg-rose-500" style={{ width: `${Math.min(100, (r.peakForceN / maxF) * 100)}%` }} />
          </div>
          <span className="w-28 text-right text-slate-200">{r.peakForceN.toFixed(0)} N @ {r.peakFrequencyHz.toFixed(0)}Hz</span>
        </div>
      ))}
    </div>
  );
}
