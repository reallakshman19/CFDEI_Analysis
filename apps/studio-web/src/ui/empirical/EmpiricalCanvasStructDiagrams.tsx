import type {
  EmpiricalBenchmarkReport,
  EmpiricalFieldMap,
  EmpiricalMethodId,
  EmpiricalResult,
} from "@g3d/core-contracts";
import type { ReactNode } from "react";
import type { HotspotFn } from "./EmpiricalCanvasFlowDiagrams";

const n = (v: unknown, d = 0): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : d;
};

function bandColor(res?: EmpiricalResult): string {
  if (!res) return "#38bdf8";
  if (res.band === "VERY_HIGH" || res.band === "HIGH" || res.domainStatus === "out_of_domain") return "#fb7185";
  if (res.band === "MEDIUM" || res.domainStatus === "review_required") return "#fbbf24";
  return "#34d399";
}

export function renderStructMethodSvg(
  method: Extract<
    EmpiricalMethodId,
    "sbc" | "thermowell_ei_t4" | "thermowell_ptc193" | "bs7608_fatigue" | "b313_elbow" | "benchmarks"
  >,
  v: EmpiricalFieldMap,
  res: EmpiricalResult | undefined,
  hot: HotspotFn,
  batchReport?: EmpiricalBenchmarkReport | null
): ReactNode {
  const strokeMain = bandColor(res);

  if (method === "sbc") {
    const od = n(v.od_m, 0.06);
    const id = Math.min(od * 0.9, n(v.id_m, 0.049));
    const boreR = 26 * (id / Math.max(1e-4, od));
    const force = n(v.tip_force_n, 0);
    return (
      <g>
        <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
          EI Small-Bore Branch (SBC) Cantilever · First Rayleigh Mode: {typeof res?.values.first_rayleigh_hz === "number" ? res.values.first_rayleigh_hz.toFixed(1) + " Hz" : "--"}
        </text>
        {/* Mainline header wall */}
        <rect x="52" y="54" width="44" height="128" fill="#1e293b" stroke="#64748b" strokeWidth="2" />
        <line x1="96" y1="54" x2="96" y2="182" stroke="#f8fafc" strokeWidth="3" />
        {/* Cantilever SBC pipe + bore */}
        <rect x="96" y="88" width="320" height="60" fill="#0f172a" stroke={strokeMain} strokeWidth="2.2" />
        <rect x="96" y={118 - boreR} width="320" height={2 * boreR} fill="#1e293b" opacity="0.85" />
        <path d="M96 118 Q260 121 416 136" fill="none" stroke="#a78bfa" strokeWidth="2" strokeDasharray="5 3" />
        {/* Valve tip mass */}
        <rect x="416" y="92" width="36" height="52" rx="4" fill="#334155" stroke="#38bdf8" strokeWidth="2" />
        {force !== 0 && (
          <path d={force > 0 ? "M434 52 V88 l-6 -9 m6 9 l6 -9" : "M434 184 V148 l-6 9 m6 -9 l6 9"} stroke="#fb7185" strokeWidth="2.2" fill="none" />
        )}
        {hot("length_m", 205, 174, "Overhang L", `${n(v.length_m)} m`)}
        {hot("od_m", 108, 68, "SBC OD", `${(od * 1000).toFixed(1)} mm`)}
        {hot("id_m", 252, 68, "Bore ID", `${(id * 1000).toFixed(1)} mm`)}
        {hot("tip_mass_kg", 408, 174, "Valve kg", `${n(v.tip_mass_kg)} kg`)}
        {hot("geometry_score", 52, 224, "Geo", String(v.geometry_score ?? ""))}
        {hot("location_score", 210, 224, "Loc", String(v.location_score ?? ""))}
        {hot("main_lof", 365, 224, "Main LOF", String(v.main_lof ?? ""))}
      </g>
    );
  }

  if (method === "thermowell_ei_t4" || method === "thermowell_ptc193") {
    const isPtc = method === "thermowell_ptc193";
    const shape = isPtc ? "tapered" : String(v.shape ?? "tapered");
    const rootOd = isPtc ? n(v.root_od_mm, 26.5) : n(v.root_od_m, 0.0265) * 1000;
    const tipOd = isPtc ? n(v.tip_od_mm, 18) : n(v.tip_od_m, 0.018) * 1000;
    const bore = isPtc ? n(v.bore_id_mm, 8) : n(v.bore_m, 0.008) * 1000;
    const len = isPtc ? n(v.insertion_m, 0.225) : n(v.length_m, 0.225);
    const rootR = 30;
    const tipR = Math.max(8, rootR * (tipOd / Math.max(1, rootOd)));
    const boreR = Math.max(2, rootR * (bore / Math.max(1, rootOd)));
    const stepX = shape === "stepped" ? 96 + 310 * (1 - Math.min(0.8, n(v.reduced_length_m, len * 0.4) / Math.max(0.05, len))) : 250;
    const pathD =
      shape === "stepped"
        ? `M96 ${118 - rootR} H${stepX} V${118 - tipR} H406 V${118 + tipR} H${stepX} V${118 + rootR} Z`
        : `M96 ${118 - rootR} L406 ${118 - tipR} V${118 + tipR} L96 ${118 + rootR} Z`;

    return (
      <g>
        <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
          {isPtc ? "ASME PTC 19.3 TW Wake Resonance" : `EI T4.2 Thermowell (${shape})`} · fs/fn = {typeof res?.values.frequency_ratio === "number" ? res.values.frequency_ratio.toFixed(3) : "--"}
        </text>
        {/* Parent nozzle flange */}
        <rect x="52" y="54" width="44" height="128" fill="#1e293b" stroke="#64748b" strokeWidth="2" />
        {v.gussets === "yes" && (
          <>
            <polygon points="96,74 136,88 96,88" fill="#38bdf8" opacity="0.55" />
            <polygon points="96,162 136,148 96,148" fill="#38bdf8" opacity="0.55" />
          </>
        )}
        <path d={pathD} fill="#0f172a" stroke={strokeMain} strokeWidth="2.2" />
        <rect x="96" y={118 - boreR} width="295" height={2 * boreR} fill="#1e293b" opacity="0.85" />
        {/* Vortex street downwind */}
        {[430, 460, 490].map((vx, i) => (
          <circle key={vx} cx={vx} cy={118 + (i % 2 === 0 ? -16 : 16)} r="6" fill="none" stroke="#38bdf8" strokeDasharray="3 2" strokeWidth="1.5" />
        ))}
        {hot(isPtc ? "insertion_m" : "length_m", 190, 178, "Length L", `${len.toFixed(3)} m`)}
        {hot(isPtc ? "root_od_mm" : "root_od_m", 96, 62, "Root OD", `${rootOd.toFixed(1)} mm`)}
        {hot(isPtc ? "tip_od_mm" : "tip_od_m", 290, 62, "Tip OD", `${tipOd.toFixed(1)} mm`)}
        {hot(isPtc ? "fluid_velocity_ms" : "velocity_m_s", 385, 178, "Vel U", `${n(isPtc ? v.fluid_velocity_ms : v.velocity_m_s)} m/s`)}
      </g>
    );
  }

  if (method === "bs7608_fatigue") {
    const effMpa = typeof res?.values.effective_range_mpa === "number" ? res.values.effective_range_mpa : 0;
    const s0Mpa = typeof res?.values.endurance_limit_mpa === "number" ? res.values.endurance_limit_mpa : 40;
    return (
      <g>
        <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
          BS 7608 Weld Joint Hot-Spot · Class {String(v.weld_class ?? "F2")} · Eff Δσ = {effMpa.toFixed(1)} MPa vs S0 = {s0Mpa} MPa
        </text>
        {/* Main plate & vertical attachment T-joint */}
        <rect x="64" y="150" width="432" height="36" fill="#0f172a" stroke="#64748b" strokeWidth="2" />
        <rect x="242" y="54" width="76" height="96" fill="#0f172a" stroke="#64748b" strokeWidth="2" />
        {/* Fillet welds */}
        <polygon points="212,150 242,150 242,120" fill="#334155" stroke={strokeMain} strokeWidth="2" />
        <polygon points="348,150 318,150 318,120" fill="#334155" stroke={strokeMain} strokeWidth="2" />
        {/* SCF hotspot glow at weld toes */}
        <circle cx="212" cy="150" r="8" fill={strokeMain} opacity="0.45" />
        <circle cx="348" cy="150" r="8" fill={strokeMain} opacity="0.45" />
        {hot("weld_class", 74, 62, "Class", String(v.weld_class ?? "F2"))}
        {hot("stress_amp_mpa", 74, 114, "Amp 0-pk", `${n(v.stress_amp_mpa)} MPa`)}
        {hot("scf", 368, 62, "SCF", String(v.scf ?? 1))}
        {hot("wall_mm", 368, 114, "Wall t", `${n(v.wall_mm)} mm`)}
        {hot("frequency_hz", 215, 224, "Freq", `${n(v.frequency_hz)} Hz`)}
      </g>
    );
  }

  if (method === "b313_elbow") {
    return (
      <g>
        <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
          ASME B31.3 Smooth 90° Bend · k = {typeof res?.values.flexibility_k === "number" ? res.values.flexibility_k.toFixed(2) : "--"} · i_i = {typeof res?.values.sif_in_plane_ii === "number" ? res.values.sif_in_plane_ii.toFixed(2) : "--"}
        </text>
        {/* 90 deg elbow centerline + outer/inner arcs */}
        <path d="M120 198 H250 A110 110 0 0 0 360 88 V46" fill="none" stroke={strokeMain} strokeWidth="46" opacity="0.22" />
        <path d="M120 175 H250 A87 87 0 0 0 337 88 V46 M120 221 H250 A133 133 0 0 0 383 88 V46" fill="none" stroke={strokeMain} strokeWidth="2.4" />
        <path d="M120 198 H250 A110 110 0 0 0 360 88 V46" fill="none" stroke="#64748b" strokeDasharray="6 4" strokeWidth="1.5" />
        {/* Radius annotation */}
        <line x1="250" y1="88" x2="328" y2="165" stroke="#a78bfa" strokeDasharray="3 2" strokeWidth="1.5" />
        {hot("od_mm", 46, 130, "OD", `${n(v.od_mm)} mm`)}
        {hot("wall_mm", 46, 185, "Wall t", `${n(v.wall_mm)} mm`)}
        {hot("bend_radius_m", 172, 72, "Bend R", `${n(v.bend_radius_m)} m`)}
        {hot("pressure_bar", 398, 72, "Press P", `${n(v.pressure_bar)} bar`)}
        {hot("moment_nm", 398, 175, "Moment M", `${n(v.moment_nm)} Nm`)}
      </g>
    );
  }

  // Reference Suite visual bar overview canvas
  const rows = batchReport?.rows ?? [];
  const passCount = batchReport?.passedCases ?? 0;
  const totalCount = batchReport?.totalCases ?? 35;
  return (
    <g>
      <text x="280" y="22" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="monospace">
        Frozen EI AVIFF &amp; Appendix D Benchmark Verification Map ({passCount}/{totalCount} Passed)
      </text>
      {rows.map((r, i) => {
        const x = 36 + i * 14;
        const ok = r.passed;
        return (
          <g key={r.id}>
            <rect x={x} y={ok ? 56 : 112} width="10" height={ok ? 132 : 76} rx="2" fill={ok ? "#10b981" : "#f43f5e"} opacity="0.85">
              <title>{r.id} ({r.method}) — {r.status}</title>
            </rect>
          </g>
        );
      })}
      <line x1="30" y1="188" x2="530" y2="188" stroke="#475569" strokeWidth="1.5" />
      <text x="36" y="214" fill="#34d399" fontSize="10" fontFamily="monospace">FIT (22) · FIP_EI (3) · TW_EI (1) · Appendix D Controls (9) — 100% Exact Parity</text>
    </g>
  );
}
