import type { RadialContactProfilePoint } from "@g3d/core-contracts";

export function GasketPressureProfileSvg({
  profile,
  minSeatingMpa,
}: {
  profile: RadialContactProfilePoint[];
  minSeatingMpa: number;
}) {
  if (profile.length < 2) return null;
  const w = 440, h = 178, padL = 42, padR = 14, padT = 14, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const rMin = profile[0].radiusMm;
  const rMax = profile[profile.length - 1].radiusMm;
  const pMax = Math.max(minSeatingMpa * 1.3, ...profile.map((p) => p.contactPressureMpa)) * 1.12;

  const sx = (r: number) => padL + ((r - rMin) / Math.max(1e-3, rMax - rMin)) * pw;
  const sy = (p: number) => padT + ph - (Math.max(0, Math.min(pMax, p)) / pMax) * ph;

  const linePath = profile
    .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.radiusMm).toFixed(1)},${sy(p.contactPressureMpa).toFixed(1)}`)
    .join(" ");
  const fillPath = `${linePath} L${sx(rMax).toFixed(1)},${(padT + ph).toFixed(1)} L${sx(rMin).toFixed(1)},${(padT + ph).toFixed(1)} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = padT + ph * (1 - t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#1e293b" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="8.5" fontFamily="monospace">
              {(pMax * t).toFixed(0)}
            </text>
          </g>
        );
      })}
      <path d={fillPath} fill="#10b981" fillOpacity="0.16" />
      <line x1={padL} y1={sy(minSeatingMpa)} x2={w - padR} y2={sy(minSeatingMpa)} stroke="#f59e0b" strokeDasharray="4 3" strokeWidth="1.4" />
      <text x={w - padR - 2} y={sy(minSeatingMpa) - 3} textAnchor="end" fill="#fbbf24" fontSize="8.5" fontFamily="monospace">
        ASME Min Seating ({minSeatingMpa} MPa)
      </text>
      <path d={linePath} fill="none" stroke="#10b981" strokeWidth="2.2" />
      {profile.map((p) => (
        <circle
          key={p.radiusMm}
          cx={sx(p.radiusMm)}
          cy={sy(p.contactPressureMpa)}
          r={3}
          fill={p.contactPressureMpa < minSeatingMpa ? "#f43f5e" : "#10b981"}
        />
      ))}
      <text x={padL} y={h - 6} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">Bore {rMin.toFixed(0)} mm</text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
        Raised-Face Gasket Contact Pressure (MPa) vs Radius
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">RF {rMax.toFixed(0)} mm</text>
    </svg>
  );
}

export function CoulombConeSvg({
  normalKn,
  frictionKn,
  breakawayKn,
  stateLabel,
}: {
  normalKn: number;
  frictionKn: number;
  breakawayKn: number;
  stateLabel: "STICK" | "SLIDING" | "LIFT_OFF";
}) {
  const w = 440, h = 148, padL = 48, padR = 16, padT = 16, padB = 24;
  const pw = w - padL - padR, ph = h - padT - padB;
  const maxN = Math.max(20, normalKn * 1.25);
  const maxF = Math.max(10, breakawayKn * 1.35, frictionKn * 1.25);

  const sx = (n: number) => padL + (Math.max(0, n) / maxN) * pw;
  const sy = (f: number) => padT + ph - (Math.max(0, f) / maxF) * ph;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded border border-slate-800 bg-slate-950">
      <line x1={padL} y1={padT + ph} x2={w - padR} y2={padT + ph} stroke="#334155" strokeWidth="1" />
      <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke="#334155" strokeWidth="1" />
      {/* Coulomb friction cone boundary Ft = mu * Fn */}
      <polygon
        points={`${padL},${padT + ph} ${sx(normalKn).toFixed(1)},${sy(breakawayKn).toFixed(1)} ${sx(normalKn).toFixed(1)},${padT + ph}`}
        fill="#38bdf8"
        fillOpacity="0.14"
      />
      <line x1={padL} y1={padT + ph} x2={sx(normalKn)} y2={sy(breakawayKn)} stroke="#38bdf8" strokeDasharray="4 2" strokeWidth="1.5" />
      <circle
        cx={sx(normalKn)}
        cy={sy(frictionKn)}
        r={5}
        fill={stateLabel === "LIFT_OFF" ? "#f43f5e" : stateLabel === "SLIDING" ? "#f59e0b" : "#10b981"}
        stroke="#fff"
        strokeWidth="1.2"
      />
      <text x={sx(normalKn) - 8} y={Math.max(padT + 12, sy(frictionKn) - 8)} textAnchor="end" fill="#f8fafc" fontSize="9" fontFamily="monospace">
        {stateLabel} (N={normalKn.toFixed(1)} kN, Ft={frictionKn.toFixed(1)} kN)
      </text>
      <text x={w * 0.5} y={h - 6} textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
        Coulomb Friction Cone: Tangential Force Ft vs Normal Reaction N (kN)
      </text>
    </svg>
  );
}
