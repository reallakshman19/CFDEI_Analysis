import {
  mapScheduleToTwMount,
  supportSpanClass,
  type EitLineBenchmarkCase,
  type EitProjectData,
  type EmpiricalFieldMap,
  type EmpiricalMethodId,
  type FluidPhase,
  type PipingNetworkSpec,
  type PipingNodeKind,
  type PipingNodeSpec,
  type PipingSegmentSpec,
  type PipingSupportClass,
} from "@g3d/core-contracts";
import { computePipeSection } from "./pipeSchedules";

interface RawEitDoc {
  options?: { title?: string; version?: number };
  lines?: Array<Record<string, unknown>>;
  pipes?: Array<Record<string, unknown>>;
  streams?: Array<Record<string, unknown>>;
}

function parseJsonArr(val: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(val)) return val as Array<Record<string, unknown>>;
  if (typeof val === "string" && val.trim().startsWith("[")) {
    try {
      const p = JSON.parse(val);
      return Array.isArray(p) ? (p as Array<Record<string, unknown>>) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function optNum(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function mapEitSbcFitting(raw: string): string {
  const s = raw.toLowerCase();
  if (s.includes("short")) return "Short Contoured Body";
  if (s.includes("contoured")) return "Contoured Body";
  if (s.includes("forged")) return "Forged Reducing Tee";
  if (s.includes("welded")) return "Welded Tee";
  if (s.includes("weldolet")) return "Weldolet";
  if (s.includes("sockolet")) return "Sockolet";
  if (s.includes("threadolet")) return "Threadolet";
  if (s.includes("set-on")) return "Set-on";
  return "Weldolet";
}

function mapEitMountClass(sch: string): "160+" | "80-159" | "40-79" | "below40" {
  return mapScheduleToTwMount(sch);
}

export function parseEitProject(eitText: string, fallbackName = "EI Worked Examples"): EitProjectData {
  let raw: RawEitDoc;
  try {
    raw = JSON.parse(eitText) as RawEitDoc;
  } catch (err) {
    throw new Error(`Invalid .eit JSON format: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!Array.isArray(raw.lines) || !Array.isArray(raw.pipes) || !Array.isArray(raw.streams)) {
    throw new Error("Missing .eit lines, pipes, or streams collections.");
  }

  const pipeMap = new Map<number, Record<string, unknown>>();
  for (const p of raw.pipes) {
    const pi = optNum(p.pi);
    if (pi !== undefined) pipeMap.set(pi, p);
  }
  const streamMap = new Map<number, Record<string, unknown>>();
  for (const s of raw.streams) {
    const si = optNum(s.si);
    if (si !== undefined) streamMap.set(si, s);
  }

  const lines: EitLineBenchmarkCase[] = [];
  const nodes: PipingNodeSpec[] = [];
  const segments: PipingSegmentSpec[] = [];
  const pnidIndex = new Map<string, number>();
  let rackZ = 0;

  for (const r of raw.lines) {
    const rid = String(r.rid ?? lines.length + 1);
    const pnid = String(r.pnid ?? "Figure D-1");
    const label = String(r.lref ?? `Line ${rid}`);
    const desc = String(r.ldesc ?? "");
    const pipe = pipeMap.get(optNum(r.pi) ?? -1) ?? raw.pipes[0] ?? {};
    const stream = streamMap.get(optNum(r.si) ?? -1) ?? raw.streams[0] ?? {};

    const pipeNb = String(pipe.nb ?? "6''").replace(/''/g, '"');
    const pipeSch = String(pipe.sch ?? "STD");
    const odMm = optNum(pipe.od) ?? 168.3;
    const wallMm = optNum(pipe.wt) ?? 7.11;
    const sec = computePipeSection(odMm, wallMm);

    const rawPhase = String(stream.phase ?? "gas").toLowerCase();
    const phase: "gas" | "liquid" | "multiphase" =
      rawPhase === "liquid" ? "liquid" : rawPhase === "multiphase" ? "multiphase" : "gas";
    const pipingPhase: FluidPhase = phase === "multiphase" ? "two_phase" : phase;
    const massFlowKgHr = optNum(stream.mfr) ?? 0;
    const massFlowKgS = massFlowKgHr / 3600;
    const densityKgM3 = optNum(stream.rho) ?? (phase === "liquid" ? 998 : 18);
    const viscosityPaS = optNum(stream.dv) ?? 0;
    const pressureBar = optNum(stream.p) ?? 10;
    const tempC = optNum(stream.t) ?? 30;
    const speedOfSoundMs = optNum(stream.c) ?? (phase === "liquid" ? 1293 : 420);
    const molecularWeight = optNum(stream.mw) ?? 21.75;
    const gamma = optNum(stream.gamma) ?? 1.3;
    const vfFactor = optNum(stream.vf);
    const velocityMs = densityKgM3 > 0 ? massFlowKgS / (densityKgM3 * sec.flowAreaM2) : 0;

    const fitArr = parseJsonArr(r.fit_data);
    const fipArr = parseJsonArr(r.fip_data);
    const sbcArr = parseJsonArr(r.sbc_data);
    const aivArr = parseJsonArr(r.aiv_data);
    const thwArr = parseJsonArr(r.thw_data);
    const traArr = parseJsonArr(r.tra_data);
    const modules = String(r.modules ?? "").split(",").map((s) => s.trim()).filter(Boolean);

    const spanM = optNum(fitArr[0]?.span) ?? 8.0;
    let supportClass: PipingSupportClass = "medium";
    try {
      supportClass = supportSpanClass(odMm, spanM);
    } catch {
      supportClass = spanM <= 6 ? "stiff" : spanM <= 11 ? "medium_stiff" : "flexible";
    }

    const emp: Partial<Record<Exclude<EmpiricalMethodId, "benchmarks">, EmpiricalFieldMap>> = {};
    if (modules.includes("fit") || fitArr.length > 0) {
      emp.fit = {
        units: "SI",
        phase,
        od_m: Number((odMm * 0.001).toFixed(6)),
        wall_m: Number((wallMm * 0.001).toFixed(6)),
        id_m: Number((sec.idMm * 0.001).toFixed(6)),
        span_m: spanM,
        density_kg_m3: densityKgM3,
        ...(viscosityPaS > 0 ? { viscosity_pa_s: viscosityPaS } : phase === "gas" ? { viscosity_pa_s: 1.5e-5 } : {}),
        mass_flow_kg_s: massFlowKgS,
        flow_basis: "mass_flow",
      };
    }

    const fipBid = optNum(fipArr[0]?.bid);
    const fipLen = optNum(fipArr[0]?.len);
    if (fipBid !== undefined && fipLen !== undefined) {
      const mainIdM = Number((sec.idMm * 0.001).toFixed(6));
      const rawBrM = Number((fipBid * 0.001).toFixed(6));
      const brM = rawBrM > mainIdM && rawBrM - mainIdM < 0.0001 ? mainIdM : rawBrM;
      emp.fip_t26 = {
        density_kg_m3: densityKgM3,
        velocity_m_s: velocityMs,
        viscosity_pa_s: Math.max(1e-6, viscosityPaS || 1.5e-5),
        sound_m_s: speedOfSoundMs,
        main_id_m: mainIdM,
        diameter_m: brM,
        length_m: fipLen,
        end_correction_factor: 0.4,
      };
    }

    const aivUsp = optNum(aivArr[0]?.usp);
    const aivDsp = optNum(aivArr[0]?.dsp);
    if (aivUsp !== undefined && aivDsp !== undefined) {
      const aivMass = (optNum(aivArr[0]?.mfr) ?? massFlowKgHr) / 3600;
      const aivTempK = (optNum(aivArr[0]?.ust) ?? tempC) + 273.15;
      const lntDb = optNum(aivArr[0]?.lnt) ?? 0;
      emp.aiv_t27 = {
        pressure_basis: "absolute",
        up_pa: aivUsp * 1e5,
        down_pa: aivDsp * 1e5,
        mass_kg_s: aivMass,
        temperature_k: aivTempK,
        molar_mass_kg_kmol: molecularWeight,
        sonic_factor: "nonsonic",
        low_noise_trim_db: lntDb,
        gamma,
        main_od_mm: odMm,
        main_wall_mm: wallMm,
        branch_od_mm: Math.min(odMm, 168.3),
        weldolet: false,
        duplex: false,
      };
    }

    const sbc0 = sbcArr[0];
    if (sbc0 && (sbc0.ftype || sbc0.mod)) {
      const modParts = String(sbc0.mod ?? "").split("/").map(Number);
      const bdiStr = String(sbc0.bdi ?? "");
      const mDia = /2(?:\.0)?['"]|\bDN\s*50\b/i.test(bdiStr)
        ? "2.0 in (DN 50)"
        : /1\.5|\bDN\s*40\b/i.test(bdiStr)
          ? "1.5 in (DN 40)"
          : /0\.75|\bDN\s*20\b/i.test(bdiStr)
            ? "0.75 in (DN 20)"
            : /0\.5|\bDN\s*15\b/i.test(bdiStr)
              ? "0.5 in (DN 15)"
              : "1.0 in (DN 25)";
      const locStr = String(sbc0.loc ?? "").toLowerCase();
      const loc = locStr.includes("mid") ? "Mid Span" : locStr.includes("bend") ? "Bend" : locStr.includes("tee") ? "Tee" : "Valve";
      emp.sbc = {
        sbc_mode: "ei_matrix",
        fitting_type: mapEitSbcFitting(String(sbc0.ftype ?? "weldolet")),
        branch_length_band: "400 to < 600 mm",
        valve_count: String(sbc0.valves ?? "1").startsWith("2") ? "2 or more" : String(sbc0.valves ?? "1").startsWith("0") ? "0" : "1",
        parent_schedule_sbc: String(sbc0.msch ?? "80"),
        sbc_nominal_dia: mDia,
        location_on_parent: loc,
        main_lof: optNum(sbc0.mlof) ?? 1.0,
        geometry_score: Number.isFinite(modParts[0]) ? modParts[0] : 0.66,
        location_score: Number.isFinite(modParts[1]) ? modParts[1] : 1.0,
      };
    }

    const thw0 = thwArr[0];
    if (thw0 && optNum(thw0.L) !== undefined && optNum(thw0.A) !== undefined) {
      emp.thermowell_ei_t4 = {
        shape: String(thw0.ttype ?? "tapered").toLowerCase() === "straight" ? "straight" : "tapered",
        length_m: (optNum(thw0.L) ?? 225) * 0.001,
        root_od_m: (optNum(thw0.A) ?? 26.5) * 0.001,
        tip_od_m: (optNum(thw0.B) ?? 18) * 0.001,
        bore_m: (optNum(thw0.d) ?? 8) * 0.001,
        parent_schedule: mapEitMountClass(pipeSch),
        gussets: "no",
        young_pa: optNum(thw0.E) ?? 207e9,
        solid_density: optNum(thw0.matRho) ?? 7850,
        density_kg_m3: densityKgM3,
        viscosity_pa_s: Math.max(1e-6, viscosityPaS || 1e-5),
        velocity_m_s: optNum(thw0.V) ?? velocityMs,
      };
    }

    const tra0 = traArr[0];
    const traUsp = optNum(tra0?.usp);
    const traDsp = optNum(tra0?.dsp);
    const traLvp = optNum(tra0?.lvp);
    if (tra0 && phase === "liquid" && traUsp !== undefined && traDsp !== undefined && traLvp !== undefined && traUsp * 1e5 > traLvp * 1e5) {
      emp.cavitation = {
        phase: "liquid",
        pressure_basis: "absolute",
        p_up_abs_pa: traUsp * 1e5,
        p_down_abs_pa: Math.min(traUsp, traDsp) * 1e5,
        p_vapor_pa: traLvp * 1e5,
        valve_fl: 0.72,
      };
    }

    lines.push({
      rid,
      pnid,
      label,
      desc,
      pipeNb,
      pipeSch,
      odMm,
      wallMm,
      spanM,
      streamDesc: String(stream.desc ?? label),
      phase,
      massFlowKgHr,
      massFlowKgS,
      densityKgM3,
      viscosityPaS,
      velocityMs,
      pressureBar,
      tempC,
      speedOfSoundMs,
      molecularWeight,
      gamma,
      vfFactor,
      modules,
      refFit: optNum(r.fit),
      refFip: optNum(r.fip),
      refSbc: optNum(r.sbc),
      refAiv: optNum(r.aiv),
      refPwlDb: optNum(r.pwl),
      refThw: optNum(r.thw),
      refTra: optNum(r.tra),
      refMex: optNum(r.mex),
      refMaxLof: optNum(r.maxLof),
      ...(tra0
        ? {
            traValveTag: tra0.itag ? String(tra0.itag) : undefined,
            traDeviceType: tra0.itype ? String(tra0.itype) : undefined,
            traUpstreamPBar: traUsp,
            traDownstreamPBar: traDsp,
            traVaporPBar: traLvp,
          }
        : {}),
      empiricalInputs: emp,
    });

    const hostSegId = `eit_s_${rid}`;
    if (!pnidIndex.has(pnid)) {
      if (pnidIndex.size > 0) rackZ += 2.5;
      pnidIndex.set(pnid, pnidIndex.size + 1);
    }
    const lineZ = Number(rackZ.toFixed(2));
    rackZ += 2.4;

    const startNodeId = `eit_n0_${rid}`;
    const endX = Number(Math.max(1, spanM).toFixed(3));
    const endKind: PipingNodeKind =
      aivUsp !== undefined ? "valve" : fipBid !== undefined ? "dead_leg" : sbc0 ? "sbc" : "elbow";
    const endNodeId = `eit_n_${rid}`;
    nodes.push({
      id: startNodeId,
      label: `L${rid} Start (${pnid})`,
      positionM: [0, 0.8, lineZ],
      kind: "anchor",
    });
    nodes.push({
      id: endNodeId,
      label: `L${rid}: ${label}`,
      positionM: [endX, 0.8, lineZ],
      kind: endKind,
      weldType: "unreinforced_stub",
      branchOdMm: odMm >= 219 ? 168.3 : odMm * 0.5,
      ...(fipBid !== undefined && fipLen !== undefined
        ? { deadLeg: { lengthM: fipLen, branchIdMm: fipBid, chamferedEntrance: false, hostSegmentId: hostSegId } }
        : {}),
      ...(aivUsp !== undefined && aivDsp !== undefined
        ? {
            acousticSource: {
              p1Pa: aivUsp * 1e5,
              p2Pa: aivDsp * 1e5,
              massFlowKgS: (optNum(aivArr[0]?.mfr) ?? massFlowKgHr) / 3600,
              tempK: (optNum(aivArr[0]?.ust) ?? tempC) + 273.15,
              molecularWeight,
              gamma,
              lowNoiseTrimDb: optNum(aivArr[0]?.lnt) ?? 0,
              hostSegmentId: hostSegId,
            },
          }
        : {}),
      ...(sbc0 && emp.sbc
        ? {
            sbc: {
              branchOdMm: 33.4,
              branchWallMm: 4.55,
              overhangLengthM: 0.42,
              cantileverMassKg: 12,
              bracedTwoPlanes: false,
              socketWelded: true,
              hostSegmentId: hostSegId,
              mode: "ei_matrix",
              fittingType: String(emp.sbc.fitting_type),
              branchLengthBand: String(emp.sbc.branch_length_band),
              valveCount: String(emp.sbc.valve_count),
              parentScheduleSbc: String(emp.sbc.parent_schedule_sbc),
              sbcNominalDia: String(emp.sbc.sbc_nominal_dia),
              locationOnParent: String(emp.sbc.location_on_parent),
              mainLofOverride: Number(emp.sbc.main_lof ?? 1.0),
            },
          }
        : {}),
      ...(thw0 && emp.thermowell_ei_t4
        ? {
            thermowell: {
              tag: String(thw0.itag ?? "TW-01"),
              shape: emp.thermowell_ei_t4.shape === "straight" ? "straight" : "tapered",
              lengthMm: optNum(thw0.L) ?? 225,
              rootOdMm: optNum(thw0.A) ?? 26.5,
              tipOdMm: optNum(thw0.B) ?? 18,
              boreMm: optNum(thw0.d) ?? 8,
              gussets: false,
              youngPa: optNum(thw0.E) ?? 207e9,
              solidDensityKgM3: optNum(thw0.matRho) ?? 7850,
              designVelocityMs: optNum(thw0.V),
              hostSegmentId: hostSegId,
            },
          }
        : {}),
    });

    segments.push({
      id: hostSegId,
      label: `L${rid} ${pipeNb} ${pipeSch}: ${label}`,
      startNodeId,
      endNodeId,
      npsLabel: pipeNb,
      schedule: pipeSch,
      outerDiameterMm: odMm,
      wallThicknessMm: wallMm,
      fluidPhase: pipingPhase,
      fluidDensityKgM3: densityKgM3,
      fluidVelocityMs: Number(velocityMs.toFixed(4)),
      speedOfSoundMs,
      fluidViscosityPaS: viscosityPaS > 0 ? viscosityPaS : undefined,
      operatingPressurePa: pressureBar * 1e5,
      supportClass,
    });
  }

  const title = String(raw.options?.title ?? fallbackName);
  const network: PipingNetworkSpec = {
    id: `eit_${Date.now().toString(36)}`,
    name: title,
    description: `Imported EI AVIFF .eit (${lines.length} worked lines across ${pnidIndex.size} P&IDs)`,
    nodes,
    segments,
  };
  return { title, version: Number(raw.options?.version ?? 5), network, lines };
}

export function parseEitToPipingNetwork(eitText: string, fallbackName = "EI Worked Examples"): PipingNetworkSpec {
  return parseEitProject(eitText, fallbackName).network;
}
