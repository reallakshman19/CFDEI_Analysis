import {
  stressPaToDisplay,
  tempCToDisplay,
  getUnitLabels,
  type AsmeMaterialGrade,
  type EngineeringUnitSystem,
} from "@g3d/core-contracts";

export function AsmeTempDeratingSvg({
  grade,
  evalTempC,
  unitSystem,
}: {
  grade: AsmeMaterialGrade;
  evalTempC: number;
  unitSystem: EngineeringUnitSystem;
}) {
  const rows = grade.rows;
  if (rows.length < 2) return null;
  const labels = getUnitLabels(unitSystem);
  const w = 440, h = 162, padL = 42, padR = 14, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const tMin = rows[0].tempC;
  const tMax = rows[rows.length - 1].tempC;
  const maxS = Math.max(...rows.map((r) => stressPaToDisplay(r.syMpa * 1e6, unitSystem))) * 1.15;

  const sx = (t: number) => padL + ((Math.max(tMin, Math.min(tMax, t)) - tMin) / Math.max(1, tMax - tMin)) * pw;
  const sy = (sMpa: number) => padT + ph - (stressPaToDisplay(sMpa * 1e6, unitSystem) / Math.max(1, maxS)) * ph;

  const syPath = rows.map((r, i) => `${i === 0 ? "M" : "L"}${sx(r.tempC).toFixed(1)},${sy(r.syMpa).toFixed(1)}`).join(" ");
  const shPath = rows.map((r, i) => `${i === 0 ? "M" : "L"}${sx(r.tempC).toFixed(1)},${sy(r.b313AllowMpa).toFixed(1)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const y = padT + ph * (1 - f);
        return (
          <g key={f}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8.5" fontFamily="monospace">
              {(maxS * f).toFixed(0)}
            </text>
          </g>
        );
      })}
      <path d={syPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
      <path d={shPath} fill="none" stroke="#10b981" strokeWidth="2" />
      <line x1={sx(evalTempC)} y1={padT} x2={sx(evalTempC)} y2={padT + ph} stroke="#f59e0b" strokeDasharray="3 2" strokeWidth="1.5" />
      <text x={padL} y={10} fill="#cbd5e1" fontSize="8" fontFamily="monospace">
        ASME II-D Thermal Derating ({labels.stress}): Yield S_y(T) [blue] · B31.3 Allow S_h(T) [green]
      </text>
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">{tempCToDisplay(tMin, unitSystem).toFixed(0)} {labels.temperature}</text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#fbbf24" fontSize="8.5" fontFamily="monospace">
        Design T = {tempCToDisplay(evalTempC, unitSystem).toFixed(0)} {labels.temperature}
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">{tempCToDisplay(tMax, unitSystem).toFixed(0)} {labels.temperature}</text>
    </svg>
  );
}
