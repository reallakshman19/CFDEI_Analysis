import type { EmpiricalFieldMap, EmpiricalResult, EmpiricalWorkspaceTabId, PipingNetworkSpec, PipingNodeSpec, PipingSegmentSpec } from "@g3d/core-contracts";
import type { SectionScene, SectionPoint } from "@g3d/viewport-gpu";
import { lookupAsmeB1610Valve, lookupCatalogFlange, lookupPipeCatalogSection, matchCatalogNps } from "../piping/pipingSpecCatalog";
import { newId } from "../piping/modelCommands";

type Tab = Exclude<EmpiricalWorkspaceTabId, "benchmarks">;

export function buildEmpirical3dPreview(method: Tab, i: EmpiricalFieldMap, _result?: EmpiricalResult) {
  const missing: string[] = [];
  function size(key: string, illustration: number) {
    const v = Number(i[key]);
    if (v > 0 && Number.isFinite(v)) return v;
    missing.push(key);
    return illustration;
  }
  const network: SectionScene = { name: method, nodes: [], segments: [] };
  const node = (id: string, p: SectionPoint) => { network.nodes.push({ id, p }); return p; };
  const run = (id: string, a: SectionPoint, b: SectionPoint, od: number, bore = 0, tip = od) => {
    network.segments.push({ id, a, b, od, tip, bore });
  };
  const origin = node("inlet", [0, 0, 0]);
  if (method === "thermowell_ei_t4" || method === "thermowell_ptc193" || method === "sbc") {
    const ptc = method === "thermowell_ptc193", sbc = method === "sbc", f = ptc ? 1000 : 1;
    const len = size(ptc ? "insertion_m" : "length_m", sbc ? 0.35 : 0.225);
    const root = size(ptc ? "root_od_mm" : sbc ? "od_m" : "root_od_m", (sbc ? 0.0603 : 0.0265) * f) / f;
    const tip = sbc || i.shape === "straight" ? root : size(ptc ? "tip_od_mm" : "tip_od_m", 0.018 * f) / f;
    const bore = size(ptc ? "bore_id_mm" : sbc ? "id_m" : "bore_m", (sbc ? 0.0492 : 0.008) * f) / f;
    const end = node("tip", [len, 0, 0]);
    if (i.shape === "stepped") {
      const step = node("shoulder", [len - size("reduced_length_m", len * 0.45), 0, 0]);
      run("root", origin, step, root, bore);
      run("tip", step, end, tip, bore);
    } else run("body", origin, end, root, bore, tip);
    network.hardware = {
      flanges: true,
      wallHeaderAt: { p: [0, 0, 0], dir: [1, 0, 0], size: Math.max(root * 3.8, 0.14) },
      flow: { a: [len * 0.5, root * 2.2, -root * 2.6], b: [len * 0.5, root * 2.2, root * 2.6] },
    };
  } else if (method === "b313_elbow") {
    const r = size("bend_radius_m", 0.381), angle = (size("bend_angle_deg", 90) * Math.PI) / 180;
    const od = size("od_mm", 273.05) / 1000, bore = od - (2 * size("wall_mm", 9.27)) / 1000;
    const plane = i.bend_plane ?? "XZ";
    const point = (u: number, v: number): SectionPoint => plane === "XZ" ? [u, 0, v] : plane === "YZ" ? [0, u, v] : [u, v, 0];
    const x = r * Math.sin(angle), y = r * (1 - Math.cos(angle));
    run("arc", origin, node("outlet", point(x, y)), od, bore);
    network.arc = { r, angle, plane: String(plane) };
    network.hardware = { flanges: true, flow: { a: [0, 0, 0], b: point(x, y) } };
  } else if (method === "bs7608_fatigue") {
    const od = size("od_mm", 273.05) / 1000, bore = od - size("wall_mm", 12) / 500;
    const weld = node("weld", [od, 0, 0]);
    const stubOd = od * 0.65;
    run("pipe", origin, weld, od, bore);
    run("joint", weld, node("outlet", [2 * od, 0, 0]), od, bore);
    run("branch", weld, node("stub", [od, od * 1.15, 0]), stubOd, Math.max(0, stubOd - (od - bore) * 0.8));
    network.marker = [od, (i.weld_toe === "BOTTOM" ? -1 : 1) * (od / 2), 0];
    const flg = lookupCatalogFlange(matchCatalogNps(od * 1000), 300);
    network.hardware = { flanges: true, weldBeadAt: { p: [od, od * 0.48, 0], od: stubOd }, flangeSpecs: flg };
  } else {
    const trans = method === "transient", aiv = method === "aiv_t27", fip = method === "fip_t26", hyd = trans || method === "cavitation";
    const length = size(trans ? "reach_m" : "span_m", trans ? 100 : 6.4);
    const y = Number(i.elev_y_m) || 0, z = Number(i.route_z_m) || 0;
    const x = Math.sqrt(Math.max(0, length ** 2 - y ** 2 - z ** 2)) * (i.axis_x_sign === -1 ? -1 : 1);
    if (Math.hypot(y, z) > length) missing.push("offset exceeds length");
    const station = Math.min(0.9, Math.max(0.1, Number(i.station_frac) || 0.5));
    const od = aiv ? size("main_od_mm", 508) / 1000 : fip ? size("main_id_m", 0.154) : hyd ? size("pipe_id_m", 0.25) : size("od_m", 0.1683);
    const bore = fip || hyd ? 0 : od - 2 * (aiv ? size("main_wall_mm", 9.53) / 1000 : size("wall_m", 0.00711));
    const end = node("outlet", [x, y, z]);
    const flg = lookupCatalogFlange(matchCatalogNps(od * 1000), 300);
    if (fip || aiv) {
      const tee = node("tee", [x * station, y * station, z * station]);
      run("inlet-run", origin, tee, od, bore);
      run("outlet-run", tee, end, od, bore);
      run("branch", tee, node("branch", [tee[0], tee[1], tee[2] + size("length_m", 1.5)]), aiv ? size("branch_od_mm", 168.3) / 1000 : size("diameter_m", 0.06));
      network.hardware = { flanges: true, supports: true, flow: { a: origin, b: end }, flangeSpecs: flg };
    } else {
      run("pipe", origin, end, od, bore);
      if (hyd) network.marker = [station * x, station * y, station * z];
      if (method === "multiphase_slug") {
        const theta = (size("bend_angle_deg", 90) * Math.PI) / 180, l = size("outlet_m", length * 0.45);
        const ex = x / length, ez = z / length, n = Math.hypot(ex, ez) || 1;
        const a = (l * Math.cos(theta)) / length, b = (l * Math.sin(theta)) / n;
        run("elbow-out", end, node("exit", [x * (1 + a) - ez * b, y * (1 + a), z * (1 + a) + ex * b]), od, bore);
      }
      network.hardware = {
        flanges: true,
        supports: !trans,
        flow: { a: origin, b: end },
        valveAt: method === "cavitation" ? { p: [station * x, station * y, station * z], dir: [x / length, y / length, z / length], bodyOd: od * 1.45 } : undefined,
        flangeSpecs: flg,
      };
    }
  }
  if (network.segments.some((s) => s.bore < 0 || s.bore >= Math.min(s.od, s.tip))) missing.push("invalid bore");
  return { network, missing };
}

