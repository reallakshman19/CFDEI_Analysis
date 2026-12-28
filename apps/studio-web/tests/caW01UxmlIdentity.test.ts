import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { exportPipingNetworkToUxml, parseUxmlToPipingNetwork, evaluatePipingNetwork } from "@g3d/ei-aviff";
import type { PipingNetworkSpec } from "@g3d/core-contracts";

const fixtures = ["WT01_C2.uxml", "engineering.uxml", "small-nonuniform.uxml"];
const load = (name: string) => parseUxmlToPipingNetwork(
  readFileSync(resolve(__dirname, "fixtures/uxml", name), "utf8"), name,
);
const byId = <T extends { id: string }>(entities: readonly T[]) =>
  [...entities].sort((a, b) => a.id.localeCompare(b.id));
const view = (network: PipingNetworkSpec) => ({
  nodes: byId(network.nodes),
  segments: byId(network.segments),
});
const diagKey = (d: { code: string; recordId?: string; message: string }) =>
  [d.code, d.recordId ?? "", d.message].join("|");

describe("CA-W01 semantic UXML roundtrip", () => {
  for (const name of fixtures) {
    it(`${name}: preserves projected geometry, fitting identity, connectivity, inputs and diagnostic provenance`, () => {
      const first = load(name);
      const xml = exportPipingNetworkToUxml(first.network);
      const second = parseUxmlToPipingNetwork(xml, name);
      expect(view(second.network)).toEqual(view(first.network));
      const before = first.meta.diagnostics.map(diagKey);
      const after = second.meta.diagnostics.map(diagKey);
      for (const witness of before) expect(after).toContain(witness);
      expect(second.meta.visualElbowCount).toEqual(first.meta.visualElbowCount);
      expect(second.meta.sourceProjection?.componentCount).toEqual(first.meta.componentCount);
      const third = parseUxmlToPipingNetwork(exportPipingNetworkToUxml(second.network),name);
      expect(third.meta.sourceProjection).toEqual(second.meta.sourceProjection);
      expect(view(third.network)).toEqual(view(first.network));
      if (name === "WT01_C2.uxml") {
        const supportRows = first.network.nodes.flatMap(n=>n.sourceSupports??[]);
        expect(supportRows).toHaveLength(11);
        expect(first.network.nodes.filter(n=>n.sourceSupports?.length && !first.network.segments.some(s=>s.startNodeId===n.id||s.endNodeId===n.id))).toHaveLength(0);
        expect(supportRows.some(r=>r.sourceKind==="REST")).toBe(true);
        expect(supportRows.some(r=>r.sourceKind==="SPRING")).toBe(true);
        expect(supportRows.some(r=>r.sourceKind==="LINESTOP")).toBe(true);
      }
      const ra = evaluatePipingNetwork(first.network);
      const rb = evaluatePipingNetwork(second.network);
      expect(rb.segmentResults).toEqual(ra.segmentResults);
      expect(rb.nodeResults).toEqual(ra.nodeResults);
    });
  }

  it("keeps coincident but intentionally disconnected network nodes distinct", () => {
    const base = load("small-nonuniform.uxml").network;
    const pipe = base.segments[0];
    const a = base.nodes.find((node) => node.id === pipe.startNodeId)!;
    const b = base.nodes.find((node) => node.id === pipe.endNodeId)!;
    const model: PipingNetworkSpec = {
      ...base,
      name: "Independent coincident pipe endpoints",
      nodes: [
        { ...a, id: "a", kind: "free" },
        { ...b, id: "b", kind: "free" },
        { ...a, id: "c", label: "Coincident but separate", kind: "free" },
        { ...b, id: "d", label: "Independent terminal", positionM: [b.positionM[0], b.positionM[1] + 1, b.positionM[2]], kind: "free" },
      ],
      segments: [
        { ...pipe, id: "one", startNodeId: "a", endNodeId: "b" },
        { ...pipe, id: "two", startNodeId: "c", endNodeId: "d" },
      ],
      uxmlMeta: undefined,
    };
    const imported = parseUxmlToPipingNetwork(exportPipingNetworkToUxml(model), "coincident.uxml");
    expect(view(imported.network)).toEqual(view(model));
    expect(imported.network.nodes.some((n) => n.kind === "anchor")).toBe(false);
  });
});
