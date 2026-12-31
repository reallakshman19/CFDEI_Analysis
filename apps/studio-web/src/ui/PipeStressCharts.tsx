import type { PipeElementStressResult } from "@g3d/core-contracts";

export function B313UtilizationChart({ elements }: { elements: PipeElementStressResult[] }) {
  if (elements.length === 0) return null;
  if(elements.some(e=>e.susRatio===null||e.expRatio===null||e.occRatio===null))return <p>Code utilization not evaluated.</p>;
  const rows=elements as Array<PipeElementStressResult&{susRatio:number;expRatio:number;occRatio:number}>;
  const maxR = Math.max(1.15, ...rows.flatMap((e) => [e.susRatio, e.expRatio, e.occRatio]));
  return (
    <div className="space-y-1.5 rounded border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-[10px]">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-amber-300">ASME B31.3 Stress Utilization (SUS / EXP / OCC)</span>
        <span className="text-slate-400">Limit = 100%</span>
      </div>
      {rows.map((e) => (
        <div key={e.elementId} className="space-y-0.5">
          <div className="flex justify-between text-slate-300">
            <span>{e.elementId} <span className="text-slate-500">({e.fittingKind}, i={e.sifIi.toFixed(2)})</span></span>
            <span>
              SUS <strong className={e.susRatio > 1 ? "text-rose-400" : "text-sky-300"}>{(e.susRatio * 100).toFixed(0)}%</strong> ·
              EXP <strong className={e.expRatio > 1 ? "text-rose-400" : "text-amber-300"}>{(e.expRatio * 100).toFixed(0)}%</strong> ·
              OCC <strong className={e.occRatio > 1 ? "text-rose-400" : "text-emerald-300"}>{(e.occRatio * 100).toFixed(0)}%</strong>
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[
              { r: e.susRatio, col: e.susRatio > 1 ? "bg-rose-500" : "bg-sky-500" },
              { r: e.expRatio, col: e.expRatio > 1 ? "bg-rose-500" : "bg-amber-500" },
              { r: e.occRatio, col: e.occRatio > 1 ? "bg-rose-500" : "bg-emerald-500" },
            ].map((b, idx) => (
              <div key={idx} className="h-1.5 overflow-hidden rounded bg-slate-800">
                <div className={`h-full ${b.col}`} style={{ width: `${Math.min(100, (b.r / maxR) * 100)}%` }} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ColdVsHotModesSvg({
  coldHz,
  hotHz,
}: {
  coldHz: number[];
  hotHz: number[];
}) {
  const count = Math.min(coldHz.length, hotHz.length, 4);
  if (count === 0) return null;
  const w = 440, h = 118, padL = 36, padR = 12, padT = 16, padB = 22;
  const pw = w - padL - padR, ph = h - padT - padB;
  const fMax = Math.max(10, ...coldHz.slice(0, count), ...hotHz.slice(0, count)) * 1.15;
  const grpW = pw / count;
  const barW = Math.min(28, grpW * 0.34);

  return (
    <svg role="img" aria-label="Cold and hot pipe modal frequencies" viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      <line x1={padL} y1={padT + ph} x2={w - padR} y2={padT + ph} stroke="#1e293b" strokeWidth="1" />
      <text x={padL} y={11} fill="#94a3b8" fontSize="8" fontFamily="monospace">
        Active-Support Modal Shift: SUS / OPE — both use the entered fluid density [Hz]
      </text>
      {Array.from({ length: count }, (_, i) => {
        const cx = padL + (i + 0.5) * grpW;
        const hCold = (coldHz[i] / fMax) * ph;
        const hHot = (hotHz[i] / fMax) * ph;
        return (
          <g key={i}>
            <rect x={cx - barW - 2} y={padT + ph - hCold} width={barW} height={Math.max(1, hCold)} fill="#38bdf8" rx="1.5" />
            <rect x={cx + 2} y={padT + ph - hHot} width={barW} height={Math.max(1, hHot)} fill="#f59e0b" rx="1.5" />
            <text data-testid={`cold-mode-${i+1}-hz`} x={cx - barW * 0.5 - 2} y={padT + ph - hCold - 2} textAnchor="middle" fill="#7dd3fc" fontSize="7.5" fontFamily="monospace">{coldHz[i].toFixed(3)}</text>
            <text data-testid={`hot-mode-${i+1}-hz`} x={cx + barW * 0.5 + 2} y={padT + ph - hHot - 2} textAnchor="middle" fill="#fcd34d" fontSize="7.5" fontFamily="monospace">{hotHz[i].toFixed(3)}</text>
            <text x={cx} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">Mode {i + 1}</text>
          </g>
        );
      })}
    </svg>
  );
}
