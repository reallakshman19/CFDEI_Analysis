import {
  buildWorkplaneBasis,
  cadZUpToYUpMat4,
  cadZUpToYUpVec3,
  composeTransformMat4,
  dotVec3,
  fromMeters,
  lengthVec3,
  multiplyMat4,
  toMeters,
  transformPointMat4,
  workplane2dToWorld3d,
  yUpToCadZUpMat4,
  yUpToCadZUpVec3,
  type Vec3,
  type Workplane3D,
} from "@g3d/core-contracts";
import { describe, expect, it } from "vitest";

describe("M02 Float64 Math3D & Coordinate Frame", () => {
  it("converts display units accurately to and from canonical meters", () => {
    expect(toMeters(1000, "mm")).toBeCloseTo(1, 12);
    expect(toMeters(100, "cm")).toBeCloseTo(1, 12);
    expect(toMeters(1, "m")).toBeCloseTo(1, 12);
    expect(toMeters(10, "in")).toBeCloseTo(0.254, 12);

    expect(fromMeters(2.5, "mm")).toBeCloseTo(2500, 12);
    expect(fromMeters(0.508, "in")).toBeCloseTo(20, 12);
  });

  it("builds an orthonormal Workplane3D basis and projects 2D points into World 3D", () => {
    const wp: Workplane3D = {
      id: "wp_tilted",
      name: "45-deg Ramp",
      origin: [1, 2, 3],
      normal: [0, 1, 1],
      xAxis: [1, 0, 0],
    };

    const basis = buildWorkplaneBasis(wp.origin, wp.normal, wp.xAxis);
    expect(lengthVec3(basis.xAxis)).toBeCloseTo(1, 12);
    expect(lengthVec3(basis.yAxis)).toBeCloseTo(1, 12);
    expect(lengthVec3(basis.zAxis)).toBeCloseTo(1, 12);
    expect(dotVec3(basis.xAxis, basis.yAxis)).toBeCloseTo(0, 12);
    expect(dotVec3(basis.yAxis, basis.zAxis)).toBeCloseTo(0, 12);
    expect(dotVec3(basis.xAxis, basis.zAxis)).toBeCloseTo(0, 12);

    const worldPt = workplane2dToWorld3d(wp, 2, 0, Math.SQRT2);
    expect(worldPt[0]).toBeCloseTo(3, 12);
    expect(worldPt[1]).toBeCloseTo(3, 12);
    expect(worldPt[2]).toBeCloseTo(4, 12);
  });

  it("round-trips Y-up meters <-> CAD Z-up vectors and matrices cleanly", () => {
    const samples: Vec3[] = [
      [1.25, 2.5, -3.75],
      [0, 10, 0],
      [-5, 0, 4.2],
    ];
    for (const p of samples) {
      const zUp = yUpToCadZUpVec3(p);
      expect(zUp).toEqual([p[0], -p[2], p[1]]);
      const back = cadZUpToYUpVec3(zUp);
      expect(back[0]).toBeCloseTo(p[0], 12);
      expect(back[1]).toBeCloseTo(p[1], 12);
      expect(back[2]).toBeCloseTo(p[2], 12);
    }

    const toMmZUp = yUpToCadZUpMat4(1000);
    const backToMetersYUp = cadZUpToYUpMat4(0.001);
    const roundTripMat = multiplyMat4(backToMetersYUp, toMmZUp);
    const pt = transformPointMat4(roundTripMat, [2, 3, -5]);
    expect(pt[0]).toBeCloseTo(2, 12);
    expect(pt[1]).toBeCloseTo(3, 12);
    expect(pt[2]).toBeCloseTo(-5, 12);
  });

  it("composes Transform3D (translation + 90-deg Y rotation + scale) accurately", () => {
    const s = Math.SQRT1_2;
    const mat = composeTransformMat4({
      position: [10, 0, 0],
      rotation: [0, s, 0, s], // +90 deg around Y
      scale: [2, 2, 2],
    });
    const out = transformPointMat4(mat, [1, 0, 0]);
    expect(out[0]).toBeCloseTo(10, 12);
    expect(out[1]).toBeCloseTo(0, 12);
    expect(out[2]).toBeCloseTo(-2, 12);
  });
});
