import { describe, expect, it } from "vitest";
import { installPiping, type PipingNetworkSpec } from "@g3d/core-contracts";
import { buildEiDemoNetwork } from "../src/ui/eiDemoNetworks";
import { emptyNetwork } from "../src/ui/piping/modelCommands";
import { assembly, initial } from "../src/ui/piping/assembly";
import { INITIAL_EMPIRICAL_INPUTS } from "../src/ui/empirical/empiricalFieldDefs";
import { buildEmpirical3dPreview, insertEmpiricalIntoPipingNetwork } from "../src/ui/empirical/empiricalToPipingPreview";
import {
  checkSpecAdequacy,
  evaluateAsmePtRating,
  lookupAsmeB1610Valve,
  lookupAsmeB169Elbow,
  lookupAsmeB169Reducer,
  lookupAsmeB169Tee,
  lookupCatalogFlange,
  lookupPipeCatalogSection,
} from "../src/ui/piping/pipingSpecCatalog";
import {
  applyInstalledDimension,
  connectDetachedNodes,
  fixAnchorRestraint,
  inspectPipingContinuity,
  mergeCoincidentNodes,
  promoteJunctionNode,
} from "../src/ui/piping/topoFixEngine";

describe("Spec-Driven Piping Catalogs (Pipe, Flange, Valve, Fittings, P-T Rating)", () => {
  it("resolves ASME B36.10M pipe schedules, B16.5 flanges, B16.10 valves, and B16.9 fittings consistently", () => {
    const pipe10 = lookupPipeCatalogSection("10", "40")!;
    expect(pipe10.outerDiameterMm).toBe(273.1);
    expect(pipe10.wallThicknessMm).toBe(9.27);

    const flg = lookupCatalogFlange("10", 300);
    expect(flg.flangeOdMm).toBe(445);
    expect(flg.numBolts).toBe(16);

    const valve = lookupAsmeB1610Valve("10", 300, "globe_control");
    expect(valve.faceToFaceMm).toBe(622);
    expect(valve.bodyOdMm).toBeGreaterThanOrEqual(273.1);
    expect(valve.reference).toContain("ASME B16.10");

    const elbLr = lookupAsmeB169Elbow("10", "LR_1_5D");
    expect(elbLr.radiusMm).toBe(381);

    const tee = lookupAsmeB169Tee("10", "8");
    expect(tee.runTakeoutMm).toBe(216);

    const red = lookupAsmeB169Reducer("10", "6");
    expect(red.lengthMm).toBe(178);
  });

  it("checks ASME B16.5 P-T derating and B31.3 hoop wall adequacy accurately", () => {
    expect(evaluateAsmePtRating(150, "carbon_steel", 38)).toBe(19.6);
    expect(evaluateAsmePtRating(300, "carbon_steel", 200)).toBe(43.8);

    const demo = buildEiDemoNetwork("pump_discharge_fit_cav");
    const seg1 = demo.segments[0]; // 22 bar, 273.1 x 9.27 mm
    const cl150 = checkSpecAdequacy(seg1, { nps: "10", schedule: "40", ratingClass: 150, grade: "SA_106_B", tempC: 72 });
    expect(cl150.ratingOk).toBe(false);
    expect(cl150.warnings[0]).toContain("exceeds Class 150#");

    const cl300 = checkSpecAdequacy(seg1, { nps: "10", schedule: "40", ratingClass: 300, grade: "SA_106_B", tempC: 72 });
    expect(cl300.ratingOk).toBe(true);
    expect(cl300.wallOk).toBe(true);
  });
});

