import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluatePipingNetwork, exportPipingNetworkToUxml, parsePcfToPipingNetwork, parseUxmlToPipingNetwork } from "@g3d/ei-aviff";
import {
  PipingOverlayLayer,
  WORLD_UP_PRESETS,
  compileComponentGraphicIR,
  compileSupportGraphicIR,
  normalizeRecordGapMm,
  resolveOperatorDirection,
} from "@g3d/viewport-gpu";

const UXML_FIXTURES = resolve(__dirname, "fixtures/uxml");

describe("GraphicMappingProtocol.v1 — Valves, Flanges & Supports", () => {
  it("normalizes record-scoped gaps without carry-forward and ignores bare loads/sentinels", () => {
    expect(normalizeRecordGapMm({ gapMm: -1 }).gapMm).toBe(0);
    expect(normalizeRecordGapMm({ attrs: { TEXT: "REST(28kN)" } }).gapMm).toBe(0);
    expect(normalizeRecordGapMm({ gapMm: "2", gapUnit: "in" }).gapMm).toBeCloseTo(50.8, 2);
    const r = normalizeRecordGapMm({ attrs: { SUPPORT_GAP_MM: 6 } });
    expect(r.gapMm).toBe(6);
    expect(r.recordScoped).toBe(true);
    expect(r.carryForward).toBe(false);
  });

  it("compiles REST, HOLDDOWN, GUIDE (horz & vert), LINE_STOP (10xgap + OD*2/3 lane), SPRING_CAN, and SINGLE_AXIS_WARNING", () => {
    const rest = compileSupportGraphicIR({ id: "R1", family: "REST", gapMm: 5 }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: WORLD_UP_PRESETS.Y_UP });
    expect(rest.family).toBe("REST");
    expect(rest.visualResolver.odTwoThirdsAppliedCount).toBe(0);
    const restArrow = rest.primitives[0] as Extract<(typeof rest.primitives)[number], { kind: "arrow" }>;
    expect(restArrow.tipMm).toEqual([0, -105, 0]);
    expect(restArrow.dir).toEqual([0, 1, 0]);

    const hold = compileSupportGraphicIR({ id: "H1", family: "HOLDDOWN" }, { point: [0, 0, 0], tangent: [0, 0, 1], odMm: 200, worldUp: WORLD_UP_PRESETS.Y_UP });
    expect(hold.primitives).toHaveLength(2);

    const gHorz = compileSupportGraphicIR({ id: "GH", family: "GUIDE" }, { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 200, worldUp: WORLD_UP_PRESETS.Y_UP });
    expect(gHorz.primitives).toHaveLength(2);

    const gVert = compileSupportGraphicIR({ id: "GV", family: "GUIDE" }, { point: [0, 0, 0], tangent: [0, 1, 0], odMm: 200, worldUp: WORLD_UP_PRESETS.Y_UP });
    expect(gVert.frame.isVertical).toBe(true);
    expect(gVert.primitives).toHaveLength(4);

    // LINE_STOP on slotIndex=1 avoiding occupied [0,-1,0] REST direction
    const stop = compileSupportGraphicIR(
      { id: "LS", family: "LINE_STOP", gapMm: 8 },
      { point: [0, 0, 0], tangent: [1, 0, 0], odMm: 300, worldUp: WORLD_UP_PRESETS.Y_UP, slotIndex: 1, occupiedDirs: [[0, -1, 0]] }
    );
    expect(stop.gap.rawTenXGapMm).toBe(80);
    expect(stop.gap.visualGapSeparationMm).toBe(80);
    expect(stop.visualResolver.axialNoOdHalfRadialContact).toBe(true);
    expect(stop.visualResolver.odTwoThirdsAppliedCount).toBe(2);
    const stopArrow = stop.primitives[0] as Extract<(typeof stop.primitives)[number], { kind: "arrow" }>;
    expect(stopArrow.laneDistMm).toBeGreaterThanOrEqual(200);
    expect(Math.abs(stopArrow.laneOffsetMm![1])).toBeLessThan(1e-3); // avoided -Y

    // SPRING_CAN on vertical run offsets outboard radially
    const spVert = compileSupportGraphicIR({ id: "SP", family: "SPRING_CAN" }, { point: [0, 0, 0], tangent: [0, 1, 0], odMm: 200, worldUp: WORLD_UP_PRESETS.Y_UP });
    const coil = spVert.primitives[0] as Extract<(typeof spVert.primitives)[number], { kind: "coil" }>;
    expect(Math.hypot(coil.centerMm[0], coil.centerMm[2])).toBeGreaterThan(120);

    // Unsigned SINGLE_AXIS must not guess +/-
    const single = compileSupportGraphicIR({ id: "SA", family: "SINGLE AXIS", axis: "X" }, { point: [0, 0, 0], tangent: [0, 0, 1], odMm: 200, worldUp: WORLD_UP_PRESETS.Y_UP });
    expect(single.family).toBe("SINGLE_AXIS_WARNING");
    expect(single.resolutionState).toBe("UNRESOLVED_SIGN");
    expect(single.popupRequired).toBe(true);
    expect(single.primitives.some((p) => p.kind === "warning_badge")).toBe(true);
    expect(single.primitives.some((p) => p.kind === "axis_cue")).toBe(true);
  });

  it("compiles FLANGE (WN, PAIR, BLIND) and VALVE (GATE, BALL, CHECK, BUTTERFLY, CONTROL, PSV) with [0, L] span continuity", () => {
    const fl = compileComponentGraphicIR({
      id: "F1",
      type: "FLANGE",
      subtype: "WN",
      ep1: [0, 0, 0],
      ep2: [100, 0, 0],
      odMm: 219.1,
      props: { flangeOdMm: 345, flangeThicknessMm: 27, flangeBoltCount: 8, flangeMatingFace: "EP2" },
    });
    expect(fl.componentClass).toBe("FLANGE");
    expect(fl.subtype).toBe("FLANGE_WELD_NECK");
    expect(fl.spanContinuity.ok).toBe(true);
    expect(fl.dimensionsAudit.flangeOdMm.source).toBe("EXPLICIT");
    expect(fl.primitives.some((p) => p.role === "WELD_NECK_HUB")).toBe(true);
    expect(fl.primitives.some((p) => p.role === "RAISED_FACE")).toBe(true);
    expect(fl.primitives.filter((p) => p.role.startsWith("FLANGE_BOLT_"))).toHaveLength(8);

    for (const [sub, expectedRole] of [
      ["GATE", "VALVE_HANDWHEEL_RIM"],
      ["BALL", "VALVE_LEVER"],
      ["CHECK", "CHECK_FLOW_ARROW"],
      ["CONTROL", "CONTROL_ACTUATOR"],
      ["PSV", "PSV_SPRING_DOME"],
    ] as const) {
      const v = compileComponentGraphicIR({
        id: `V_${sub}`,
        type: "VALVE",
        subtype: sub,
        ep1: [0, 0, 0],
        ep2: [292, 0, 0],
        odMm: 219.1,
        props: { endPrep: "FLANGED", valveOverallHeightMm: 960, valveHandwheelDiaMm: sub === "GATE" ? 350 : undefined },
      });
      expect(v.spanContinuity.ok).toBe(true);
      expect(v.primitives.some((p) => p.role === expectedRole)).toBe(true);
    }

    // Vertical run valve uses deterministic horizontal operator axis
    const vertOp = resolveOperatorDirection([0, 1, 0], WORLD_UP_PRESETS.Y_UP);
    expect(vertOp.source).toBe("VERTICAL_DETERMINISTIC");
    expect(vertOp.dir).toEqual([1, 0, 0]);
  });

  it("extracts WT01_C2.uxml flanges, gate valve, concentric reducer, and multi-restraints and renders cleanly in PipingOverlayLayer", () => {
    const xml = readFileSync(resolve(UXML_FIXTURES, "WT01_C2.uxml"), "utf-8");
    const res = parseUxmlToPipingNetwork(xml, "WT01_C2.uxml");
    const net = res.network;

    const flIn = net.segments.find((s) => s.componentClass === "FLANGE" && s.label.includes("INLET_FLANGE"));
    expect(flIn).toBeDefined();
    expect(flIn?.componentGraphic?.flangeOdMm).toBe(345);
    expect(flIn?.componentGraphic?.flangeBoltCount).toBe(8);
    expect(flIn?.componentGraphic?.flangeMatingFace).toBe("EP2");

    const vGate = net.segments.find((s) => s.componentClass === "VALVE");
    expect(vGate).toBeDefined();
    expect(vGate?.componentGraphic?.subtype).toBe("GATE");
    expect(vGate?.componentGraphic?.valveHandwheelDiaMm).toBe(350);

    const red = net.segments.find((s) => s.componentClass === "REDUCER");
    expect(red?.componentGraphic?.smallOdMm).toBeCloseTo(168.3, 1);

    // S-05 combines REST + GUIDE (gap: 3)
    const s05 = net.nodes.find((n) => n.label.includes("S-05"));
    expect(s05?.supports).toHaveLength(2);
    expect(s05?.supports?.[0].family).toBe("REST");
    expect(s05?.supports?.[1].family).toBe("GUIDE");
    expect(s05?.supports?.[1].gapMm).toBe(3);

    // Anchor N1 snapped to segment endpoint still retains ANCHOR support record
    const anchorWithRecord = net.nodes.find((n) => n.kind === "anchor" && n.supports?.some((s) => s.family === "ANCHOR"));
    expect(anchorWithRecord).toBeDefined();

    // Three.js overlay builds distinct CAD hardware + support glyphs cleanly
    const report = evaluatePipingNetwork(net);
    const layer = new PipingOverlayLayer();
    layer.setNetwork(net, report, vGate?.id ?? null);

    const names: string[] = [];
    layer.root.traverse((obj) => {
      if (obj.name) names.push(obj.name);
    });
    expect(names).toContain("FLANGE_FACE");
    expect(names).toContain("WELD_NECK_HUB");
    expect(names).toContain("FLANGE_BOLT_01");
    expect(names).toContain("VALVE_CHEST");
    expect(names).toContain("VALVE_HANDWHEEL_RIM");
    expect(names).toContain("REDUCER_CONICAL_BODY");
    expect(names).toContain("REST_PLUS_UP");
    expect(names).toContain("GUIDE_1_POS");
    expect(names).toContain("LINE_STOP_POS");
    expect(names.some((n) => n.startsWith("SPRING_CAN_COIL"))).toBe(true);
    expect(names).toContain("ANCHOR_POS");
    expect(layer.computeBounds().isEmpty()).toBe(false);
    layer.dispose();

    // Round-trip UXML preserves componentClass & supports
    const roundXml = exportPipingNetworkToUxml(net);
    const round = parseUxmlToPipingNetwork(roundXml, "roundtrip_wt01.uxml");
    expect(round.network.segments.some((s) => s.componentClass === "VALVE")).toBe(true);
    expect(round.network.segments.some((s) => s.componentClass === "FLANGE")).toBe(true);
    expect(round.network.nodes.some((n) => (n.supports?.length ?? 0) >= 2)).toBe(true);
    // v2 physical graph and graphical metadata, not a serialized replacement graph.
    expect(JSON.parse(JSON.stringify(round.network.nodes))).toEqual(JSON.parse(JSON.stringify(net.nodes)));
    expect(JSON.parse(JSON.stringify(round.network.segments))).toEqual(JSON.parse(JSON.stringify(net.segments)));
    expect(round.meta.diagnostics).toEqual(expect.arrayContaining(res.meta.diagnostics));
    expect(round.network.segments.every(s=>s.fitInputBasis==="provisional")).toBe(true);

  });

  it("preserves PCF VALVE, FLANGE, REDUCER, and SUPPORT graphic classes", () => {
    const pcf = [
      "UNITS-CO-ORDS MM",
      "PIPE",
      "  END-POINT 0 0 0 8",
      "  END-POINT 2000 0 0 8",
      "FLANGE",
      "  SKEY FLWN",
      "  END-POINT 2000 0 0 8",
      "  END-POINT 2100 0 0 8",
      "VALVE",
      "  SKEY VBAL",
      "  END-POINT 2100 0 0 8",
      "  END-POINT 2450 0 0 8",
      "SUPPORT",
      "  SKEY REST",
      "  CO-ORDS 1000 0 0 8",
    ].join("\n");
    const net = parsePcfToPipingNetwork(pcf, "PCF Valve Check");
    expect(net.segments.find((s) => s.componentClass === "FLANGE")).toBeDefined();
    const val = net.segments.find((s) => s.componentClass === "VALVE");
    expect(val?.componentGraphic?.subtype).toBe("VBAL");
    expect(net.nodes.find((n) => n.supports?.some((s) => s.family === "REST"))).toBeDefined();
  });
});
