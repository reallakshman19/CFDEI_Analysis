import type { PipingNetworkSpec, PipingNodeSpec, Vec3 } from "@g3d/core-contracts";

export type IsoViewPreset = "iso-ne" | "iso-nw" | "iso-se" | "iso-sw" | "plan" | "front" | "side";
export type IsoSignedAxis = "+X" | "-X" | "+Y" | "-Y" | "+Z" | "-Z";
export type IsoAxisLock = "AUTO" | "X" | "Y" | "Z" | IsoSignedAxis;
export type IsoDraftPlane = "3D" | "XY" | "XZ" | "YZ";

export interface IsoCameraState {
  yawDeg: number;
  pitchDeg: number;
  zoomPxPerM: number;
  panX: number;
  panY: number;
  targetM: Vec3;
}

export interface IsoCameraBasis {
  right: Vec3;
  up: Vec3;
  viewDir: Vec3;
}

export interface IsoViewportSize {
  width: number;
  height: number;
}

export interface IsoProjectedPoint {
  x: number;
  y: number;
  depth: number;
}

export interface IsoDragAxisSnap {
  axis: IsoSignedAxis;
  label: string;
  dir: Vec3;
  lengthM: number;
  lengthMm: number;
  deltaM: Vec3;
  distPx: number;
}

export const ISO_VIEW_PRESETS: Record<IsoViewPreset, { yawDeg: number; pitchDeg: number; label: string }> = {
  "iso-ne": { yawDeg: 45, pitchDeg: 35.264, label: "ISO NE" },
  "iso-nw": { yawDeg: 135, pitchDeg: 35.264, label: "ISO NW" },
  "iso-sw": { yawDeg: 225, pitchDeg: 35.264, label: "ISO SW" },
  "iso-se": { yawDeg: 315, pitchDeg: 35.264, label: "ISO SE" },
  plan: { yawDeg: 0, pitchDeg: 89.9, label: "Plan (Top)" },
  front: { yawDeg: 0, pitchDeg: 0, label: "Front (X-Y)" },
  side: { yawDeg: 90, pitchDeg: 0, label: "Side (Z-Y)" },
};

export const ISO_AXIS_META: Record<IsoSignedAxis, { dir: Vec3; axis: "X" | "Y" | "Z"; sign: 1 | -1; label: string }> = {
  "+X": { dir: [1, 0, 0], axis: "X", sign: 1, label: "+X (East)" },
  "-X": { dir: [-1, 0, 0], axis: "X", sign: -1, label: "-X (West)" },
  "+Y": { dir: [0, 1, 0], axis: "Y", sign: 1, label: "+Y (Up)" },
  "-Y": { dir: [0, -1, 0], axis: "Y", sign: -1, label: "-Y (Down)" },
  "+Z": { dir: [0, 0, 1], axis: "Z", sign: 1, label: "+Z (South)" },
  "-Z": { dir: [0, 0, -1], axis: "Z", sign: -1, label: "-Z (North)" },
};

