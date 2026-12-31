import { installPiping } from "@g3d/core-contracts";
import { describe, expect, it } from "vitest";
import {
  automaticIsoRouteAxis,
  DEFAULT_ISO_CAMERA,
  findMagneticIsoNode,
  fitIsoCameraToNodes,
  parseTypedXYZ,
  projectIsoPoint,
  resolveWorkingPlanePoint,
  screenDeltaToWorldAxis,
} from "../src/ui/piping/isoDrawCore";
import {
  computeIsoSupportBasis,
  resolveIsoCanvasLabels,
} from "../src/ui/piping/isoDrawSceneModel";
import {
  applyIsoSectionToSegment,
  assignIsoSupportFamily,
  attachFlangeAtValvePort,
  cascadeLineClassDefaults,
  createIsoOffsetJog,
  deleteIsoEntity,
  extendIsoRoute,
  resolveIsoProcessDefaults,
  resolveStationFraction,
  spliceIsoInlineComponent,
  spliceValveAssembly,
  splitIsoSpanAtStation,
  stretchIsoSegment,
  updateIsoValveSpec,
} from "../src/ui/piping/isoDrawActions";
import { emptyNetwork } from "../src/ui/piping/modelCommands";
import { inspectPipingContinuity } from "../src/ui/piping/topoFixEngine";

