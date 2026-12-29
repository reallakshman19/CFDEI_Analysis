import type { SurgeNodeEnvelope, SurgeTimeSample } from "@g3d/core-contracts";

export function SurgeEnvelopeHistorySvg({ history,vaporGaugePa }: { history: SurgeTimeSample[];vaporGaugePa:number }) {
  if (history.length < 2) return null;
  const w = 440, h = 180, padL = 42, padR = 14, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const tMax = Math.max(0.1, history[history.length - 1].timeS);
  const pMax = Math.max(5, ...history.map((s) => s.maxNetworkPressurePa / 1e5)) * 1.1;
  const pMin = Math.min(vaporGaugePa/1e5-.1, ...history.map((s) => s.minNetworkPressurePa / 1e5));

  const sx = (t: number) => padL + (t / tMax) * pw;
  const sy = (bar: number) => padT + ph - ((bar - pMin) / Math.max(1e-3, pMax - pMin)) * ph;

  const maxPath = history.map((s, i) => `${i === 0 ? "M" : "L"}${sx(s.timeS).toFixed(1)},${sy(s.maxNetworkPressurePa / 1e5).toFixed(1)}`).join(" ");
  const minPath = history.map((s, i) => `${i === 0 ? "M" : "L"}${sx(s.timeS).toFixed(1)},${sy(s.minNetworkPressurePa / 1e5).toFixed(1)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const val = pMin + t * (pMax - pMin);
        const y = padT + ph * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8.5" fontFamily="monospace">{val.toFixed(1)}</text>
          </g>
        );
      })}
      {/* Vapor cavitation floor ~ -1.0 bar gauge */}
      <line x1={padL} y1={sy(vaporGaugePa/1e5)} x2={w - padR} y2={sy(vaporGaugePa/1e5)} stroke="#f43f5e" strokeDasharray="3 3" strokeWidth="1" />
      <path d={maxPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
      <path d={minPath} fill="none" stroke="#f59e0b" strokeWidth="1.6" />
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">0 s</text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
        Network Pressure Envelope (bar g): Max (blue) &amp; Min (amber)
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">{tMax.toFixed(2)} s</text>
    </svg>
  );
}

export function VaporCavityAndPumpSvg({ history }: { history: SurgeTimeSample[] }) {
  if (history.length < 2) return null;
  const w = 440, h = 122, padL = 42, padR = 14, padT = 14, padB = 22;
  const pw = w - padL - padR, ph = h - padT - padB;
  const tMax = Math.max(0.1, history[history.length - 1].timeS);
  const actualCav=Math.max(0,...history.map(s=>s.totalVaporCavityLiters));
  const maxCav=Math.max(.5,actualCav)*1.15;
  const rpmMin=Math.min(0,...history.map(s=>s.pumpSpeedRatio)),rpmMax=Math.max(1,...history.map(s=>s.pumpSpeedRatio));

  const sx = (t: number) => padL + (t / tMax) * pw;
  const syCav = (l: number) => padT + ph - (l / maxCav) * ph;
  const syRpm = (r: number) => padT+ph-(r-rpmMin)/(rpmMax-rpmMin)*ph;

  const cavPath = history.map((s, i) => `${i === 0 ? "M" : "L"}${sx(s.timeS).toFixed(1)},${syCav(s.totalVaporCavityLiters).toFixed(1)}`).join(" ");
  const rpmPath = history.map((s, i) => `${i === 0 ? "M" : "L"}${sx(s.timeS).toFixed(1)},${syRpm(s.pumpSpeedRatio).toFixed(1)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      <line x1={padL} y1={padT + ph} x2={w - padR} y2={padT + ph} stroke="#1e293b" strokeWidth="1" />
      <line x1={padL} y1={syRpm(0)} x2={w-padR} y2={syRpm(0)} stroke="#10b981" strokeOpacity=".4" strokeDasharray="2 2"/>
      <path d={rpmPath} fill="none" stroke="#10b981" strokeDasharray="4 2" strokeWidth="1.4" />
      <path d={cavPath} fill="none" stroke="#f43f5e" strokeWidth="1.9" />
      <text x={padL} y={10} fill="#fb7185" fontSize="8" fontFamily="monospace">
        Cavity peak {actualCav.toFixed(2)} L · Signed pump ratio {rpmMin.toFixed(2)} to {rpmMax.toFixed(2)}
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">{tMax.toFixed(2)} s</text>
    </svg>
  );
}

export function BendThrustBars({ nodes }: { nodes: SurgeNodeEnvelope[] }) {
  const active = nodes.filter((n) => n.peakUnbalancedForceN > 100);
  if (active.length === 0) return null;
  const maxF = Math.max(100, ...active.map((n) => n.peakUnbalancedForceN));
  return (
    <div className="space-y-1 rounded border border-slate-800 bg-slate-950/80 p-2 font-mono text-[10px]">
      <div className="font-semibold text-amber-300">Peak pressure-traction diagnostics (not complete fitting loads)</div>
      {active.map((n) => (
        <div key={n.nodeId} className="flex items-center gap-2">
          <span className="w-20 truncate text-slate-300">{n.nodeId}</span>
          <div className="h-2.5 flex-1 overflow-hidden rounded bg-slate-800">
            <div className="h-full bg-amber-500" style={{ width: `${Math.min(100, (n.peakUnbalancedForceN / maxF) * 100)}%` }} />
          </div>
          <span className="w-24 text-right text-slate-200">{(n.peakUnbalancedForceN / 1000).toFixed(1)} kN</span>
        </div>
      ))}
    </div>
  );
}
