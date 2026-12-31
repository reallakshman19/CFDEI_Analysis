import type { EmpiricalSeries } from "@g3d/core-contracts";

export function EmpiricalSvgChart({ series }: { series?: EmpiricalSeries }) {
  if (!series || series.x.length < 2 || series.x.length !== series.y.length) return null;

  const w = 520;
  const h = 180;
  const padL = 52;
  const padR = 18;
  const padT = 20;
  const padB = 26;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  const xMin = Math.min(...series.x);
  const xMax = Math.max(...series.x);
  const allY = series.thresholdY !== undefined ? [...series.y, series.thresholdY] : series.y;
  let yMin = Math.min(...allY);
  let yMax = Math.max(...allY);
  if (Math.abs(yMax - yMin) < 1e-9) {
    yMin -= 1;
    yMax += 1;
  } else {
    const pad = (yMax - yMin) * 0.08;
    yMin -= pad;
    yMax += pad;
  }

  const sx = (xv: number) => padL + ((xv - xMin) / Math.max(1e-12, xMax - xMin)) * pw;
  const sy = (yv: number) => padT + ph - ((yv - yMin) / Math.max(1e-12, yMax - yMin)) * ph;

  const path = series.x
    .map((xv, i) => `${i === 0 ? "M" : "L"}${sx(xv).toFixed(1)},${sy(series.y[i]).toFixed(1)}`)
    .join(" ");

  return (
    <div className="mt-3 rounded border border-slate-800 bg-slate-950/90 p-2">
      <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-300">
        <span>{series.label}</span>
        {series.thresholdLabel && series.thresholdY !== undefined && (
          <span className="font-mono text-[10px] text-rose-400">
            Limit ({series.thresholdLabel}): {series.thresholdY.toPrecision(4)}
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + ph * (1 - t);
          const v = yMin + (yMax - yMin) * t;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth={1} />
              <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize={9} fontFamily="monospace">
                {Math.abs(v) >= 1000 || (Math.abs(v) > 0 && Math.abs(v) < 0.01) ? v.toExponential(1) : v.toFixed(2)}
              </text>
            </g>
          );
        })}
        <path d={path} fill="none" stroke="#a78bfa" strokeWidth={2} />
        {series.thresholdY !== undefined && (
          <line
            x1={padL}
            y1={sy(series.thresholdY)}
            x2={w - padR}
            y2={sy(series.thresholdY)}
            stroke="#fb7185"
            strokeWidth={1.25}
            strokeDasharray="4 3"
          />
        )}
        <text x={padL} y={h - 6} fill="#64748b" fontSize={9} fontFamily="monospace">
          {series.xLabel ?? "X"}: {xMin.toPrecision(3)}
        </text>
        <text x={w - padR} y={h - 6} textAnchor="end" fill="#64748b" fontSize={9} fontFamily="monospace">
          {xMax.toPrecision(4)}
        </text>
      </svg>
    </div>
  );
}
