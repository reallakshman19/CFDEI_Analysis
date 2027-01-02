import { describe, expect, it } from "vitest";
import type { PipingNetworkSpec } from "@g3d/core-contracts";
import { EmpiricalEngine } from "@g3d/ei-empirical";
import { EI_PROTOTYPE_CONTROLS } from "../src/ui/piping/eiPrototypeControlCatalog";
import { INITIAL_EMPIRICAL_INPUTS } from "../src/ui/empirical/empiricalFieldDefs";
import {
  INITIAL_MECHANISM_INPUTS,
  WORKSPACE_CATALOG,
  applyLinkedModelToMethod,
  buildBlankInputsForMethod,
  computeInputDigest,
  evaluateWorkspaceMethod,
} from "../src/ui/empirical/empiricalModelBridge";
import {
  cloneTemplateForEdit,
  createBlankTemplate,
  createStarterTemplates,
  deleteTemplateRecord,
  parseImportedEmpiricalPayload,
  renameTemplateRecord,
  saveSnapshotToTemplate,
  serializeTemplateLibrary,
} from "../src/ui/empirical/empiricalTemplates";
import { buildEmpirical3dPreview, syncPreviewIntoPipingNetwork } from "../src/ui/empirical/empiricalToPipingPreview";
import {
  PARAM_BOUNDS,
  normalizeCoupledGeometry,
  pushHistory,
  snapBoundValue,
  stepRedo,
  stepUndo,
} from "../src/ui/empirical/parametric2dCore";

const SAMPLE_LINKED_MODEL: PipingNetworkSpec = {
  id: "net_model_1",
  name: "Process Header Model",
  nodes: [
    { id: "n1", label: "Origin", positionM: [0, 0.8, 0], kind: "anchor" },
    { id: "n2", label: "Tee", positionM: [6, 0.8, 1.5], kind: "tee", branchOdMm: 168.3 },
    {
      id: "n3",
      label: "DeadLeg",
      positionM: [6, 0.8, 2.85],
      kind: "dead_leg",
      deadLeg: { lengthM: 1.35, branchIdMm: 102.26, chamferedEntrance: false, hostSegmentId: "s1" },
    },
    {
      id: "n4",
      label: "TW-101",
      positionM: [3, 0.8, 0],
      kind: "tee",
      thermowell: { hostSegmentId: "s1", shape: "tapered", rootOdMm: 26.5, tipOdMm: 18, boreMm: 8, lengthMm: 225 },
    },
  ],
  segments: [
    {
      id: "s1",
      label: '10" Sch 40 Header',
      startNodeId: "n1",
      endNodeId: "n2",
      npsLabel: '10"',
      schedule: "40",
      outerDiameterMm: 273.1,
      wallThicknessMm: 9.27,
      fluidPhase: "gas",
      fluidDensityKgM3: 18,
      fluidVelocityMs: 24,
      speedOfSoundMs: 420,
      operatingPressurePa: 2_000_000,
      supportClass: "medium",
    },
  ],
};