/** Update only an identified host or its local attachment. Preserve service loads and topology. */
export function syncPreviewIntoPipingNetwork(
  existing: PipingNetworkSpec,
  method: Tab,
  i: EmpiricalFieldMap,
  segmentId = existing.segments[0]?.id
): PipingNetworkSpec {
  const source = existing.segments.find((s) => s.id === segmentId);
  if (!source) return existing;
  const start = existing.nodes.find((n) => n.id === source.startNodeId), end = existing.nodes.find((n) => n.id === source.endNodeId);
  if (!start || !end || start === end) return existing;
  const positive = (...ns: number[]) => ns.every((n) => Number.isFinite(n) && n > 0);
  const seg = { ...source };
  const nodes = existing.nodes.map((n) => ({ ...n }));
  const belongs = (id: string, host?: string) => (host ? host === seg.id : id === start.id || id === end.id);
  const L = Number(i.length_m);
  if (method === "fip_t26") {
    const list = nodes.filter((n) => n.deadLeg && belongs(n.id, n.deadLeg.hostSegmentId));
    const target = list[0], d = Number(i.diameter_m);
    if (list.length !== 1 || !target.deadLeg || !positive(L, d)) return existing;
    target.deadLeg = { ...target.deadLeg, lengthM: L, branchIdMm: d * 1000 };
  } else if (method === "thermowell_ei_t4" || method === "thermowell_ptc193") {
    const list = nodes.filter((n) => n.thermowell && belongs(n.id, n.thermowell.hostSegmentId));
    const target = list[0], ptc = method === "thermowell_ptc193";
    const lengthMm = 1000 * (ptc ? Number(i.insertion_m) : L);
    const rootOdMm = ptc ? Number(i.root_od_mm) : 1000 * Number(i.root_od_m);
    const tipOdMm = ptc ? Number(i.tip_od_mm) : 1000 * Number(i.tip_od_m);
    const boreMm = ptc ? Number(i.bore_id_mm) : 1000 * Number(i.bore_m);
    if (list.length !== 1 || !target.thermowell || !positive(lengthMm, boreMm, tipOdMm - boreMm, rootOdMm - boreMm)) return existing;
    target.thermowell = { ...target.thermowell, lengthMm, rootOdMm, tipOdMm, boreMm };
  } else if (method === "sbc") {
    const list = nodes.filter((n) => n.sbc && belongs(n.id, n.sbc.hostSegmentId));
    const target = list[0], od = Number(i.od_m), d = Number(i.id_m);
    if (list.length !== 1 || !target.sbc || !positive(od - d, d, L)) return existing;
    target.sbc = { ...target.sbc, branchOdMm: od * 1000, branchWallMm: (od - d) * 500, overhangLengthM: L };
  } else {
    if (method === "fit" || method === "mechanical" || method === "multiphase_slug") {
      seg.outerDiameterMm = 1000 * Number(i.od_m);
      seg.wallThicknessMm = 1000 * Number(i.wall_m);
      const [x, y, z] = start.positionM;
      const dy = Number(i.elev_y_m ?? end.positionM[1] - y), dz = Number(i.route_z_m ?? end.positionM[2] - z);
      const len = Number(i.span_m), square = len ** 2 - dy ** 2 - dz ** 2;
      if (!positive(len) || square < -1e-10 || !Number.isFinite(square)) return existing;
      const dx = Math.sqrt(Math.max(0, square)) * (Math.sign(end.positionM[0] - x) || 1);
      const point: [number, number, number] = [x + dx, y + dy, z + dz];
      if (point.some((v, j) => Math.abs(v - end.positionM[j]) > 1e-8)) {
        if (existing.segments.some((s) => s !== source && (s.startNodeId === end.id || s.endNodeId === end.id))) return existing;
        nodes.find((n) => n.id === end.id)!.positionM = point;
      }
    } else if (method === "aiv_t27") {
      seg.outerDiameterMm = Number(i.main_od_mm);
      seg.wallThicknessMm = Number(i.main_wall_mm);
    } else if (method === "b313_elbow" || method === "bs7608_fatigue") {
      seg.outerDiameterMm = Number(i.od_mm ?? source.outerDiameterMm);
      seg.wallThicknessMm = Number(i.wall_mm);
    } else return existing;
    if (!positive(seg.outerDiameterMm - 2 * seg.wallThicknessMm, seg.wallThicknessMm)) return existing;
    if (seg.outerDiameterMm !== source.outerDiameterMm || seg.wallThicknessMm !== source.wallThicknessMm) {
      seg.sectionSource = "Custom template";
      seg.schedule = "Custom";
      seg.npsLabel = "OD " + seg.outerDiameterMm + " mm";
    }
  }
  return { ...existing, nodes, segments: existing.segments.map((s) => (s === source ? seg : s)) };
}

