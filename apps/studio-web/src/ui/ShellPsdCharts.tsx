import type { CylinderShellModeEntry, PsdResponsePoint } from "@g3d/core-contracts";

export function StressPsdChart({ spectrum }: { spectrum: PsdResponsePoint[] }) {
  const w = 440, h = 185, padL = 44, padR = 14, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const fMin = spectrum[0]?.frequencyHz ?? 200;
  const fMax = spectrum[spectrum.length - 1]?.frequencyHz ?? 2600;

  // Log10 PSD display spanning 5 decades below peak so resonant spikes & broadband floor stay legible
  const maxPsd = Math.max(1e-6, ...spectrum.map((p) => p.stressPsdMpa2Hz));
  const logMax = Math.ceil(Math.log10(maxPsd));
  const logMin = logMax - 5;

  const sx = (f: number) => padL + ((f - fMin) / Math.max(1e-6, fMax - fMin)) * pw;
  const sy = (val: number) => {
    const lv = Math.log10(Math.max(Math.pow(10, logMin), val));
    return padT + ph - ((lv - logMin) / (logMax - logMin)) * ph;
  };

  const path = spectrum
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.frequencyHz).toFixed(1)},${sy(p.stressPsdMpa2Hz).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {/* Highlight 500-2500 Hz AIV band */}
      <rect
        x={sx(Math.max(fMin, 500))}
        y={padT}
        width={Math.max(0, sx(Math.min(fMax, 2500)) - sx(Math.max(fMin, 500)))}
        height={ph}
        fill="#f59e0b"
        fillOpacity="0.06"
      />
      {[0, 1, 2, 3, 4, 5].map((d) => {
        const exp = logMin + d;
        const y = padT + ph * (1 - d / 5);
        return (
          <g key={d}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8.5" fontFamily="monospace">
              1e{exp}
            </text>
          </g>
        );
      })}
      <path d={path} fill="none" stroke="#38bdf8" strokeWidth="1.9" />
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="9" fontFamily="monospace">{fMin.toFixed(0)} Hz</text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="monospace">
        Stress PSD S_σ(f) [MPa²/Hz, log10] — Shaded: 500–2500 Hz AIV Band
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">{fMax.toFixed(0)} Hz</text>
    </svg>
  );
}

export function ShellModesBarChart({ modes }: { modes: CylinderShellModeEntry[] }) {
  const shown = modes.slice(0, 12);
  const w = 440, h = 160, padL = 36, padR = 12, padT = 14, padB = 26;
  const pw = w - padL - padR, ph = h - padT - padB;
  const fMax = Math.max(2600, ...shown.map((m) => m.frequencyHz)) * 1.05;
  const barW = pw / Math.max(1, shown.length) - 4;
  const sy = (f: number) => padT + ph - (f / fMax) * ph;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {/* AIV critical excitation band 500-2500 Hz */}
      <rect x={padL} y={sy(2500)} width={pw} height={sy(500) - sy(2500)} fill="#f43f5e" fillOpacity="0.1" />
      <line x1={padL} y1={sy(500)} x2={w - padR} y2={sy(500)} stroke="#f59e0b" strokeDasharray="3 2" strokeWidth="1" />
      <line x1={padL} y1={sy(2500)} x2={w - padR} y2={sy(2500)} stroke="#f43f5e" strokeDasharray="3 2" strokeWidth="1" />
      <text x={w - padR - 2} y={sy(2500) + 9} textAnchor="end" fill="#fb7185" fontSize="8" fontFamily="monospace">2500 Hz AIV Top</text>
      <text x={w - padR - 2} y={sy(500) - 3} textAnchor="end" fill="#fbbf24" fontSize="8" fontFamily="monospace">500 Hz AIV Floor</text>

      {shown.map((m, idx) => {
        const x = padL + idx * (barW + 4) + 2;
        const y = sy(m.frequencyHz);
        return (
          <g key={`${m.circOrderN}_${m.axialOrderM}`}>
            <rect
              x={x}
              y={y}
              width={Math.max(6, barW)}
              height={Math.max(1, padT + ph - y)}
              fill={m.inAivBand ? "#f43f5e" : "#38bdf8"}
              rx="2"
            />
            <text x={x + barW * 0.5} y={h - 8} textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">
              n{m.circOrderN}m{m.axialOrderM}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
