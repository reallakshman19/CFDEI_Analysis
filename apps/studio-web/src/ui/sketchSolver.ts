import type { Vec2 } from "@g3d/core-contracts";

export type SketchConstraint =
  | { id: string; kind: "horizontal"; a: number; b: number }
  | { id: string; kind: "vertical"; a: number; b: number }
  | { id: string; kind: "distance"; a: number; b: number; lengthM: number }
  | { id: string; kind: "fix"; index: number; target: Vec2 };

export interface SketchSolveResult {
  points: Vec2[];
  converged: boolean;
  iterations: number;
  maxResidual: number;
  signedAreaM2: number;
}

export function polygonSignedArea(points: readonly Vec2[]): number {
  let sum = 0;
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    sum += x0 * y1 - x1 * y0;
  }
  return 0.5 * sum;
}

/** Ensures counter-clockwise winding for consistent outward B-Rep extrude/revolve normals */
export function ensureCcwLoop(points: readonly Vec2[]): Vec2[] {
  const copy = points.map(([x, y]) => [x, y] as Vec2);
  if (polygonSignedArea(copy) < 0) copy.reverse();
  return copy;
}

export function makeRectangleLoop(widthM: number, heightM: number, cx = 0, cy = 0): Vec2[] {
  const hw = Math.abs(widthM) * 0.5;
  const hh = Math.abs(heightM) * 0.5;
  return [
    [cx - hw, cy - hh],
    [cx + hw, cy - hh],
    [cx + hw, cy + hh],
    [cx - hw, cy + hh],
  ];
}

export function makeCirclePolygonLoop(radiusM: number, segments = 32, cx = 0, cy = 0): Vec2[] {
  const r = Math.max(1e-5, Math.abs(radiusM));
  const n = Math.max(8, Math.min(128, Math.round(segments)));
  const pts: Vec2[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (2 * Math.PI * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

export function makeLBracketLoop(widthM: number, heightM: number, thicknessM: number): Vec2[] {
  const w = Math.max(1e-4, widthM);
  const h = Math.max(1e-4, heightM);
  const t = Math.min(w * 0.45, h * 0.45, Math.max(1e-4, thicknessM));
  return [
    [0, 0],
    [w, 0],
    [w, t],
    [t, t],
    [t, h],
    [0, h],
  ];
}

/**
 * Iterative nonlinear projection solver for 2D sketch constraints
 * (Horizontal, Vertical, Distance, Fixed-Point).
 */
export function solveSketchConstraints(
  seedPoints: readonly Vec2[],
  constraints: readonly SketchConstraint[],
  tolerance = 1e-7,
  maxIterations = 80
): SketchSolveResult {
  const pts: Vec2[] = seedPoints.map(([x, y]) => [x, y]);
  const n = pts.length;
  if (n < 3) {
    return { points: pts, converged: false, iterations: 0, maxResidual: Infinity, signedAreaM2: 0 };
  }

  let maxRes = 0;
  let iter = 0;

  for (iter = 1; iter <= maxIterations; iter += 1) {
    maxRes = 0;

    for (const c of constraints) {
      if (c.kind === "fix") {
        if (c.index < 0 || c.index >= n) continue;
        const dx = c.target[0] - pts[c.index][0];
        const dy = c.target[1] - pts[c.index][1];
        maxRes = Math.max(maxRes, Math.hypot(dx, dy));
        pts[c.index][0] = c.target[0];
        pts[c.index][1] = c.target[1];
      } else if (c.kind === "horizontal") {
        if (c.a < 0 || c.a >= n || c.b < 0 || c.b >= n) continue;
        const dy = pts[c.b][1] - pts[c.a][1];
        maxRes = Math.max(maxRes, Math.abs(dy));
        const midY = 0.5 * (pts[c.a][1] + pts[c.b][1]);
        pts[c.a][1] = midY;
        pts[c.b][1] = midY;
      } else if (c.kind === "vertical") {
        if (c.a < 0 || c.a >= n || c.b < 0 || c.b >= n) continue;
        const dx = pts[c.b][0] - pts[c.a][0];
        maxRes = Math.max(maxRes, Math.abs(dx));
        const midX = 0.5 * (pts[c.a][0] + pts[c.b][0]);
        pts[c.a][0] = midX;
        pts[c.b][0] = midX;
      } else if (c.kind === "distance") {
        if (c.a < 0 || c.a >= n || c.b < 0 || c.b >= n || c.lengthM <= 0) continue;
        const dx = pts[c.b][0] - pts[c.a][0];
        const dy = pts[c.b][1] - pts[c.a][1];
        const dist = Math.hypot(dx, dy);
        const err = dist - c.lengthM;
        maxRes = Math.max(maxRes, Math.abs(err));
        const ux = dist > 1e-12 ? dx / dist : 1;
        const uy = dist > 1e-12 ? dy / dist : 0;
        const corr = 0.5 * err;
        pts[c.a][0] += corr * ux;
        pts[c.a][1] += corr * uy;
        pts[c.b][0] -= corr * ux;
        pts[c.b][1] -= corr * uy;
      }
    }

    if (maxRes <= tolerance) break;
  }

  return {
    points: pts,
    converged: maxRes <= tolerance,
    iterations: iter,
    maxResidual: maxRes,
    signedAreaM2: polygonSignedArea(pts),
  };
}
