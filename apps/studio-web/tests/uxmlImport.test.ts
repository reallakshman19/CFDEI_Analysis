import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { EiAviffEngine, evaluatePipingNetwork, exportPipingNetworkToUxml, parseUxmlToPipingNetwork } from "@g3d/ei-aviff";
import { describe, expect, it } from "vitest";
import { parsePipingImportFile } from "../src/ui/piping/pipingFileImporters";
import { createBlankAivFivNetwork, extrudePipeRun } from "../src/ui/piping/aivFivNetworkOps";

const UXML_FIXTURES = resolve(__dirname, "fixtures/uxml");

describe("UXML Topology Import, Export & Legacy Parity", () => {
  it("parses legacy small-nonuniform.uxml with Z-up mm -> Y-up m transform, tee, and host-split supports", () => {
    const fixturePath = resolve(UXML_FIXTURES, "small-nonuniform.uxml");
    const xml = readFileSync(fixturePath, "utf-8");
    const res = parseUxmlToPipingNetwork(xml, "small-nonuniform.uxml");

    expect(res.dialect).toBe("uxml-topology-v1");
    expect(res.meta.schemaVersion).toBe("uxml-topology-v1");
    expect(res.meta.axes.storedUp).toBe("+Z");
    expect(res.meta.axes.storedUnit).toBe("mm");
    expect(res.meta.supportCount).toBe(2);
    expect(res.meta.unresolvedSupportCount).toBe(0);

    // TEE-1 CP at (2143, 0, 0) mm -> (2.143, 0, 0) m, BP at (2143, 143, 0) mm -> (2.143, 0, -0.143) m
    const tee = res.network.nodes.find((n) => n.kind === "tee");
    expect(tee).toBeDefined();
    expect(tee?.positionM[0]).toBeCloseTo(2.143, 3);
    expect(tee?.branchOdMm).toBeCloseTo(114.3, 1);

    // Supports S-MAIN (on MAIN-B) and S-BR (on BR-2) should split host pipes cleanly
    expect(res.network.nodes.some((n) => n.kind === "guide" && n.label.includes("S-MAIN"))).toBe(true);
    expect(res.network.nodes.some((n) => n.kind === "guide" && n.label.includes("S-BR"))).toBe(true);
    expect(res.network.segments.some((s) => Math.abs(s.outerDiameterMm - 168.3) < 0.2)).toBe(true);
    expect(res.network.segments.some((s) => Math.abs(s.outerDiameterMm - 114.3) < 0.2)).toBe(true);

    const report = evaluatePipingNetwork(res.network);
    expect(Number.isFinite(report.maxLof)).toBe(true);
  });

  it("parses real WT01_C2.uxml (valves, flanges, reducer, tees, olet, multi-restraint supports) into connected network", () => {
    const wtPath = resolve(UXML_FIXTURES, "WT01_C2.uxml");
    const xml = readFileSync(wtPath, "utf-8");
    const res = parseUxmlToPipingNetwork(xml, "WT01_C2.uxml");

    expect(res.dialect).toBe("uxml-topology-v1");
    expect(res.meta.componentCount).toBeGreaterThan(20);
    expect(res.meta.supportCount).toBe(11);
    expect(res.network.nodes.some((n) => n.kind === "anchor")).toBe(true);
    expect(res.network.nodes.some((n) => n.kind === "tee")).toBe(true);
    expect(res.network.nodes.some((n) => n.kind === "valve")).toBe(true);
    expect(res.network.nodes.some((n) => n.kind === "reducer")).toBe(true);
    expect(res.network.segments.length).toBeGreaterThanOrEqual(20);

    const report = evaluatePipingNetwork(res.network);
    expect(Number.isFinite(report.maxLof)).toBe(true);
    expect(Object.keys(report.segmentResults)).toHaveLength(res.network.segments.length);
  });

  it("parses bundled engineering.uxml and flags VISUAL_CORNER_ONLY elbow diagnostics", () => {
    const xml = readFileSync(resolve(UXML_FIXTURES, "engineering.uxml"), "utf-8");
    const res = parseUxmlToPipingNetwork(xml, "engineering.uxml");

    expect(res.meta.visualElbowCount).toBeGreaterThanOrEqual(3);
    expect(res.meta.diagnostics.some((d) => d.code === "VISUAL_CORNER_ONLY")).toBe(true);
    expect(res.network.nodes.some((n) => n.kind === "elbow")).toBe(true);
  });

  it("parses legacy sample_piping_topology.xml (<PipingSystem> dialect)", () => {
    const xmlPath = resolve(UXML_FIXTURES, "sample_piping_topology.xml");
    const xml = readFileSync(xmlPath, "utf-8");
    const res = parseUxmlToPipingNetwork(xml, "sample_piping_topology.xml");

    expect(res.dialect).toBe("piping-system-xml");
    expect(res.network.name).toBe("Topsides-Gas-Compression");
    expect(res.network.nodes.length).toBeGreaterThanOrEqual(2);
    expect(res.network.segments.length).toBeGreaterThanOrEqual(1);
    expect(res.network.segments[0].outerDiameterMm).toBeCloseTo(323.8, 1);
  });

  it("round-trips PipingNetworkSpec + EI attachments via exportUxml -> parseUxml and parsePipingImportFile", async () => {
    const engine = new EiAviffEngine();
    const base = createBlankAivFivNetwork("UXML RoundTrip Spec");
    const { network: net1, newNodeId: n2 } = extrudePipeRun(base, {
      fromNodeId: "n_origin",
      deltaM: [6, 0, 0],
      endLabel: "DL-1",
      endKind: "dead_leg",
      npsLabel: "10\"",
      schedule: "40",
      outerDiameterMm: 273.1,
      wallThicknessMm: 9.27,
      fluidPhase: "gas",
      fluidDensityKgM3: 24,
      fluidVelocityMs: 36,
      speedOfSoundMs: 440,
      fluidViscosityPaS: 1.8e-5,
      operatingPressurePa: 42e5,
      supportClass: "medium_stiff",
    });
    const { network: net2 } = extrudePipeRun(net1, {
      fromNodeId: n2,
      deltaM: [0, 3, -2],
      endLabel: "G-End",
      endKind: "guide",
      npsLabel: "10\"",
      schedule: "40",
      outerDiameterMm: 273.1,
      wallThicknessMm: 9.27,
      fluidPhase: "gas",
      fluidDensityKgM3: 24,
      fluidVelocityMs: 36,
      speedOfSoundMs: 440,
      fluidViscosityPaS: 1.8e-5,
      operatingPressurePa: 42e5,
      supportClass: "medium_stiff",
    });

    const beforeReport = engine.evaluateNetwork(net2);
    const uxmlText = exportPipingNetworkToUxml(net2);
    expect(uxmlText).toContain('schemaVersion="uxml-topology-v1"');

    const file = new File([uxmlText], "roundtrip.uxml", { type: "application/xml" });
    const imported = await parsePipingImportFile(file, engine);
    expect(imported?.kind).toBe("uxml");
    if (imported?.kind === "uxml") {
      expect(imported.net.segments).toHaveLength(2);
      expect(imported.net.segments[0].fluidDensityKgM3).toBe(24);
      expect(imported.net.segments[0].fluidViscosityPaS).toBe(1.8e-5);
      expect(imported.net.segments[0].operatingPressurePa).toBeCloseTo(42e5, -1);
      const afterReport = engine.evaluateNetwork(imported.net);
      expect(afterReport.maxLof).toBeCloseTo(beforeReport.maxLof, 3);
      expect(imported.net.nodes.some((n) => n.acousticSource)).toBe(true);
      expect(imported.net.nodes.some((n) => n.deadLeg)).toBe(true);
    }
  });

  it("rejects DTD/ENTITY injection, XML namespaces, prototype pollution keys, and flags exportLocks", () => {
    expect(() =>
      parseUxmlToPipingNetwork('<!DOCTYPE u [<!ENTITY x SYSTEM "file:///etc/passwd">]><UXML/>')
    ).toThrow(/DTD|ENTITY/i);

    expect(() =>
      parseUxmlToPipingNetwork('<UXML xmlns="http://evil" schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL"/>')
    ).toThrow(/namespace/i);

    expect(() =>
      parseUxmlToPipingNetwork(
        '<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL"><Header data="{&quot;__proto__&quot;:1}"/><Units data="{}"/><Adapter data="{}"/></UXML>'
      )
    ).toThrow(/prototype/i);

    const lockedXml = `<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">
      <Header data="{&quot;modelId&quot;:&quot;Locked&quot;,&quot;axes&quot;:{&quot;version&quot;:&quot;uxml-axes/1&quot;,&quot;stored&quot;:{&quot;up&quot;:&quot;+Z&quot;,&quot;unit&quot;:&quot;mm&quot;}}}"/>
      <Units data="{&quot;pressure&quot;:&quot;kPa&quot;}"/>
      <Adapter data="{}"/>
      <Components><Item data="{&quot;id&quot;:&quot;P1&quot;,&quot;type&quot;:&quot;PIPE&quot;,&quot;bore&quot;:150,&quot;rawAttributes&quot;:{&quot;CFDEI-AUTHORED&quot;:true},&quot;derived&quot;:{&quot;engineeringGeometry&quot;:{&quot;odMm&quot;:168.3,&quot;wallThicknessMm&quot;:7.11}}}"/></Components>
      <Anchors>
        <Item data="{&quot;id&quot;:&quot;P1:EP1&quot;,&quot;componentId&quot;:&quot;P1&quot;,&quot;role&quot;:&quot;EP1&quot;,&quot;point&quot;:{&quot;x&quot;:0,&quot;y&quot;:0,&quot;z&quot;:0}}"/>
        <Item data="{&quot;id&quot;:&quot;P1:EP2&quot;,&quot;componentId&quot;:&quot;P1&quot;,&quot;role&quot;:&quot;EP2&quot;,&quot;point&quot;:{&quot;x&quot;:4000,&quot;y&quot;:0,&quot;z&quot;:0}}"/>
      </Anchors>
      <Segments><Item data="{&quot;id&quot;:&quot;P1:SEG&quot;,&quot;componentId&quot;:&quot;P1&quot;,&quot;type&quot;:&quot;PIPE_AXIS&quot;,&quot;startAnchorId&quot;:&quot;P1:EP1&quot;,&quot;endAnchorId&quot;:&quot;P1:EP2&quot;}"/></Segments>
      <RayEvidence><Item data="{&quot;id&quot;:&quot;R1&quot;}"/></RayEvidence>
      <CustomUnknownTag/>
    </UXML>`;
    const res = parseUxmlToPipingNetwork(lockedXml, "locked.uxml");
    expect(res.meta.exportLocks.length).toBeGreaterThanOrEqual(2);
    expect(res.meta.diagnostics.some((d) => d.code === "EXPORT_LOCK")).toBe(true);
  });
});
