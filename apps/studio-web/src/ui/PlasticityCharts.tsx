import type { LoadStepPoint } from "@g3d/core-contracts";

export function HardeningCurveSvg({
  points,
  yieldMpa,
}: {
  points: Array<{ strain: number; stressMpa: number }>;
  yieldMpa: number;
}) {
  if (points.length < 2) return null;
  const w = 240, h = 148, padL = 36, padR = 10, padT = 12, padB = 22;
  const pw = w - padL - padR, ph = h - padT - padB;
  const maxEps = Math.max(0.01, points[points.length - 1].strain);
  const maxSig = Math.max(yieldMpa * 1.2, ...points.map((p) => p.stressMpa)) * 1.1;

  const sx = (e: number) => padL + (e / maxEps) * pw;
  const sy = (s: number) => padT + ph - (s / maxSig) * ph;
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.strain).toFixed(1)},${sy(p.stressMpa).toFixed(1)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-36 w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.5, 1].map((t) => {
        const y = padT + ph * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 4} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="monospace">
              {(maxSig * t).toFixed(0)}
            </text>
          </g>
        );
      })}
      <line x1={padL} y1={sy(yieldMpa)} x2={w - padR} y2={sy(yieldMpa)} stroke="#f59e0b" strokeDasharray="3 2" strokeWidth="1" />
      <path d={path} fill="none" stroke="#38bdf8" strokeWidth="2" />
      <text x={w * 0.54} y={h - 5} textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">
        True Stress σ (MPa) vs Total Strain ε
      </text>
    </svg>
  );
}

export function CollapseCurveSvg({
  curve,
  requiredMargin,
  hillFactor,
}: {
  curve: LoadStepPoint[];
  requiredMargin: number;
  hillFactor?: number;
}) {
  if (curve.length === 0) return null;
  const w = 440, h = 185, padL = 42, padR = 14, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const maxU = Math.max(1e-4, ...curve.map((p) => p.maxDispM * 1000)) * 1.1;
  const maxL = Math.max(requiredMargin, hillFactor ?? 0, ...curve.map((p) => p.loadFactor)) * 1.12;

  const sx = (uMm: number) => padL + (uMm / maxU) * pw;
  const sy = (lam: number) => padT + ph - (lam / maxL) * ph;

  const fullPts = [{ maxDispM: 0, loadFactor: 0 }, ...curve];
  const path = fullPts
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.maxDispM * 1000).toFixed(1)},${sy(p.loadFactor).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = padT + ph * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8.5" fontFamily="monospace">
              {(maxL * t).toFixed(2)}×
            </text>
          </g>
        );
      })}
      {/* ASME Required Collapse Margin */}
      <line x1={padL} y1={sy(requiredMargin)} x2={w - padR} y2={sy(requiredMargin)} stroke="#10b981" strokeDasharray="4 3" strokeWidth="1.3" />
      <text x={w - padR - 2} y={sy(requiredMargin) - 3} textAnchor="end" fill="#34d399" fontSize="8.5" fontFamily="monospace">
        ASME Required ({requiredMargin.toFixed(2)}×)
      </text>
      {/* Analytical Hill Limit Pressure Reference (if thick cylinder) */}
      {hillFactor !== undefined && hillFactor > 0 && (
        <>
          <line x1={padL} y1={sy(hillFactor)} x2={w - padR} y2={sy(hillFactor)} stroke="#f43f5e" strokeDasharray="3 2" strokeWidth="1.2" />
          <text x={padL + 4} y={sy(hillFactor) - 3} fill="#fb7185" fontSize="8.5" fontFamily="monospace">
            Hill Exact Limit ({hillFactor.toFixed(2)}×)
          </text>
        </>
      )}
      <path d={path} fill="none" stroke="#38bdf8" strokeWidth="2.2" />
      {curve.map((p) => (
        <circle
          key={p.stepIndex}
          cx={sx(p.maxDispM * 1000)}
          cy={sy(p.loadFactor)}
          r={2.8}
          fill={p.maxPeeq > 1e-5 ? "#f97316" : "#38bdf8"}
        />
      ))}
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="9" fontFamily="monospace">0 mm</text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="monospace">
        Load Factor λ vs Max Displacement (mm) — Orange: Plastic Yielding
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">{maxU.toFixed(2)} mm</text>
    </svg>
  );
}