describe("3D ISO Draw Port (PipingTools_Analysis -> CFDEI_Analysis)", () => {
  it("projects Y-up isometric coordinates matching 3D viewport triad", () => {
    const vp = { width: 1000, height: 700 };
    const o = projectIsoPoint([0, 0, 0], DEFAULT_ISO_CAMERA, vp);
    const px = projectIsoPoint([2, 0, 0], DEFAULT_ISO_CAMERA, vp);
    const py = projectIsoPoint([0, 2, 0], DEFAULT_ISO_CAMERA, vp);
    const pz = projectIsoPoint([0, 0, 2], DEFAULT_ISO_CAMERA, vp);

    expect(py.y).toBeLessThan(o.y);
    expect(Math.abs(py.x - o.x)).toBeLessThan(0.1);
    expect(px.x).toBeGreaterThan(o.x);
    expect(px.y).toBeGreaterThan(o.y);
    expect(pz.x).toBeLessThan(o.x);
    expect(pz.y).toBeGreaterThan(o.y);
  });

  it("snaps 2D pointer deltas to nearest signed world axis with step quantization", () => {
    const upSnap = screenDeltaToWorldAxis(0, -140, DEFAULT_ISO_CAMERA, { stepM: 0.25 });
    expect(upSnap?.axis).toBe("+Y");
    expect(upSnap?.deltaM[0]).toBe(0);
    expect(upSnap?.deltaM[1]).toBeGreaterThan(1.5);
    expect(upSnap?.deltaM[2]).toBe(0);
    expect(Math.round((upSnap!.lengthM * 100) % 25)).toBe(0);

    const eastSnap = screenDeltaToWorldAxis(130, 75, DEFAULT_ISO_CAMERA, { stepM: 0.5 });
    expect(eastSnap?.axis).toBe("+X");
    expect(Math.round((eastSnap!.lengthM * 10) % 5)).toBe(0);

    const lockedZ = screenDeltaToWorldAxis(120, -20, DEFAULT_ISO_CAMERA, { lockedAxis: "-Z", stepM: 0.25 });
    expect(lockedZ?.axis).toBe("-Z");
    expect(lockedZ?.deltaM[2]).toBeLessThan(0);
  });

  it("derives automatic continuation axis and resolves typed XYZ working planes", () => {
    let net = emptyNetwork();
    const n0 = net.nodes[0].id;
    expect(automaticIsoRouteAxis(net, n0)).toBe("+X");

    const def = resolveIsoProcessDefaults(net);
    const leg1 = extendIsoRoute(net, { fromNodeId: n0, deltaM: [0, 0, -4], defaults: def })!;
    expect(automaticIsoRouteAxis(leg1.net, leg1.activeNodeId)).toBe("-Z");

    const leg2 = extendIsoRoute(leg1.net, { fromNodeId: leg1.activeNodeId!, deltaM: [0, 3, 0], defaults: def })!;
    expect(automaticIsoRouteAxis(leg2.net, leg2.activeNodeId)).toBe("+Y");

    const parsedMm = parseTypedXYZ("2500, 1200, -500", "mm");
    expect(parsedMm).toEqual([2.5, 1.2, -0.5]);
    expect(resolveWorkingPlanePoint([1, 0.8, 2], parsedMm!, { plane: "XZ", gridM: 0.25 })).toEqual([2.5, 0.8, -0.5]);
    expect(resolveWorkingPlanePoint([1, 0.8, 2], parsedMm!, { plane: "XY", gridM: 0.25 })).toEqual([2.5, 1.25, 2]);
  });

  it("fits camera around all nodes and locates magnetic tie nodes", () => {
    const net = emptyNetwork();
    const def = resolveIsoProcessDefaults(net);
    const r1 = extendIsoRoute(net, { fromNodeId: net.nodes[0].id, deltaM: [6, 0, 0], defaults: def })!;
    const r2 = extendIsoRoute(r1.net, { fromNodeId: r1.activeNodeId!, deltaM: [0, 4, 3], defaults: def })!;
    const vp = { width: 900, height: 600 };
    const fitted = fitIsoCameraToNodes(r2.net.nodes, DEFAULT_ISO_CAMERA, vp);
    const proj = r2.net.nodes.map((n) => ({ id: n.id, label: n.label, pt: projectIsoPoint(n.positionM, fitted, vp) }));
    for (const item of proj) {
      expect(item.pt.x).toBeGreaterThan(20);
      expect(item.pt.x).toBeLessThan(vp.width - 20);
      expect(item.pt.y).toBeGreaterThan(20);
      expect(item.pt.y).toBeLessThan(vp.height - 20);
    }
    const targetPt = proj[0].pt;
    const hit = findMagneticIsoNode(targetPt.x + 5, targetPt.y - 4, proj, proj[2].id, 18);
    expect(hit?.id).toBe(proj[0].id);
  });

  it("auto-carves dimensioned 1.5D elbows, splices valves/flanges/reducers cleanly, and creates 5-leg jogs", () => {
    const net0 = emptyNetwork();
    const def = resolveIsoProcessDefaults(net0);
    const s1 = extendIsoRoute(net0, { fromNodeId: net0.nodes[0].id, deltaM: [5, 0, 0], autoFittings: true, defaults: def })!;
    const cornerId = s1.activeNodeId!;
    const s2 = extendIsoRoute(s1.net, { fromNodeId: cornerId, deltaM: [0, 3, 0], autoFittings: true, defaults: def })!;

    const cornerNode = s2.net.nodes.find((n) => n.id === cornerId)!;
    expect(cornerNode.kind).toBe("elbow");
    expect(cornerNode.installed?.kind).toBe("elbow");

    // Splice ASME catalogued Valve on leg 1 + 6" Reducer on outlet leg 2
    const vRes = spliceIsoInlineComponent(s2.net, s2.net.segments[0].id, 0.5, "valve", def)!;
    expect(vRes.net.segments.length).toBe(3);
    const valveNode = vRes.net.nodes.find((n) => n.kind === "valve")!;
    expect(valveNode.installed?.reference).toContain("B16.10");

    const outletSegId = vRes.net.segments[vRes.net.segments.length - 1].id;
    const rRes = spliceIsoInlineComponent(vRes.net, outletSegId, 0.5, "reducer", def, "6")!;
    const redNode = rRes.net.nodes.find((n) => n.kind === "reducer")!;
    expect(redNode.installed?.kind).toBe("reducer");
    const reducedSeg = rRes.net.segments.find((s) => s.startNodeId === redNode.id)!;
    expect(reducedSeg.outerDiameterMm).toBe(168.3);

    // Zero blocking continuity / missing-dimension errors across the whole ISO network
    const layout = installPiping(rRes.net);
    expect(layout.issues).toEqual([]);
    const continuity = inspectPipingContinuity(rRes.net);
    expect(continuity.blockerCount).toBe(0);

    // Stretch first span & verify downstream nodes translate rigidly
    const stretch = stretchIsoSegment(s2.net, s2.net.segments[0].id, 7)!;
    const movedEnd = stretch.net.nodes.find((n) => n.id === s2.activeNodeId)!;
    expect(movedEnd.positionM[0]).toBeCloseTo(7, 3);
    expect(movedEnd.positionM[1]).toBeCloseTo(3, 3);

    // 5-leg offset jog along Z on a 5m span
    const jog = createIsoOffsetJog(s1.net, s1.net.segments[0].id, "Z", 1.2, def)!;
    expect(jog.net.segments.length).toBe(5);
    expect(jog.net.nodes.filter((n) => n.kind === "elbow").length).toBe(4);

    // Hairpin / short leg safety: should NOT place an overflowing elbow if turn > 165° or tangent exceeds span
    const foldback = extendIsoRoute(s1.net, {
      fromNodeId: s1.activeNodeId!,
      deltaM: [-3, 0.2, 0],
      autoFittings: true,
      defaults: def,
    })!;
    expect(foldback.net.nodes.find((n) => n.id === cornerId)?.kind).toBe("free");
    expect(installPiping(foldback.net).issues).toEqual([]);

    // Delete & Source-protection checks
    const del = deleteIsoEntity(jog.net, { kind: "node", id: jog.net.nodes[2].id })!;
    expect(del.net.nodes.length).toBe(jog.net.nodes.length - 1);

    // Flanged Valve Assembly (Start/Centre/End) + Valve-Face Flange + Downstream Spec Cascade
    const lineStart = extendIsoRoute(emptyNetwork(), { fromNodeId: "n_0", deltaM: [6, 0, 0], defaults: def });
    // Safe fallback using emptyNetwork()'s actual first node ID:
    const blank = emptyNetwork();
    const spanA = extendIsoRoute(blank, { fromNodeId: blank.nodes[0].id, deltaM: [6, 0, 0], defaults: def })!;
    const spanB = extendIsoRoute(spanA.net, { fromNodeId: spanA.activeNodeId!, deltaM: [0, 4, 0], defaults: def })!;
    void lineStart;

    const stStart = resolveStationFraction(spanB.net, spanB.net.segments[0], "start", 400);
    const stEnd = resolveStationFraction(spanB.net, spanB.net.segments[0], "end", 400);
    expect(stStart.t).toBeLessThan(0.25);
    expect(stEnd.t).toBeGreaterThan(0.75);

    const asm = spliceValveAssembly(spanB.net, spanB.net.segments[0].id, "centre", def)!;
    expect(asm.net.nodes.filter((n) => n.kind === "flange").length).toBe(2);
    expect(asm.net.nodes.filter((n) => n.kind === "valve").length).toBe(1);
    expect(installPiping(asm.net).issues).toEqual([]);

    const singleV = spliceIsoInlineComponent(spanB.net, spanB.net.segments[0].id, "centre", "valve", def)!;
    const mated = attachFlangeAtValvePort(singleV.net, singleV.activeNodeId!, def, "upstream")!;
    expect(mated.net.nodes.filter((n) => n.kind === "flange").length).toBe(1);
    expect(installPiping(mated.net).issues).toEqual([]);

    const cascaded = applyIsoSectionToSegment(spanB.net, spanB.net.segments[0].id, {
      nps: "10",
      schedule: "40",
      odMm: 273.1,
      wallMm: 9.27,
      source: 'ASME B36.10M 10" Sch 40',
    }, true)!;
    expect(cascaded.net.segments.every((s) => s.outerDiameterMm === 273.1)).toBe(true);

    // Split span, switch valve styles/rating, assign support families, cascade line class, and verify label non-overlap
    const split = splitIsoSpanAtStation(asm.net, asm.net.segments[0].id, 0.4)!;
    expect(split.net.segments.length).toBe(asm.net.segments.length + 1);
    expect(installPiping(split.net).issues).toEqual([]);

    const valveId = asm.net.nodes.find((n) => n.kind === "valve")!.id;
    const ctrl = updateIsoValveSpec(asm.net, valveId, { valveStyle: "ball", ratingClass: 600, flipFlow: true }, def)!;
    const vNode = ctrl.net.nodes.find((n) => n.id === valveId)!;
    expect(vNode.componentGraphic?.subtype).toBe("VALVE_BALL");
    expect(vNode.componentGraphic?.flowDirection).toBe("REVERSE");
    expect(installPiping(ctrl.net).issues).toEqual([]);

    const supNodeId = ctrl.net.nodes.find((n) => n.kind === "free")?.id ?? spanB.activeNodeId!;
    const guideSup = assignIsoSupportFamily(ctrl.net, supNodeId, "GUIDE", 3.5)!;
    expect(guideSup.net.nodes.find((n) => n.id === supNodeId)?.supports?.[0]?.gapMm).toBe(3.5);
    const springSup = assignIsoSupportFamily(guideSup.net, supNodeId, "SPRING_CAN", 0)!;
    expect(springSup.net.nodes.find((n) => n.id === supNodeId)?.supports?.[0]?.family).toBe("SPRING_CAN");

    // Attaching a support to a dimensioned flange must preserve kind="flange" and pass installPiping cleanly
    const flgId = ctrl.net.nodes.find((n) => n.kind === "flange")!.id;
    const flgGuided = assignIsoSupportFamily(ctrl.net, flgId, "GUIDE", 0)!;
    expect(flgGuided.net.nodes.find((n) => n.id === flgId)?.kind).toBe("flange");
    expect(installPiping(flgGuided.net).issues).toEqual([]);

    const lc = cascadeLineClassDefaults(spanB.net, { nps: "12", schedule: "40", ratingClass: 600, designPressureBar: 40 })!;
    expect(lc.net.lineClass?.ratingClass).toBe(600);
    expect(lc.net.segments.every((s) => s.npsLabel === '12"' && s.operatingPressurePa === 40e5)).toBe(true);

    const basis = computeIsoSupportBasis(DEFAULT_ISO_CAMERA);
    expect(Math.hypot(...basis.Y)).toBeGreaterThan(0.5);
    const vp = { width: 900, height: 600 };
    const placed = resolveIsoCanvasLabels(
      [],
      asm.net.nodes.map((n) => ({ id: n.id, label: n.label, node: n, pt: projectIsoPoint(n.positionM, DEFAULT_ISO_CAMERA, vp) })),
      "node",
      valveId,
      vp
    );
    expect(placed.length).toBeGreaterThan(0);

    const protectedNet = {
      ...s2.net,
      nodes: s2.net.nodes.map((n, i) => (i === 0 ? { ...n, sourceAnchorIds: ["SRC-1"] } : n)),
    };
    expect(extendIsoRoute(protectedNet, { fromNodeId: s2.activeNodeId!, deltaM: [0, 0, 2], defaults: def })).toBeNull();
    expect(spliceIsoInlineComponent(protectedNet, s2.net.segments[0].id, 0.5, "flange", def)).toBeNull();
  });
});
