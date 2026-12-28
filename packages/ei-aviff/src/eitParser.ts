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
  type UxmlDiagnostic,
} from "@g3d/core-contracts";
import { computePipeSection } from "./pipeSchedules";
import { checkedJsonParse, MAX_UXML_BYTES } from "./uxmlModel";

interface RawEitDoc {
  options?: { title?: string; version?: number };
  lines?: Array<Record<string, unknown>>;
  pipes?: Array<Record<string, unknown>>;
  streams?: Array<Record<string, unknown>>;
}

function parseJsonArr(val: unknown): Array<Record<string, unknown>> {
  if (val === undefined || val === null || val === "") return [];
  const parsed = typeof val === "string" ? checkedJsonParse(val) : val;
  if (!Array.isArray(parsed) || parsed.some(x => !x || typeof x !== "object" || Array.isArray(x))) throw new Error("Invalid .eit mechanism record array.");
  return parsed as Array<Record<string, unknown>>;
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
  return "";
}

function mapEitMountClass(sch: string): "160+" | "80-159" | "40-79" | "below40" {
  return mapScheduleToTwMount(sch);
}

export function parseEitProject(eitText: string, fallbackName = "EI Worked Examples"): EitProjectData {
  if (new TextEncoder().encode(eitText).byteLength > MAX_UXML_BYTES) throw new Error(".eit exceeds 16 MiB size limit.");
  let raw: RawEitDoc;
  try {
    raw = checkedJsonParse(eitText) as RawEitDoc;
  } catch (err) {
    throw new Error(`Invalid .eit JSON format: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!raw || !Array.isArray(raw.lines) || !Array.isArray(raw.pipes) || !Array.isArray(raw.streams)) {
    throw new Error("Missing .eit lines, pipes, or streams collections.");
  }

  for (const collection of [raw.lines, raw.pipes, raw.streams]) if (collection.some(x=>!x||typeof x!=="object"||Array.isArray(x))) throw new Error("Invalid .eit record collection.");
  const diagnostics: UxmlDiagnostic[] = [{severity:"warning",code:"EIT_SCHEMATIC_RACK",message:"Worked-example lines are separate schematic screening runs, not source CAD geometry or physical restraints."}];
  const seenRids = new Set<string>();
  const pipeMap = new Map<number, Record<string, unknown>>();
  for (const p of raw.pipes) {
    const pi = optNum(p.pi);
    if (pi !== undefined) { if (pipeMap.has(pi)) throw new Error(`Duplicate .eit pipe identity ${pi}.`); pipeMap.set(pi, p); }
  }
  const streamMap = new Map<number, Record<string, unknown>>();
  for (const s of raw.streams) {
    const si = optNum(s.si);
    if (si !== undefined) { if (streamMap.has(si)) throw new Error(`Duplicate .eit stream identity ${si}.`); streamMap.set(si, s); }
  }

  const lines: EitLineBenchmarkCase[] = [];
  const nodes: PipingNodeSpec[] = [];
  const segments: PipingSegmentSpec[] = [];
  const pnidIndex = new Map<string, number>();
  let rackZ = 0;

  for (const r of raw.lines) {
    if (r.rid === undefined || r.rid === null || r.rid === "") { diagnostics.push({severity:"warning",code:"EIT_MISSING_LINE_ID",message:"A source line lacking identity was not projected."}); continue; }
    const rid = String(r.rid);
    if (seenRids.has(rid)) throw new Error(`Duplicate .eit line identity ${rid}.`);
    seenRids.add(rid);
    const pnid = String(r.pnid ?? "Figure D-1");
    const label = String(r.lref ?? `Line ${rid}`);
    const desc = String(r.ldesc ?? "");
    const pipe = pipeMap.get(optNum(r.pi) ?? -1);
    const stream = streamMap.get(optNum(r.si) ?? -1);
    if (!pipe || !stream) { diagnostics.push({severity:"warning",code:"EIT_UNRESOLVED_PIPE_OR_STREAM",recordId:rid,message:"Line references an unavailable pipe or stream; no unrelated properties substituted."}); continue; }
    const missing = [...(["od","wt"] as const).filter(k=>optNum(pipe[k])===undefined).map(k=>`pipe.${k}`),...(["mfr","rho","p","c","dv"] as const).filter(k=>optNum(stream[k])===undefined).map(k=>`stream.${k}`)];
    if (missing.length) diagnostics.push({severity:"warning",code:"EIT_PROVISIONAL_FIELDS",recordId:rid,message:`Source fields missing (${missing.join(", ")}); current screening fallbacks require confirmation.`});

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
    if (spanM <= 0) { diagnostics.push({severity:"warning",code:"EIT_INVALID_SPAN",recordId:rid,message:"Nonpositive source span; line not projected."}); continue; }
    if (optNum(fitArr[0]?.span) === undefined) diagnostics.push({severity:"warning",code:"EIT_SCHEMATIC_SPAN",recordId:rid,message:"No source span; provisional 8 m schematic length is not source geometry."});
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
        ...(viscosityPaS > 0 ? { viscosity_pa_s: viscosityPaS } : {}),
        mass_flow_kg_s: massFlowKgS,
        flow_basis: "mass_flow",
      };
    }

    const fipBid = optNum(fipArr[0]?.bid);
    const fipLen = optNum(fipArr[0]?.len);
    if (fipBid !== undefined && fipLen !== undefined) {
      const mainIdM = (odMm - 2 * wallMm) * 0.001;
      const brM = fipBid * 0.001;
      if (brM > mainIdM) diagnostics.push({severity:"warning",code:"EIT_FIP_BORE_CONFLICT",recordId:rid,message:"Source branch bore exceeds main bore; EI T2.6 held without silently changing source dimensions."});
      emp.fip_t26 = {
        density_kg_m3: densityKgM3,
        velocity_m_s: velocityMs,
        ...(viscosityPaS > 0 ? { viscosity_pa_s: viscosityPaS } : {}),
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
      };
    }

    const sbc0 = sbcArr[0];
    if (sbc0 && (sbc0.ftype || sbc0.mod)) {
      const modParts = String(sbc0.mod ?? "").split("/").map(x=>x.trim()?Number(x):NaN);
      const explicitScores = modParts.length >= 2 && modParts.slice(0,2).every(x=>Number.isFinite(x)&&x>=0) && optNum(sbc0.mlof)! >= 0;
      const bdiStr = String(sbc0.bdi ?? "");
      const mDia = /2(?:\.0)?['"]|\bDN\s*50\b/i.test(bdiStr)
        ? "2.0 in (DN 50)"
        : /1\.5|\bDN\s*40\b/i.test(bdiStr)
          ? "1.5 in (DN 40)"
          : /0\.75|\bDN\s*20\b/i.test(bdiStr)
            ? "0.75 in (DN 20)"
            : /0\.5|\bDN\s*15\b/i.test(bdiStr)
              ? "0.5 in (DN 15)"
              : /1(?:\.0)?['"]|\bDN\s*25\b/i.test(bdiStr) ? "1.0 in (DN 25)" : "";
      const locStr = String(sbc0.loc ?? "").toLowerCase();
      const loc = locStr.includes("mid") ? "Mid Span" : locStr.includes("bend") ? "Bend" : locStr.includes("tee") ? "Tee" : locStr.includes("valve") ? "Valve" : "";
      const lenBand=String(sbc0.len??"").trim().replace(/\s*mm$/, " mm");
      const exactBand=["< 200 mm","200 to < 400 mm","400 to < 600 mm",">= 600 mm"].includes(lenBand)?lenBand:"";
      emp.sbc = {
        sbc_mode: explicitScores ? "direct_scores" : "ei_matrix",
        fitting_type: mapEitSbcFitting(String(sbc0.ftype ?? "")),
        branch_length_band: exactBand,
        valve_count: String(sbc0.valves ?? "").startsWith("2") ? "2 or more" : String(sbc0.valves ?? "").startsWith("0") ? "0" : String(sbc0.valves ?? "").startsWith("1") ? "1" : "",
        parent_schedule_sbc: String(sbc0.msch ?? ""),
        sbc_nominal_dia: mDia,
        location_on_parent: loc,
        main_lof: optNum(sbc0.mlof) ?? "",
        geometry_score: Number.isFinite(modParts[0]) ? modParts[0] : "",
        location_score: Number.isFinite(modParts[1]) ? modParts[1] : "",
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
        young_pa: optNum(thw0.E) ?? "",
        solid_density: optNum(thw0.matRho) ?? "",
        density_kg_m3: densityKgM3,
        viscosity_pa_s: viscosityPaS > 0 ? viscosityPaS : "",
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
        p_down_abs_pa: traDsp * 1e5,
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
    const endX = spanM;
    const endKind: PipingNodeKind =
      aivUsp !== undefined ? "valve" : fipBid !== undefined ? "dead_leg" : sbc0 ? "sbc" : "elbow";
    const endNodeId = `eit_n_${rid}`;
    nodes.push({
      id: startNodeId,
      label: `L${rid} Start (${pnid})`,
      positionM: [0, 0.8, lineZ],
      kind: "free",
    });
    nodes.push({
      id: endNodeId,
      label: `L${rid}: ${label}`,
      positionM: [endX, 0.8, lineZ],
      kind: endKind,
      weldType: "unreinforced_stub",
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
              sonicFactor: "nonsonic",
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
              mode: emp.sbc.sbc_mode === "direct_scores" ? "source_scores" : "ei_matrix",
              sourceGeometryScore: typeof emp.sbc.geometry_score === "number" ? emp.sbc.geometry_score : undefined,
              sourceLocationScore: typeof emp.sbc.location_score === "number" ? emp.sbc.location_score : undefined,
              fittingType: String(emp.sbc.fitting_type),
              branchLengthBand: String(emp.sbc.branch_length_band),
              valveCount: String(emp.sbc.valve_count),
              parentScheduleSbc: String(emp.sbc.parent_schedule_sbc),
              sbcNominalDia: String(emp.sbc.sbc_nominal_dia),
              locationOnParent: String(emp.sbc.location_on_parent),
              mainLofOverride: typeof emp.sbc.main_lof === "number" ? emp.sbc.main_lof : undefined,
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
              youngPa: optNum(thw0.E),
              solidDensityKgM3: optNum(thw0.matRho),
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
      fluidVelocityMs: velocityMs,
      speedOfSoundMs,
      fluidViscosityPaS: viscosityPaS > 0 ? viscosityPaS : undefined,
      operatingPressurePa: pressureBar * 1e5,
      supportClass,
      ...(missing.length || optNum(fitArr[0]?.span) === undefined || !["gas","liquid","multiphase"].includes(rawPhase) ? {fitInputBasis:"provisional" as const} : {}),
    });
  }

  if (!segments.length) throw new Error("No .eit line has resolvable source pipe/stream identity and span.");
  const title = String(raw.options?.title ?? fallbackName);
  const network: PipingNetworkSpec = {
    id: `eit_${Date.now().toString(36)}`,
    name: title,
    description: `Imported EI AVIFF .eit (${lines.length} worked lines across ${pnidIndex.size} P&IDs)`,
    nodes,
    segments,
    uxmlMeta: {schemaVersion: `EIT-v${Number(raw.options?.version ?? 5)}`, profile:"WORKED_EXAMPLE_SCHEMATIC",modelId:title,purpose:"EIT source screening inputs; schematic projection, not CAD",axes:{version:"eit/1",storedUp:"+Y",storedUnit:"m"},exportLocks:[],diagnostics,componentCount:raw.lines.length,anchorCount:nodes.length,portCount:0,segmentCount:segments.length,supportCount:0,visualElbowCount:0,unresolvedSupportCount:0},
  };
  return { title, version: Number(raw.options?.version ?? 5), network, lines };
}

export function parseEitToPipingNetwork(eitText: string, fallbackName = "EI Worked Examples"): PipingNetworkSpec {
  return parseEitProject(eitText, fallbackName).network;
}
