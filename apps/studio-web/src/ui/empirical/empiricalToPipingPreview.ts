import {buildMechanismGeometry,isExplicitGeometryMethod,geometryFieldKeys} from "./mechanismAuthoringGeometry";
import type { EmpiricalFieldMap, EmpiricalResult, EmpiricalWorkspaceTabId } from "@g3d/core-contracts";
import type { SectionScene, SectionPoint } from "@g3d/viewport-gpu";
import { lookupCatalogFlange, matchCatalogNps } from "../piping/pipingSpecCatalog";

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
  if(isExplicitGeometryMethod(method)){
    const exact=buildMechanismGeometry(method,i);
    if(exact.geometry){
      const g=exact.geometry;
      g.points.forEach((p,j)=>node("p"+j,p.p));
      g.edges.forEach((e,j)=>run("span"+j,g.points[e.a].p,g.points[e.b].p,e.od/1000,(e.od-2*e.t)/1000));
      return {network,missing,authoringNote:g.note+" Route/section preview only; installed fitting surfaces are on the common canvas."};
    }
    for(const k of geometryFieldKeys(method))if(i[k]===undefined||i[k]==="")missing.push(k);
    if(!missing.length)missing.push(exact.error);
  }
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

export {insertEmpiricalIntoPipingNetwork,syncPreviewIntoPipingNetwork,planEmpiricalTransfer} from "./empiricalTransferEngine";
