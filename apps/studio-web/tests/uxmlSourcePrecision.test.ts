import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseUxmlToPipingNetwork } from "@g3d/ei-aviff";
import { uxmlPointToThreeM } from "../../../packages/ei-aviff/src/uxmlModel";

describe("source coordinate precision without manufactured geometry", () => {
  it.each([
    ["Z-up signed", { x: 3877.75, y: -3727.75, z: 3915.85 }, 0.001, "+Z", [3.87775, 3.91585, 3.72775]],
    ["Y-up signed", { x: -3877.75, y: 3727.75, z: -3915.85 }, 0.001, "+Y", [-3.87775, 3.72775, -3.91585]],
    ["meter units", { x: 0.0000123, y: -0.0000234, z: 0.0000345 }, 1, "+Z", [0.0000123, 0.0000345, 0.0000234]],
    ["signed zeros", { x: -0, y: 0, z: -0 }, 0.001, "+Z", [0, 0, 0]],
  ] as const)("%s", (_name, point, scale, up, expected) => {
    const actual = uxmlPointToThreeM(point, scale, up);
    actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 14));
    if (expected.every(v => v === 0)) expect(actual).toEqual([0, 0, 0]);
  });
  it("does not merge sub-grid source positions", () => {
    const a = uxmlPointToThreeM({ x: 0.01, y: 0, z: 0 }, 0.001, "+Z");
    const b = uxmlPointToThreeM({ x: 0.04, y: 0, z: 0 }, 0.001, "+Z");
    expect(b[0] - a[0]).toBeCloseTo(0.00003, 15);
  });
  it("retains four original visual-corner warnings and all source records", () => {
    const raw = readFileSync(resolve(__dirname, "fixtures/uxml/WT01_C2.uxml"), "utf8");
    const parsed = parseUxmlToPipingNetwork(raw, "WT01_C2.uxml");
    expect(parsed.meta.visualElbowCount).toBe(4);
    expect(parsed.meta.diagnostics.filter(d => d.code === "VISUAL_CORNER_ONLY")).toHaveLength(4);
    expect(parsed.meta.anchorCount).toBe(69);
    expect(parsed.meta.supportCount).toBe(11);
    expect(parsed.network.sourceXml).toBeDefined();
  });
});