describe("Parametric 2D-to-3D EI Templates & Persistent Model Bridge", () => {
  const engine = new EmpiricalEngine();

  it("evaluates all 12 calculation workspaces and blocks incomplete blank starts honestly", () => {
    for (const [id, meta] of Object.entries(WORKSPACE_CATALOG)) {
      const inputs = meta.isCoreEmpirical
        ? INITIAL_EMPIRICAL_INPUTS[id as keyof typeof INITIAL_EMPIRICAL_INPUTS]
        : INITIAL_MECHANISM_INPUTS[id as keyof typeof INITIAL_MECHANISM_INPUTS];
      const res = evaluateWorkspaceMethod(id as any, inputs, engine);
      expect((res.basisNote ?? "").length).toBeGreaterThan(5);
      expect(Object.keys(res.values).length).toBeGreaterThan(0);

      const preview = buildEmpirical3dPreview(id as any, inputs, res);
      expect(preview.network.nodes.length).toBeGreaterThanOrEqual(2);
      expect(preview.network.segments.length).toBeGreaterThanOrEqual(1);

      const blank = buildBlankInputsForMethod(id as any);
      const blankRes = evaluateWorkspaceMethod(id as any, blank.inputs, engine);
      expect(["review_required", "input_error"]).toContain(blankRes.domainStatus);
      expect(blankRes.lof).toBeNull();
      expect(blankRes.band).toBe("UNASSESSED");
      expect(blankRes.values.completeness).toBe("INCOMPLETE");
    }
  });

  it("preserves out_of_domain and review_required adverse falsifiers without false passing", () => {
    const fipExceed = evaluateWorkspaceMethod("fip_t26", {
      density_kg_m3: 62, velocity_m_s: 9.155, viscosity_pa_s: 2e-5, sound_m_s: 456.4,
      main_id_m: 0.182549, diameter_m: 0.18255, length_m: 5.1, end_correction_factor: 0.4,
    }, engine);
    expect(fipExceed.domainStatus).toBe("out_of_domain");
    expect(fipExceed.lof).toBeNull();

    const nanFit = evaluateWorkspaceMethod("fit", { ...INITIAL_EMPIRICAL_INPUTS.fit, od_m: Number.NaN }, engine);
    expect(nanFit.lof).toBeNull();
    expect(nanFit.band).toBe("UNASSESSED");
  });

  it("enforces immutable starters, CRUD lifecycle, and multi-format JSON import/export", () => {
    const starters = createStarterTemplates();
    expect(starters.length).toBe(12);
    const fitStarter = starters.find((t) => t.method === "fit")!;
    expect(fitStarter.immutable).toBe(true);

    expect(deleteTemplateRecord(starters, fitStarter.id).length).toBe(12);
    expect(renameTemplateRecord(starters, fitStarter.id, "Hacked")[0].name).toBe(fitStarter.name);

    const custom = cloneTemplateForEdit(fitStarter, "Line 10A Check");
    expect(custom.immutable).toBe(false);
    const snapped = saveSnapshotToTemplate(custom, {
      revision: 2,
      inputDigest: custom.inputDigest,
      evaluatedAtIso: "2026-12-31T12:00:00.000Z",
      linkedModelId: null,
      linkedModelRevision: null,
      stale: false,
      result: engine.evaluate("fit", custom.parameters),
    });
    const libJson = serializeTemplateLibrary([snapped]);
    const parsedLib = parseImportedEmpiricalPayload(libJson);
    expect(parsedLib.templates.length).toBe(1);
    expect(parsedLib.templates[0].name).toBe("Line 10A Check");

    const partialV1 = JSON.stringify({
      version: 1,
      activeMethod: "fip_t26",
      inputsByMethod: {
        fip_t26: { density_kg_m3: 62, velocity_m_s: 9.155, viscosity_pa_s: 2e-5, sound_m_s: 456.4, main_id_m: 0.182549, diameter_m: 0.18255, length_m: 5.1, end_correction_factor: 0.4 },
      },
    });
    const parsedV1 = parseImportedEmpiricalPayload(partialV1, "held-R-FIP-L4");
    expect(parsedV1.templates.length).toBe(1);
    expect(parsedV1.templates[0].method).toBe("fip_t26");

    const blank = createBlankTemplate("thermowell_ptc193", "Blank TW");
    expect(blank.blank).toBe(true);
    expect(blank.provenance.insertion_m?.source).toBe("missing");
  });

  it("links persistent 3D model, preserves user overrides, syncs edits back non-destructively, and flags stale digests", () => {
    const applied = applyLinkedModelToMethod(
      "fit",
      { ...INITIAL_EMPIRICAL_INPUTS.fit },
      { od_m: true },
      SAMPLE_LINKED_MODEL,
      "SA_106_B",
      110,
      "METRIC_BAR"
    );
    expect(applied.provenance.od_m?.source).toBe("override");
    expect(applied.inputs.od_m).toBe(INITIAL_EMPIRICAL_INPUTS.fit.od_m);
    expect(applied.provenance.density_kg_m3?.source).toBe("model");
    expect(applied.inputs.density_kg_m3).toBe(18);
    expect(applied.provenance.route_z_m?.source).toBe("model");
    expect(applied.inputs.route_z_m).toBe(1.5);

    const d1 = computeInputDigest("fit", applied.inputs, SAMPLE_LINKED_MODEL.id, 3);
    const d2 = computeInputDigest("fit", { ...applied.inputs, span_m: 9.2 }, SAMPLE_LINKED_MODEL.id, 3);
    expect(d1).not.toBe(d2);

    const syncedNet = syncPreviewIntoPipingNetwork(SAMPLE_LINKED_MODEL, "fit", { ...applied.inputs, span_m: 7.5, route_z_m: 2.0 },"s1");
    expect(syncedNet.nodes.length).toBe(SAMPLE_LINKED_MODEL.nodes.length);
    const endNode = syncedNet.nodes.find((n) => n.id === "n2")!;
    expect(endNode.positionM[2]).toBeCloseTo(2.0, 3);
    expect(syncedNet.nodes.find((n) => n.id === "n4")?.thermowell?.lengthMm).toBe(225);
  });

  it("enforces snap, coupled geometry invariants, and single-gesture undo/redo", () => {
    expect(snapBoundValue(6.43, PARAM_BOUNDS.span_m, false)).toBe(6.4);
    expect(snapBoundValue(6.43, PARAM_BOUNDS.span_m, true)).toBe(6.43);

    const coupled = normalizeCoupledGeometry("fit", { od_m: 0.2, wall_m: 0.01, id_m: 0.18 }, "wall_m", 0.015);
    expect(coupled.id_m).toBe(0.17);

    let stack = pushHistory({ past: [], future: [] }, { span_m: 6.4 });
    stack = pushHistory(stack, { span_m: 8.0 });
    const u = stepUndo(stack, { span_m: 9.5 })!;
    expect(u.value.span_m).toBe(8.0);
    const r = stepRedo(u.stack, u.value)!;
    expect(r.value.span_m).toBe(9.5);
  });

  it("matches analytical Euler-Bernoulli cantilever hand calculation and keeps all EI prototype tools reachable", () => {
    const beam = evaluateWorkspaceMethod("mechanical", {
      span_m: 8.0, od_m: 0.2731, wall_m: 0.00927, young_pa: 192.4e9, density_kg_m3: 7850,
      contents_kg_m3: 18, lagging_kg_m: 4, pressure_bar: 0, load_n: 0, allowable_mpa: 138, boundary: "cantilever",
    }, engine);
    const sigma = Number(beam.values.bending_stress_mpa);
    expect(sigma).toBeCloseTo(41.760657, 4);

    const reachableFocus = new Set<string>();
    for (const meta of Object.values(WORKSPACE_CATALOG)) {
      for (const dt of meta.detailedTools) {
        if (dt.focus) reachableFocus.add(dt.focus);
        reachableFocus.add(dt.modal);
      }
    }
    for (const ctrl of Object.values(EI_PROTOTYPE_CONTROLS)) {
      const target = ctrl.tool === "review" ? "standardsDossier" : ctrl.tool;
      expect(reachableFocus.has(target)).toBe(true);
    }
  });
});