export const DEFAULT_ISO_CAMERA: IsoCameraState = {
  yawDeg: ISO_VIEW_PRESETS["iso-ne"].yawDeg,
  pitchDeg: ISO_VIEW_PRESETS["iso-ne"].pitchDeg,
  zoomPxPerM: 68,
  panX: 0,
  panY: 0,
  targetM: [0, 0.8, 0],
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Build right-handed Y-up camera basis matching CFDEI 3D solid viewport orientation. */
export function createIsoCameraBasis(cam: IsoCameraState): IsoCameraBasis {
  const yaw = (cam.yawDeg * Math.PI) / 180;
  const pitch = (clamp(cam.pitchDeg, -89.9, 89.9) * Math.PI) / 180;
  const cp = Math.cos(pitch);
  const viewDir: Vec3 = [cp * Math.sin(yaw), Math.sin(pitch), cp * Math.cos(yaw)];
  const right = normalize([Math.cos(yaw), 0, -Math.sin(yaw)]);
  const up = normalize(cross(viewDir, right));
  return { right, up, viewDir };
}

export function projectIsoPoint(pointM: Vec3, cam: IsoCameraState, viewport: IsoViewportSize): IsoProjectedPoint {
  const basis = createIsoCameraBasis(cam);
  const rel: Vec3 = [pointM[0] - cam.targetM[0], pointM[1] - cam.targetM[1], pointM[2] - cam.targetM[2]];
  return {
    x: viewport.width * 0.5 + cam.panX + dot(rel, basis.right) * cam.zoomPxPerM,
    y: viewport.height * 0.5 + cam.panY - dot(rel, basis.up) * cam.zoomPxPerM,
    depth: dot(rel, basis.viewDir),
  };
}

export function fitIsoCameraToNodes(
  nodes: ReadonlyArray<Pick<PipingNodeSpec, "positionM">>,
  cam: IsoCameraState,
  viewport: IsoViewportSize
): IsoCameraState {
  if (!nodes.length) {
    return { ...cam, targetM: [0, 0.8, 0], panX: 0, panY: 0, zoomPxPerM: 68 };
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const n of nodes) {
    const [x, y, z] = n.positionM;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const targetM: Vec3 = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
  const baseCam: IsoCameraState = { ...cam, targetM, panX: 0, panY: 0, zoomPxPerM: 1 };
  const basis = createIsoCameraBasis(baseCam);
  let maxAbsU = 0.5;
  let maxAbsV = 0.5;
  for (const n of nodes) {
    const rel: Vec3 = [n.positionM[0] - targetM[0], n.positionM[1] - targetM[1], n.positionM[2] - targetM[2]];
    maxAbsU = Math.max(maxAbsU, Math.abs(dot(rel, basis.right)));
    maxAbsV = Math.max(maxAbsV, Math.abs(dot(rel, basis.up)));
  }
  const spanU = Math.max(2.4, maxAbsU * 2);
  const spanV = Math.max(2.4, maxAbsV * 2);
  const padW = Math.max(220, viewport.width) * 0.72;
  const padH = Math.max(180, viewport.height) * 0.72;
  const zoom = clamp(Math.min(padW / spanU, padH / spanV), 14, 210);
  return { ...baseCam, zoomPxPerM: Number(zoom.toFixed(2)) };
}

/**
 * Snap a 2D screen pointer drag delta to the nearest cardinal +/-X, +/-Y, +/-Z world axis
 * and quantize length to `stepM` (ported from PipingTools_Analysis screenDeltaToWorldAxis).
 */
export function screenDeltaToWorldAxis(
  dxPx: number,
  dyPx: number,
  cam: IsoCameraState,
  {
    lockedAxis = "AUTO",
    stepM = 0.25,
    minScreenPx = 8,
  }: { lockedAxis?: IsoAxisLock; stepM?: number; minScreenPx?: number } = {}
): IsoDragAxisSnap | null {
  const distPx = Math.hypot(dxPx, dyPx);
  if (distPx < minScreenPx) return null;

  const basis = createIsoCameraBasis(cam);
  const candidates: IsoSignedAxis[] =
    lockedAxis === "X" ? ["+X", "-X"]
    : lockedAxis === "Y" ? ["+Y", "-Y"]
    : lockedAxis === "Z" ? ["+Z", "-Z"]
    : lockedAxis !== "AUTO" ? [lockedAxis]
    : ["+X", "-X", "+Y", "-Y", "+Z", "-Z"];

  let chosen: IsoSignedAxis = candidates[0];
  let bestAlign = -Infinity;
  let chosenProjX = 0;
  let chosenProjY = 0;
  let chosenPxPerM = cam.zoomPxPerM;

  for (const ax of candidates) {
    const d = ISO_AXIS_META[ax].dir;
    const sx = dot(d, basis.right) * cam.zoomPxPerM;
    const sy = -dot(d, basis.up) * cam.zoomPxPerM;
    const pxPerM = Math.hypot(sx, sy);
    if (pxPerM < 4) continue;
    const align = (dxPx * sx + dyPx * sy) / (distPx * pxPerM);
    if (align > bestAlign) {
      bestAlign = align;
      chosen = ax;
      chosenProjX = sx;
      chosenProjY = sy;
      chosenPxPerM = pxPerM;
    }
  }

  const denom = chosenPxPerM * chosenPxPerM;
  if (denom < 1e-6) return null;
  const rawSignedM = (dxPx * chosenProjX + dyPx * chosenProjY) / denom;
  const dir = ISO_AXIS_META[chosen].dir;
  const snapStep = Math.max(0.01, stepM);
  const clampedM = lockedAxis === chosen && rawSignedM < 0 ? snapStep : Math.max(snapStep, Math.abs(rawSignedM));
  const lengthM = Number((Math.round(clampedM / snapStep) * snapStep).toFixed(3));
  const finalM = Math.max(snapStep, lengthM);
  return {
    axis: chosen,
    label: ISO_AXIS_META[chosen].label,
    dir,
    lengthM: finalM,
    lengthMm: Math.round(finalM * 1000),
    deltaM: [
      Number((dir[0] * finalM).toFixed(4)),
      Number((dir[1] * finalM).toFixed(4)),
      Number((dir[2] * finalM).toFixed(4)),
    ],
    distPx: Number(distPx.toFixed(1)),
  };
}

/** Infer continuation axis from the incoming pipe tangent at `nodeId`. */
export function automaticIsoRouteAxis(net: PipingNetworkSpec, nodeId: string | null | undefined): IsoSignedAxis {
  if (!nodeId) return "+X";
  const node = net.nodes.find((n) => n.id === nodeId);
  if (!node) return "+X";
  const inc = net.segments.filter((s) => s.startNodeId === nodeId || s.endNodeId === nodeId);
  if (!inc.length) return "+X";

  const last = inc[inc.length - 1];
  const otherId = last.endNodeId === nodeId ? last.startNodeId : last.endNodeId;
  const other = net.nodes.find((n) => n.id === otherId);
  if (!other) return "+X";

  // Continue outgoing along vector from neighbor -> current active node
  const v: Vec3 = [
    node.positionM[0] - other.positionM[0],
    node.positionM[1] - other.positionM[1],
    node.positionM[2] - other.positionM[2],
  ];
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-6) return "+X";
  const u: Vec3 = [v[0] / len, v[1] / len, v[2] / len];

  let best: IsoSignedAxis = "+X";
  let bestDot = -Infinity;
  (Object.keys(ISO_AXIS_META) as IsoSignedAxis[]).forEach((k) => {
    const d = dot(u, ISO_AXIS_META[k].dir);
    if (d > bestDot) {
      bestDot = d;
      best = k;
    }
  });
  return best;
}

/** Parse typed X, Y, Z coordinates (`"1.5, 0.8, 0"` or mm `"1500, 800, 0"`). */
export function parseTypedXYZ(raw: string, unit: "m" | "mm" = "m"): Vec3 | null {
  const tokens = raw.trim().split(/[\s,;]+/).filter(Boolean);
  if (tokens.length !== 3) return null;
  const nums = tokens.map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const scale = unit === "mm" ? 0.001 : 1;
  return [
    Number((nums[0] * scale).toFixed(4)),
    Number((nums[1] * scale).toFixed(4)),
    Number((nums[2] * scale).toFixed(4)),
  ];
}

/** Apply active drafting working plane constraint (`3D | XY | XZ | YZ`) + grid snapping in metres. */
export function resolveWorkingPlanePoint(
  basePosM: Vec3,
  candidateM: Vec3,
  { plane = "3D", elevationM, gridM = 0.05 }: { plane?: IsoDraftPlane; elevationM?: number; gridM?: number } = {}
): Vec3 {
  const q = (v: number) => (gridM > 0 ? Number((Math.round(v / gridM) * gridM).toFixed(4)) : Number(v.toFixed(4)));
  const x = q(candidateM[0]);
  const y = q(candidateM[1]);
  const z = q(candidateM[2]);
  if (plane === "XZ") return [x, elevationM ?? basePosM[1], z];
  if (plane === "XY") return [x, y, elevationM ?? basePosM[2]];
  if (plane === "YZ") return [elevationM ?? basePosM[0], y, z];
  return [x, y, z];
}

export function findMagneticIsoNode(
  screenX: number,
  screenY: number,
  projected: ReadonlyArray<{ id: string; label: string; pt: IsoProjectedPoint }>,
  excludeNodeId?: string | null,
  radiusPx = 18
): { id: string; label: string; distPx: number } | null {
  let best: { id: string; label: string; distPx: number } | null = null;
  for (const item of projected) {
    if (excludeNodeId && item.id === excludeNodeId) continue;
    const d = Math.hypot(item.pt.x - screenX, item.pt.y - screenY);
    if (d <= radiusPx && (!best || d < best.distPx)) {
      best = { id: item.id, label: item.label, distPx: d };
    }
  }
  return best;
}

export function distancePointToSegment2D(px: number, py: number, ax: number, ay: number, bx: number, by: number): { dist: number; t: number } {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - ax, py - ay), t: 0.5 };
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / lenSq, 0, 1);
  return { dist: Math.hypot(px - (ax + vx * t), py - (ay + vy * t)), t };
}
