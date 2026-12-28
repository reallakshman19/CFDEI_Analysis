import { aabbOverlap, booleanVolumeBounds, checkBooleanVolumeConservation, validateAndExpandFaceGroups } from "@g3d/kernel-occt";
import { describe, expect, it } from "vitest";

describe("Kernel Invariants & Falsifiers", () => {
  it("computes exact LAFEA boolean volume conservation bounds", () => {
    expect(booleanVolumeBounds("union", [2, 3])).toEqual([3, 5]);
    expect(booleanVolumeBounds("subtract", [5, 2])).toEqual([3, 5]);
    expect(booleanVolumeBounds("intersect", [5, 2])).toEqual([0, 2]);
  });

  it("falsifies impossible boolean volume inflation", () => {
    expect(checkBooleanVolumeConservation("subtract", [1.0, 0.25], 0.75).ok).toBe(true);
    expect(checkBooleanVolumeConservation("subtract", [1.0, 0.25], 1.15).ok).toBe(false);
  });

  it("validates contiguous face groups and expands 1-based GPU faceGroupIds", () => {
    const res = validateAndExpandFaceGroups([{ faceId: 0, start: 0, count: 6 }, { faceId: 1, start: 6, count: 6 }], 12);
    expect(res.ok).toBe(true);
    expect(Array.from(res.triFaceIds)).toEqual([1, 1, 2, 2]);
  });

  it("falsifies non-contiguous, overlapping, or incomplete face groups", () => {
    expect(validateAndExpandFaceGroups([{ faceId: 0, start: 0, count: 3 }, { faceId: 1, start: 6, count: 6 }], 12).ok).toBe(false);
    expect(validateAndExpandFaceGroups([{ faceId: 0, start: 0, count: 6 }, { faceId: 0, start: 6, count: 6 }], 12).ok).toBe(false);
    expect(validateAndExpandFaceGroups([{ faceId: 0, start: 0, count: 6 }], 12).ok).toBe(false);
  });

  it("culls separated AABBs and retains touching/overlapping AABBs", () => {
    expect(aabbOverlap([0, 0, 0], [1, 1, 1], [2, 0, 0], [3, 1, 1])).toBe(false);
    expect(aabbOverlap([0, 0, 0], [1, 1, 1], [1, 0, 0], [2, 1, 1])).toBe(true);
  });
});