describe("Template integrity and signed controls",()=>{
  const original=SAMPLE_LINKED_MODEL;
  const control={...INITIAL_EMPIRICAL_INPUTS.fit,span_m:8,route_z_m:2,elev_y_m:0};
  it("preserves a negative local X direction without changing service, IDs or restraints",()=>{
    const net=structuredClone(original);
    net.nodes[1].positionM[0]=-6;
    const before=structuredClone(net);
    const draft=syncPreviewIntoPipingNetwork(net,"fit",control,"s1");
    expect(draft.nodes[1].positionM[0]).toBeCloseTo(-Math.sqrt(60));
    expect(draft.segments[0].fluidDensityKgM3).toBe(before.segments[0].fluidDensityKgM3);
    expect(draft.segments[0].operatingPressurePa).toBe(before.segments[0].operatingPressurePa);
    expect(draft.nodes.map(n=>[n.id,n.supports])).toEqual(before.nodes.map(n=>[n.id,n.supports]));
    expect(net).toEqual(before);
  });
  it("does not disconnect a branch or fabricate a missing segment",()=>{
    const net=structuredClone(original);
    net.segments.push({...net.segments[0],id:"branch",startNodeId:"n2",endNodeId:"n3"});
    expect(syncPreviewIntoPipingNetwork(net,"fit",control,"s1")).toBe(net);
    expect(syncPreviewIntoPipingNetwork(net,"fit",control,"absent")).toBe(net);
    expect(syncPreviewIntoPipingNetwork(original,"fit",{...control,route_z_m:9},"s1")).toBe(original);
    const empty={...original,segments:[]};
    expect(syncPreviewIntoPipingNetwork(empty,"fit",control)).toBe(empty);
  });
  it("retains attachment and host identities",()=>{
    const draft=syncPreviewIntoPipingNetwork(original,"thermowell_ptc193",{...INITIAL_EMPIRICAL_INPUTS.thermowell_ptc193,insertion_m:0.29},"s1");
    expect(draft.nodes[3].thermowell?.lengthMm).toBeCloseTo(290);
    expect(draft.nodes[3].thermowell?.hostSegmentId).toBe("s1");
    expect(draft.nodes[2].deadLeg).toEqual(original.nodes[2].deadLeg);
    expect(draft.segments).toEqual(original.segments);
  });
  it("keeps signed loading and unassessed mechanisms out of FIT",()=>{
    const input=INITIAL_MECHANISM_INPUTS.mechanical;
    const calc=(load_n:number)=>evaluateWorkspaceMethod("mechanical",{...input,load_n});
    const a=calc(-5000),b=calc(5000);
    expect(a.methodId).toBe("mechanical");
    expect(a.lof).toBeNull();
    expect(a.values.bending_stress_mpa).toBeLessThan(0);
    expect(b.values.bending_stress_mpa).toBeGreaterThan(0);
    const slug=evaluateWorkspaceMethod("multiphase_slug",{...INITIAL_MECHANISM_INPUTS.multiphase_slug,holdup:1.1});
    expect(slug.values.elbow_slug_force_n).toBeUndefined();
  });
  it("respects bore, station, take-out, tangent plane and full hydraulic reach",()=>{
    const p=buildEmpirical3dPreview("fip_t26",{span_m:6,length_m:0.32,station_frac:0.35,diameter_m:0.043,main_id_m:0.21});
    expect(p.network.segments[2].a[0]).toBeCloseTo(2.1);
    expect(p.network.segments[2].b[2]).toBeCloseTo(0.32);
    expect(p.network.segments[2].od).toBe(0.043);
    const t=buildEmpirical3dPreview("transient",{reach_m:100,pipe_id_m:0.25});
    expect(t.network.segments[0].b[0]).toBe(100);
    const e=buildEmpirical3dPreview("b313_elbow",{bend_plane:"XY",bend_angle_deg:90,bend_radius_m:0.32});
    expect(e.network.segments[0].b[1]).toBeCloseTo(0.32);
  });
  it("retains reported dimensions, preserves user units and never guesses the missing diameter",()=>{
    const engine=new EmpiricalEngine();
    const input=INITIAL_EMPIRICAL_INPUTS.fit;
    const us=engine.convertFitUnits(input,"US");
    expect(us.span_m).toBeCloseTo(6.4/0.3048);
    expect(engine.convertFitUnits(us,"SI").id_m).toBeCloseTo(0.1541);
    expect(normalizeCoupledGeometry("fit",{},"span_m",3)).toEqual({span_m:3});
  });
  it("keeps signed evidence separate from fatigue amplitude",async()=>{
    const {parseShearEvidence}=await import("../src/ui/empirical/ShearEvidence");
    const header="case,key,shell,x6\n";
    const rows=parseShearEvidence(header+"A,outer,-2,3\nB,inner,0,-1");
    expect(rows.map(r=>r.opposite)).toEqual([true,false]);
    expect(rows[0].shell).toBe(-2);
    expect(()=>parseShearEvidence(header+"A,outer,,1")).toThrow();
  });
});