describe("Continuity Diagnostics, Marker Dimension Fixer & TopoFix", () => {
  it("detects un-dimensioned markers in Multiphase Pump Discharge and fixes them to pass FEA assembly build", () => {
    const net = buildEiDemoNetwork("pump_discharge_fit_cav");
    const pre = inspectPipingContinuity(net);
    expect(pre.blockerCount).toBe(5); // LCV-301, ELB-303, ELB-304 + 2 anchor restraints
    const cvIssue = pre.issues.find((i) => i.targetId === "p_cv")!;
    expect(cvIssue.actionKind).toBe("dimension_marker");
    expect(cvIssue.suggestedPart?.kind).toBe("valve");

    let fixed = net;
    for (const iss of pre.issues.filter((x) => x.actionKind === "dimension_marker" && x.suggestedPart)) {
      fixed = applyInstalledDimension(fixed, iss.targetId, iss.suggestedPart!);
    }
    for (const iss of pre.issues.filter((x) => x.actionKind === "fix_restraint")) {
      fixed = fixAnchorRestraint(fixed, iss.targetId);
    }
    expect(installPiping(fixed).issues).toEqual([]);
    const post = inspectPipingContinuity(fixed);
    expect(post.blockerCount).toBe(0);

    // Strip separate screening attachment metadata (p_cv acousticSource / p_sbc sbc) and confirm FEA assembly builds cleanly
    const feaNet: PipingNetworkSpec = {
      ...fixed,
      nodes: fixed.nodes.map((n) => ({ ...n, sbc: undefined, acousticSource: undefined, kind: n.kind === "sbc" ? "free" : n.kind })),
    };
    const vals = { ...initial(feaNet), load: "p_end", basis: "Catalog-dimensioned check", [`${"p_cv"}:0`]: "120" };
    const built = assembly(feaNet, installPiping(feaNet), vals);
    expect(built.bodies.length).toBe(3);
  });

  it("performs TopoFix merge for coincident ports, promotes 3-way junctions to Tee, and bridges detached islands", () => {
    const broken: PipingNetworkSpec = {
      id: "broken_1",
      name: "Broken Topology",
      nodes: [
        { id: "n1", label: "Start", kind: "anchor", positionM: [0, 0, 0] },
        { id: "n2", label: "MidA", kind: "free", positionM: [4, 0, 0] },
        { id: "n2_dup", label: "MidB", kind: "free", positionM: [4, 0, 0] },
        { id: "n3", label: "End", kind: "free", positionM: [8, 0, 0] },
        { id: "n4", label: "Branch", kind: "free", positionM: [4, 0, 3] },
        { id: "iso1", label: "IsoStart", kind: "free", positionM: [12, 0, 0] },
        { id: "iso2", label: "IsoEnd", kind: "free", positionM: [15, 0, 0] },
      ],
      segments: [
        { id: "s1", label: "Run 1", startNodeId: "n1", endNodeId: "n2", npsLabel: '6"', schedule: "40", outerDiameterMm: 168.3, wallThicknessMm: 7.11, fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 20, speedOfSoundMs: 420, operatingPressurePa: 2e6, supportClass: "medium" },
        { id: "s2", label: "Run 2", startNodeId: "n2_dup", endNodeId: "n3", npsLabel: '6"', schedule: "40", outerDiameterMm: 168.3, wallThicknessMm: 7.11, fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 20, speedOfSoundMs: 420, operatingPressurePa: 2e6, supportClass: "medium" },
        { id: "s3", label: "Branch", startNodeId: "n2", endNodeId: "n4", npsLabel: '6"', schedule: "40", outerDiameterMm: 168.3, wallThicknessMm: 7.11, fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 20, speedOfSoundMs: 420, operatingPressurePa: 2e6, supportClass: "medium" },
        { id: "s4", label: "IsoRun", startNodeId: "iso1", endNodeId: "iso2", npsLabel: '6"', schedule: "40", outerDiameterMm: 168.3, wallThicknessMm: 7.11, fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 20, speedOfSoundMs: 420, operatingPressurePa: 2e6, supportClass: "medium" },
      ],
    };
    const r0 = inspectPipingContinuity(broken);
    expect(r0.issues.some((i) => i.actionKind === "merge_coincident")).toBe(true);
    expect(r0.issues.some((i) => i.actionKind === "connect_island")).toBe(true);

    const merged = mergeCoincidentNodes(broken, "n2", "n2_dup");
    expect(merged.nodes.some((n) => n.id === "n2_dup")).toBe(false);
    const r1 = inspectPipingContinuity(merged);
    expect(r1.issues.some((i) => i.actionKind === "promote_tee" && i.targetId === "n2")).toBe(true);

    const withTee = promoteJunctionNode(merged, "n2");
    const bridged = connectDetachedNodes(withTee, "n3", "iso1");
    expect(installPiping(bridged).issues).toEqual([]);
  });
});

describe("Direct 3D Piping Insert & Rich Hardware Preview", () => {
  it("inserts FIT, B31.3 Elbow, Cavitation Valve, and Thermowell directly into a 3D Piping project without marker errors", () => {
    const base = emptyNetwork();
    const fitIns = insertEmpiricalIntoPipingNetwork(base, "fit", INITIAL_EMPIRICAL_INPUTS.fit,undefined,undefined,true)!;
    expect(fitIns.network.segments.length).toBe(1);
    expect(installPiping(fitIns.network).issues).toEqual([]);

    const elbIns = insertEmpiricalIntoPipingNetwork(fitIns.network, "b313_elbow", { ...INITIAL_EMPIRICAL_INPUTS.b313_elbow, bend_angle_deg: 90, bend_plane: "XZ" },fitIns.network.nodes.at(-1)!.id,fitIns.network.segments[0].id,true)!;
    expect(elbIns.network.nodes.some((n) => n.installed?.kind === "elbow")).toBe(true);
    expect(installPiping(elbIns.network).issues).toEqual([]);

    expect(insertEmpiricalIntoPipingNetwork(fitIns.network,"cavitation",INITIAL_EMPIRICAL_INPUTS.cavitation,fitIns.network.nodes.at(-1)!.id,fitIns.network.segments[0].id,true)).toBeNull();
    const valveHost={...fitIns.network,lineClass:{nps:"6",schedule:"40",ratingClass:300 as const}};
    const valveIns = insertEmpiricalIntoPipingNetwork(valveHost, "cavitation", {...INITIAL_EMPIRICAL_INPUTS.cavitation,od_m:.1683,wall_m:.00711,span_m:4},valveHost.nodes.at(-1)!.id,valveHost.segments[0].id,true)!;
    expect(valveIns.network.nodes.some((n) => n.installed?.kind === "valve")).toBe(true);
    expect(installPiping(valveIns.network).issues).toEqual([]);

    const twIns = insertEmpiricalIntoPipingNetwork(fitIns.network, "thermowell_ptc193", INITIAL_EMPIRICAL_INPUTS.thermowell_ptc193, fitIns.network.nodes[0].id,fitIns.network.segments[0].id,true)!;
    expect(twIns.network.nodes[0].thermowell?.lengthMm).toBeCloseTo(225);

    const bsPrev = buildEmpirical3dPreview("bs7608_fatigue", INITIAL_EMPIRICAL_INPUTS.bs7608_fatigue);
    expect(bsPrev.network.hardware?.weldBeadAt).toBeDefined();
    expect(bsPrev.network.segments.some((s) => s.id === "branch")).toBe(true);
  });
});
