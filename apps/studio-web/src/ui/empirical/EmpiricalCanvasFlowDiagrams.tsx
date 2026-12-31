import type { EmpiricalFieldMap, EmpiricalMethodId, EmpiricalResult } from "@g3d/core-contracts";
import type { ReactNode } from "react";

export type HotspotFn = (key: string, x: number, y: number, label: string, valText?: string) => ReactNode;

const n = (v: unknown, d = 0): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : d;
};

const fmtNum = (x: number, unit = "") =>
  `${Math.abs(x) >= 1e4 || (x !== 0 && Math.abs(x) < 1e-2) ? x.toExponential(2) : Number(x.toPrecision(4))}${unit ? " " + unit : ""}`;

function bandColor(res?: EmpiricalResult): string {
  if (!res) return "#38bdf8";
  if (res.band === "VERY_HIGH" || res.band === "HIGH" || res.domainStatus === "out_of_domain") return "#fb7185";
  if (res.band === "MEDIUM" || res.domainStatus === "review_required") return "#fbbf24";
  return "#34d399";
}

export function renderFlowMethodSvg(
  method: Extract<EmpiricalMethodId, "fit" | "aiv_t27" | "fip_t26" | "cavitation" | "transient">,
  v: EmpiricalFieldMap,
  res: EmpiricalResult | undefined,
  hot: HotspotFn
): ReactNode {
  const strokeMain = bandColor(res);
  const unitLen = v.units === "US" ? "in" : "m";
  const unitSpan = v.units === "US" ? "ft" : "m";

  if (method === "fit") {
    const od = n(v.od_m, 0.168);
    const t = n(v.wall_m, 0.007);
    const wallPx = Math.max(3, Math.min(18, (t / Math.max(1e-4, od)) * 120));
    const sup = String(res?.values.support ?? v.support ?? "medium");
    const stdLof = typeof res?.values.standard_lof === "number" ? res.values.standard_lof : null;
    const fillFrac = stdLof !== null ? Math.min(1, stdLof / 1.5) : 0;

    return (
      <g>
        <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
          EI Table 2.2 Pipe Span Elevation · Support: {sup.toUpperCase()}
        </text>
        {/* Pipe wall top & bottom */}
        <rect x="65" y="74" width="430" height="72" rx="2" fill="#0f172a" stroke={strokeMain} strokeWidth="2.2" />
        <rect x="65" y={74 + wallPx} width="430" height={72 - 2 * wallPx} fill="#1e293b" opacity="0.85" />
        <line x1="50" y1="110" x2="510" y2="110" stroke="#475569" strokeDasharray="6 4" strokeWidth="1.2" />
        {/* Flow arrows */}
        <path d="M135 110 H210 l-10 -6 m10 6 l-10 6 M330 110 H405 l-10 -6 m10 6 l-10 6" stroke="#38bdf8" strokeWidth="2" fill="none" />
        {/* Twin span supports */}
        {[95, 465].map((sx) => (
          <g key={sx}>
            <polygon points={`${sx - 12},164 ${sx + 12},164 ${sx},146`} fill="#334155" stroke={strokeMain} strokeWidth="1.5" />
            <line x1={sx - 18} y1="165" x2={sx + 18} y2="165" stroke="#64748b" strokeWidth="2" />
          </g>
        ))}
        {/* LOF gauge bar */}
        <rect x="95" y="218" width="370" height="12" rx="3" fill="#0f172a" stroke="#334155" />
        <rect x="95" y="218" width={Math.max(4, 370 * fillFrac)} height="12" rx="3" fill={strokeMain} />
        <text x="95" y="213" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
          rho*v2={typeof res?.values.rho_v2_pa === "number" ? fmtNum(res.values.rho_v2_pa, "Pa") : "--"} vs Fv={typeof res?.values.fv_pa === "number" ? fmtNum(res.values.fv_pa, "Pa") : "--"}
        </text>
        {hot("od_m", 46, 54, "OD", fmtNum(od, unitLen))}
        {hot("wall_m", 205, 54, "Wall t", fmtNum(t, unitLen))}
        {hot("phase", 390, 54, "Phase", String(v.phase ?? "gas"))}
        {hot("span_m", 222, 185, "Span L", v.span_m ? fmtNum(n(v.span_m), unitSpan) : sup)}
        {hot("mass_flow_kg_s", 46, 185, "Mass/Vel", v.mass_flow_kg_s ? fmtNum(n(v.mass_flow_kg_s), "kg/s") : fmtNum(n(v.velocity_m_s), "m/s"))}
        {hot("density_kg_m3", 385, 185, "rho", fmtNum(n(v.density_kg_m3), ""))}
      </g>
    );
  }

  if (method === "aiv_t27") {
    const pwl = typeof res?.values.source_pwl_db === "number" ? res.values.source_pwl_db : n(v.point_pwl_db, 0);
    const choked = res?.values.ideal_nozzle === "choked";
    return (
      <g>
        <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
          AIV Valve Noise Generation &amp; Welded T2.7 Mainline Header ({String(res?.values.ideal_nozzle ?? "unassessed")})
        </text>
        {/* Upstream / Valve / Downstream header */}
        <rect x="42" y="88" width="128" height="46" fill="#0f172a" stroke="#64748b" strokeWidth="1.8" />
        <polygon points="170,86 218,111 170,136" fill="#1e293b" stroke={choked ? "#fb7185" : "#38bdf8"} strokeWidth="2" />
        <polygon points="266,86 218,111 266,136" fill="#1e293b" stroke={choked ? "#fb7185" : "#38bdf8"} strokeWidth="2" />
        <rect x="266" y="78" width="252" height="66" fill="#0f172a" stroke={strokeMain} strokeWidth="2.2" />
        {/* Branch connection on downstream header */}
        <rect x="372" y="34" width="44" height="44" fill="#0f172a" stroke={strokeMain} strokeWidth="2" />
        {/* Acoustic wave fronts downstream */}
        {[290, 315, 340].map((cx, i) => (
          <path key={cx} d={`M${cx} ${86 + i * 3} Q${cx + 12} 111 ${cx} ${136 - i * 3}`} fill="none" stroke={strokeMain} strokeWidth="1.6" strokeDasharray="3 2" opacity={0.9 - i * 0.2} />
        ))}
        <text x="280" y="236" textAnchor="middle" fill={strokeMain} fontSize="11" fontFamily="monospace">
          P_WL = {pwl > 0 ? pwl.toFixed(1) : "--"} dB · T2.7 D/t = {typeof res?.values.t27_d_over_t === "number" ? res.values.t27_d_over_t.toFixed(1) : "--"}
        </text>
        {hot("up_pa", 34, 62, "P1", fmtNum(n(v.up_pa) / 1e5, "bar"))}
        {hot("down_pa", 240, 178, "P2", fmtNum(n(v.down_pa) / 1e5, "bar"))}
        {hot("mass_kg_s", 34, 178, "Mass W", fmtNum(n(v.mass_kg_s), "kg/s"))}
        {hot("main_od_mm", 418, 178, "Main OD", `${n(v.main_od_mm)} mm`)}
        {hot("branch_od_mm", 424, 54, "Br OD", `${n(v.branch_od_mm)} mm`)}
      </g>
    );
  }

  if (method === "fip_t26") {
    const lockIn = typeof res?.values.frequency_ratio === "number" && res.values.frequency_ratio >= 1;
    return (
      <g>
        <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
          EI T2.6 Closed Sidebranch Shear Layer (fe) vs Quarter-Wave Mode (fa)
        </text>
        {/* Mainline horizontal */}
        <rect x="44" y="152" width="472" height="58" fill="#0f172a" stroke="#64748b" strokeWidth="2" />
        {/* Closed dead-leg stub vertical */}
        <rect x="242" y="48" width="76" height="104" fill="#0f172a" stroke={strokeMain} strokeWidth="2.2" />
        <line x1="236" y1="48" x2="324" y2="48" stroke="#f8fafc" strokeWidth="3.5" />
        {/* Quarter-wave standing pressure wave inside dead-leg */}
        <path d="M262 150 Q300 98 280 50" fill="none" stroke={lockIn ? "#fb7185" : "#34d399"} strokeWidth="2.4" strokeDasharray="5 3" />
        {/* Shear eddies at branch mouth */}
        <circle cx="264" cy="152" r="5" fill="none" stroke="#38bdf8" strokeWidth="1.6" />
        <circle cx="282" cy="150" r="6" fill="none" stroke="#38bdf8" strokeWidth="1.6" />
        <circle cx="300" cy="152" r="5" fill="none" stroke="#38bdf8" strokeWidth="1.6" />
        <path d="M84 181 H208 l-10 -6 m10 6 l-10 6 M345 181 H465 l-10 -6 m10 6 l-10 6" stroke="#38bdf8" strokeWidth="2" fill="none" />
        {hot("length_m", 332, 92, "Stub L", `${n(v.length_m)} m`)}
        {hot("diameter_m", 98, 92, "Branch ID", `${(n(v.diameter_m) * 1000).toFixed(1)} mm`)}
        {hot("main_id_m", 52, 232, "Main ID", `${(n(v.main_id_m) * 1000).toFixed(1)} mm`)}
        {hot("velocity_m_s", 342, 232, "Flow U", `${n(v.velocity_m_s)} m/s`)}
      </g>
    );
  }

  if (method === "cavitation") {
    const p1 = n(v.p_up_abs_pa, 1);
    const pv = n(v.p_vapor_pa, 0);
    const pLoc = v.p_local_abs_pa !== "" && v.p_local_abs_pa !== undefined ? n(v.p_local_abs_pa) : null;
    const p2 = n(v.p_down_abs_pa, 0);
    const pMax = Math.max(p1, pv, pLoc ?? 0, p2, 1);
    const yBase = 200;
    const barH = (p: number) => Math.max(4, (p / pMax) * 126);
    const pvY = yBase - barH(pv);
    const cols = [
      { key: "p_up_abs_pa", x: 105, val: p1, name: "P1 Up" },
      { key: "p_vapor_pa", x: 225, val: pv, name: "Pv Vapor" },
      { key: "p_local_abs_pa", x: 345, val: pLoc, name: "P_vc Local" },
      { key: "p_down_abs_pa", x: 465, val: p2, name: "P2 Down" },
    ];
    return (
      <g>
        <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
          IEC 60534-7 Absolute Pressure Stations · {String(res?.values.physical_regime ?? "ASSESSING")}
        </text>
        <line x1="52" y1={yBase} x2="515" y2={yBase} stroke="#475569" strokeWidth="1.5" />
        <line x1="52" y1={pvY} x2="515" y2={pvY} stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="6 4" />
        <text x="54" y={pvY - 5} fill="#38bdf8" fontSize="9.5" fontFamily="monospace">Pv Threshold</text>
        {cols.map((c, idx) => {
          const h = c.val !== null ? barH(c.val) : 34;
          const subSat = c.val !== null && idx >= 2 && c.val < pv;
          const fill = idx === 1 ? "#0284c7" : subSat ? "#be123c" : "#334155";
          return (
            <g key={c.key}>
              <rect
                x={c.x - 28}
                y={yBase - h}
                width="56"
                height={h}
                rx="3"
                fill={c.val !== null ? fill : "none"}
                stroke={subSat ? "#fb7185" : "#64748b"}
                strokeDasharray={c.val === null ? "4 3" : undefined}
              />
              <text x={c.x} y={yBase - h - 6} textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontFamily="monospace">
                {c.val !== null ? fmtNum(c.val / 1e3, "kPa") : "unknown"}
              </text>
              {hot(c.key, c.x - 36, 224, c.name)}
            </g>
          );
        })}
      </g>
    );
  }

  // transient
  const jDp = typeof res?.values.joukowsky_dp_pa === "number" ? res.values.joukowsky_dp_pa : 0;
  return (
    <g>
      <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
        Surge / Water Hammer · Mode: {String(v.event ?? "reservoir_ramp")} · Joukowsky dP = {fmtNum(jDp / 1e3, "kPa")}
      </text>
      <rect x="44" y="64" width="76" height="114" rx="5" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
      <path d="M52 86 H112 M52 94 H112" stroke="#38bdf8" strokeWidth="1.5" opacity="0.6" />
      <text x="82" y="138" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">Reservoir</text>
      <rect x="120" y="102" width="328" height="38" fill="#0f172a" stroke={strokeMain} strokeWidth="2.2" />
      <path d="M165 121 H385 l-10 -6 m10 6 l-10 6" stroke="#a78bfa" strokeWidth="2" fill="none" />
      <path d="M385 113 H220 l10 -5 m-10 5 l10 5" stroke="#fb7185" strokeWidth="1.6" strokeDasharray="4 3" fill="none" />
      <polygon points="448,96 474,121 448,146" fill="#1e293b" stroke={strokeMain} strokeWidth="2" />
      <polygon points="500,96 474,121 500,146" fill="#1e293b" stroke={strokeMain} strokeWidth="2" />
      <text x="474" y="84" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontFamily="monospace">Valve</text>
      {hot("reach_m", 170, 82, "Reach L", `${n(v.reach_m)} m`)}
      {hot("wave_speed_m_s", 315, 82, "Wave c", `${n(v.wave_speed_m_s)} m/s`)}
      {hot("delta_velocity_m_s", 140, 178, "dV", `${n(v.delta_velocity_m_s)} m/s`)}
      {hot("ramp_s", 315, 178, "Ramp", `${n(v.ramp_s)} s`)}
      {hot("initial_p_abs_pa", 140, 224, "P0 abs", fmtNum(n(v.initial_p_abs_pa) / 1e5, "bar"))}
    </g>
  );
}