/** Insert a new dimensioned run, elbow, valve, or appendage directly into the 3D Piping project. */
export function insertEmpiricalIntoPipingNetwork(
  existing: PipingNetworkSpec,
  method: Tab,
  i: EmpiricalFieldMap,
  attachNodeId?: string
): { network: PipingNetworkSpec; summary: string } | null {
  if (existing.structuralSource || existing.uxmlMeta || existing.segments.some((s) => s.sourceBinding)) return null;
  const positive = (...ns: number[]) => ns.every((n) => Number.isFinite(n) && n > 0);
  const attach = existing.nodes.find((n) => n.id === attachNodeId) ?? existing.nodes.find((n) => existing.segments.filter((s) => s.startNodeId === n.id || s.endNodeId === n.id).length <= 1) ?? existing.nodes[0];
  const basePos: [number, number, number] = attach ? [...attach.positionM] : [0, 0.8, 0];
  const startId = attach?.id ?? newId("node");
  const baseNodes: PipingNodeSpec[] = attach ? existing.nodes.map((n) => ({ ...n })) : [...existing.nodes, { id: startId, label: "Origin", kind: "anchor", positionM: basePos }];

  if (method === "thermowell_ei_t4" || method === "thermowell_ptc193") {
    const ptc = method === "thermowell_ptc193";
    const lengthMm = ptc ? Number(i.insertion_m) * 1000 : Number(i.length_m) * 1000;
    const rootOdMm = ptc ? Number(i.root_od_mm) : Number(i.root_od_m) * 1000;
    const tipOdMm = ptc ? Number(i.tip_od_mm) : Number(i.tip_od_m) * 1000;
    const boreMm = ptc ? Number(i.bore_id_mm) : Number(i.bore_m) * 1000;
    if (!attach || !positive(lengthMm, tipOdMm - boreMm, rootOdMm - boreMm) || existing.segments.length === 0) return null;
    const hostSeg = existing.segments.find((s) => s.startNodeId === attach.id || s.endNodeId === attach.id) ?? existing.segments[0];
    const nodes = baseNodes.map((n) => n.id === attach.id ? {
      ...n,
      thermowell: { hostSegmentId: hostSeg.id, shape: "tapered" as const, rootOdMm, tipOdMm, boreMm, lengthMm },
    } : n);
    return { network: { ...existing, nodes }, summary: `Attached thermowell (${lengthMm.toFixed(0)} mm) on ${attach.label}` };
  }

  const hostSeg = existing.segments.find((s) => s.startNodeId === attach?.id || s.endNodeId === attach?.id) ?? existing.segments[0];
  const fallbackOd = Number(i.pipe_id_m ?? i.main_id_m) > 0 ? Number(i.pipe_id_m ?? i.main_id_m) * 1000 + 18 : hostSeg?.outerDiameterMm ?? 273.1;
  const fallbackWall = hostSeg?.wallThicknessMm ?? 9.27;
  const odMm = method === "b313_elbow" || method === "bs7608_fatigue" ? Number(i.od_mm) || fallbackOd : method === "aiv_t27" ? Number(i.main_od_mm) || fallbackOd : Number(i.od_m) ? Number(i.od_m) * 1000 : fallbackOd;
  const wallMm = method === "b313_elbow" || method === "bs7608_fatigue" ? Number(i.wall_mm) || fallbackWall : method === "aiv_t27" ? Number(i.main_wall_mm) || fallbackWall : Number(i.wall_m) ? Number(i.wall_m) * 1000 : fallbackWall;
  const spanM = Math.max(0.8, Number(i.span_m) || (method === "b313_elbow" ? Math.max(1.5, (Number(i.bend_radius_m) || 0.381) * 4) : 4.0));
  if (!positive(odMm, wallMm, odMm - 2 * wallMm)) return null;

  const dy = Number(i.elev_y_m) || 0, dz = Number(i.route_z_m) || 0;
  const dx = Math.sqrt(Math.max(0.1, spanM ** 2 - dy ** 2 - dz ** 2));
  const nps = matchCatalogNps(odMm);
  const cls = existing.lineClass?.ratingClass ?? 300;
  const commonSeg = {
    npsLabel: `${nps}"`,
    schedule: existing.lineClass?.schedule ?? "40",
    outerDiameterMm: odMm,
    wallThicknessMm: wallMm,
    fluidPhase: (i.phase === "liquid" ? "liquid" : i.phase === "multiphase" ? "two_phase" : "gas") as PipingSegmentSpec["fluidPhase"],
    fluidDensityKgM3: Math.max(0.5, Number(i.density_kg_m3) || (hostSeg?.fluidDensityKgM3 ?? 24)),
    fluidVelocityMs: Math.max(0.1, Number(i.velocity_m_s) || (hostSeg?.fluidVelocityMs ?? 12)),
    speedOfSoundMs: hostSeg?.speedOfSoundMs ?? 420,
    operatingPressurePa: (Number(i.pressure_bar ?? i.pressure_barg) || 20) * 1e5,
    supportClass: "medium" as const,
    sectionSource: `2D-to-3D Template (${method})`,
  };

  if (method === "b313_elbow") {
    // The empirical drawing owns these physical inputs. A missing value must
    // not become a different fitting (the preview can still show an illustration).
    const od = Number(i.od_mm), wall = Number(i.wall_mm), radius = Number(i.bend_radius_m);
    const angleDeg = Number(i.bend_angle_deg), plane = String(i.bend_plane ?? "XZ");
    if (!positive(od, wall, od - 2 * wall, radius - od / 2000, angleDeg) ||
        angleDeg >= 180 || !["XY", "XZ", "YZ"].includes(plane)) return null;
    const theta = angleDeg * Math.PI / 180, takeout = radius * Math.tan(theta / 2);
    // The existing generated leads are drawing-template geometry, not measured
    // source pipe lengths. Keep their policy, with enough clear length for the bend.
    const leg = Math.max(1.5, spanM * 0.6, takeout + radius);
    if (!Number.isFinite(leg)) return null;
    const axes = plane === "YZ" ? [1, 2] : plane === "XY" ? [0, 1] : [0, 2];
    const elbPos: [number, number, number] = [...basePos], outPos: [number, number, number] = [...basePos];
    elbPos[axes[0]] += leg;
    outPos[axes[0]] = elbPos[axes[0]] + leg * Math.cos(theta);
    outPos[axes[1]] = elbPos[axes[1]] + leg * Math.sin(theta);
    const catalogue = existing.lineClass && lookupPipeCatalogSection(nps, existing.lineClass.schedule);
    const matchingSchedule = catalogue && Math.abs(catalogue.outerDiameterMm - od) < 1e-8 &&
      Math.abs(catalogue.wallThicknessMm - wall) < 1e-8;
    const p = i.pressure_bar;
    const explicitPressure = p !== undefined && p !== "" && Number.isFinite(Number(p)) && Number(p) >= 0;
    const elbowSection = { ...commonSeg, outerDiameterMm: od, wallThicknessMm: wall,
      schedule: matchingSchedule ? existing.lineClass!.schedule : "Custom",
      operatingPressurePa: explicitPressure ? Number(p) * 1e5 : commonSeg.operatingPressurePa,
      sectionSource: "Explicit empirical OD/wall; generated elbow template leads" };
    const radiusMm = radius * 1000, elbId = newId("node"), outId = newId("node");
    return {
      network: {
        ...existing,
        nodes: [
          ...baseNodes,
          { id: elbId, label: `ELB-${baseNodes.length + 1}`, kind: "elbow", positionM: elbPos, installed: { kind: "elbow", sizeMm: radiusMm, reference: `Parametric Elbow · ${angleDeg}° ${plane}` } },
          { id: outId, label: `N-${baseNodes.length + 2}`, kind: "free", positionM: outPos },
        ],
        segments: [
          ...existing.segments,
          { ...elbowSection, id: newId("seg"), label: `${nps}" Elbow Inlet`, startNodeId: startId, endNodeId: elbId },
          { ...elbowSection, id: newId("seg"), label: `${nps}" Elbow Outlet`, startNodeId: elbId, endNodeId: outId },
        ],
      },
      summary: `Inserted ${nps}" ${angleDeg}° ${plane} elbow with generated leads (${leg.toFixed(3)} m); review template process inputs`,
    };
  }

  if (method === "cavitation") {
    const v = lookupAsmeB1610Valve(nps, cls, "globe_control");
    const half = Math.max(1.5, spanM * 0.5);
    const vId = newId("node"), outId = newId("node");
    const vPos: [number, number, number] = [basePos[0] + half, basePos[1], basePos[2]];
    const outPos: [number, number, number] = [basePos[0] + half * 2, basePos[1], basePos[2]];
    return {
      network: {
        ...existing,
        nodes: [
          ...baseNodes,
          { id: vId, label: `VAL-${baseNodes.length + 1}`, kind: "valve", positionM: vPos, installed: { kind: "valve", sizeMm: v.faceToFaceMm, bodyOdMm: v.bodyOdMm, reference: v.reference } },
          { id: outId, label: `N-${baseNodes.length + 2}`, kind: "free", positionM: outPos },
        ],
        segments: [
          ...existing.segments,
          { ...commonSeg, id: newId("seg"), label: `${nps}" Valve Upstream`, startNodeId: startId, endNodeId: vId },
          { ...commonSeg, id: newId("seg"), label: `${nps}" Valve Downstream`, startNodeId: vId, endNodeId: outId },
        ],
      },
      summary: `Inserted ${nps}" Class ${cls}# Control Valve assembly into 3D Piping`,
    };
  }

  const segId = newId("seg");
  const endId = newId("node");
  const endNode: PipingNodeSpec = { id: endId, label: `N-${baseNodes.length + 1}`, kind: "free", positionM: [basePos[0] + dx, basePos[1] + dy, basePos[2] + dz] };
  const newSeg: PipingSegmentSpec = { ...commonSeg, id: segId, label: `${nps}" Inserted Run`, startNodeId: startId, endNodeId: endId };
  return {
    network: { ...existing, nodes: [...baseNodes, endNode], segments: [...existing.segments, newSeg] },
    summary: `Inserted ${nps}" run (${spanM.toFixed(2)} m) into 3D Piping`,
  };
}
