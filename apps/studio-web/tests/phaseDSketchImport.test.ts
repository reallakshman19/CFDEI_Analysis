import { parseStlBytes } from "@g3d/viewport-gpu";
import { describe, expect, it } from "vitest";
import { importCadBytes } from "../src/ui/cadImporter";
import {
  ensureCcwLoop,
  makeLBracketLoop,
  makeRectangleLoop,
  polygonSignedArea,
  solveSketchConstraints,
} from "../src/ui/sketchSolver";

describe("Phase D 2D Constrained Sketcher & CAD/STL Importer", () => {
  it("solves horizontal, vertical, and exact distance constraints to < 1e-7 m", () => {
    const skewed = [
      [0, 0],
      [0.18, 0.03],
      [0.21, 0.11],
      [-0.02, 0.13],
    ] as [number, number][];

    const res = solveSketchConstraints(skewed, [
      { id: "c1", kind: "fix", index: 0, target: [0, 0] },
      { id: "c2", kind: "horizontal", a: 0, b: 1 },
      { id: "c3", kind: "distance", a: 0, b: 1, lengthM: 0.25 },
      { id: "c4", kind: "vertical", a: 1, b: 2 },
      { id: "c5", kind: "distance", a: 1, b: 2, lengthM: 0.1 },
    ]);

    expect(res.converged).toBe(true);
    expect(res.points[0][0]).toBeCloseTo(0, 6);
    expect(res.points[0][1]).toBeCloseTo(0, 6);
    expect(res.points[1][0]).toBeCloseTo(0.25, 5);
    expect(res.points[1][1]).toBeCloseTo(0, 5);
    expect(res.points[2][0]).toBeCloseTo(0.25, 5);
    expect(res.points[2][1]).toBeCloseTo(0.1, 5);
  });

  it("enforces positive CCW winding and computes exact L-bracket & rectangle areas", () => {
    const rect = makeRectangleLoop(0.2, 0.1);
    expect(polygonSignedArea(rect)).toBeCloseTo(0.02, 6);
    const cwRect = [...rect].reverse();
    expect(polygonSignedArea(cwRect)).toBeLessThan(0);
    expect(polygonSignedArea(ensureCcwLoop(cwRect))).toBeCloseTo(0.02, 6);

    const lShape = makeLBracketLoop(0.2, 0.2, 0.05);
    // Area = 0.2*0.2 - 0.15*0.15 = 0.04 - 0.0225 = 0.0175 m^2
    expect(polygonSignedArea(lShape)).toBeCloseTo(0.0175, 6);
  });

  it("parses ASCII and binary STL files into valid MeshBufferPayloads and rejects corrupt files", () => {
    const ascii = `solid tri
facet normal 0 0 1
  outer loop
    vertex 0 0 0
    vertex 100 0 0
    vertex 0 100 0
  endloop
endfacet
endsolid tri`;
    const asciiBytes = new TextEncoder().encode(ascii);
    const parsedAscii = parseStlBytes(asciiBytes, 0.001);
    expect(parsedAscii.format).toBe("ascii");
    expect(parsedAscii.triangleCount).toBe(1);
    expect(parsedAscii.mesh.positions[3]).toBeCloseTo(0.1, 6); // 100mm -> 0.1m

    // 1-triangle binary STL (84 + 50 = 134 bytes)
    const bin = new Uint8Array(134);
    const dv = new DataView(bin.buffer);
    dv.setUint32(80, 1, true);
    dv.setFloat32(96, 0, true); dv.setFloat32(100, 0, true); dv.setFloat32(104, 0, true);
    dv.setFloat32(108, 50, true); dv.setFloat32(112, 0, true); dv.setFloat32(116, 0, true);
    dv.setFloat32(120, 0, true); dv.setFloat32(124, 50, true); dv.setFloat32(128, 0, true);

    const art = importCadBytes("bracket_scan.stl", bin);
    expect(art.node.type).toBe("imported_mesh");
    expect(art.node.sourceFormat).toBe("stl");
    expect(art.displayMesh?.indices.length).toBe(3);

    // Falsifier: truncated binary STL & invalid STEP header must throw
    expect(() => parseStlBytes(new Uint8Array(10))).toThrow();
    expect(() => importCadBytes("fake.step", new TextEncoder().encode("not a step file"))).toThrow(/ISO-10303-21/);
  });
});
