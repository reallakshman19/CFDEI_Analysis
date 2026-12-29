/**
 * Pure 3D/2D vector geometry and basis-independent pipe/gravity frame helpers
 * for GraphicMappingProtocol.v1. Zero DOM, Node, or Three.js dependencies.
 */

export type Vec3Tuple = [number, number, number];

export interface PipeFrameBasis {
  tangent: Vec3Tuple;
  worldUp: Vec3Tuple;
  isVertical: boolean;
  lateralH: Vec3Tuple;
  lateralV: Vec3Tuple;
  horizontalAxes: [Vec3Tuple, Vec3Tuple];
}

export interface ParsedAxisResult {
  axis: "X" | "Y" | "Z" | "UP";
  sign: "+" | "-" | "";
  hasExplicitSign: boolean;
  dir: Vec3Tuple;
}

export const WORLD_UP_PRESETS: Readonly<Record<string, Vec3Tuple>> = Object.freeze({
  Y_UP: [0, 1, 0],
  Z_UP: [0, 0, 1],
  THREE_GLTF: [0, 1, 0],
  CAD_Z_UP: [0, 0, 1],
  UXML_Z_UP: [0, 0, 1],
});

export function toVec3(value: unknown, fallback: Vec3Tuple = [0, 0, 0]): Vec3Tuple {
  if (Array.isArray(value) && value.length >= 3) {
    const x = Number(value[0]);
    const y = Number(value[1]);
    const z = Number(value[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) return [x, y, z];
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const x = Number(obj.x ?? obj.X);
    const y = Number(obj.y ?? obj.Y);
    const z = Number(obj.z ?? obj.Z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) return [x, y, z];
  }
  return [fallback[0], fallback[1], fallback[2]];
}

export function add(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale(v: Vec3Tuple, factor: number): Vec3Tuple {
  return [v[0] * factor, v[1] * factor, v[2] * factor];
}

export function midpoint(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
}

export function dot(a: Vec3Tuple, b: Vec3Tuple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function vecLength(v: Vec3Tuple): number {
  return Math.hypot(v[0], v[1], v[2]);
}

export function normalize(v: Vec3Tuple, fallback: Vec3Tuple = [1, 0, 0]): Vec3Tuple {
  const len = vecLength(v);
  return len > 1e-9 ? scale(v, 1 / len) : [fallback[0], fallback[1], fallback[2]];
}

export function orthogonal(dir: Vec3Tuple): Vec3Tuple {
  const d = normalize(dir, [1, 0, 0]);
  const ref: Vec3Tuple = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return normalize(cross(d, ref), [0, 0, 1]);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number(value)));
}

export function roundNum(value: number, decimals = 6): number {
  if (!Number.isFinite(Number(value))) return 0;
  const factor = 10 ** decimals;
  return Math.round(Number(value) * factor) / factor;
}

export function roundVec3(v: Vec3Tuple, decimals = 6): Vec3Tuple {
  return [roundNum(v[0], decimals), roundNum(v[1], decimals), roundNum(v[2], decimals)];
}

export function positiveNumber(value: unknown): number | null;
export function positiveNumber(value: unknown, fallback: number): number;
export function positiveNumber(value: unknown, fallback: number | null = null): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function resolveWorldUp(worldUp?: string | Vec3Tuple | null): Vec3Tuple {
  if (typeof worldUp === "string") {
    const key = worldUp.trim().toUpperCase().replace(/[\s-]+/g, "_");
    if (WORLD_UP_PRESETS[key]) return [...WORLD_UP_PRESETS[key]] as Vec3Tuple;
  }
  const vec = toVec3(worldUp, WORLD_UP_PRESETS.Y_UP);
  return vecLength(vec) > 1e-9 ? normalize(vec) : [...WORLD_UP_PRESETS.Y_UP] as Vec3Tuple;
}

export function horizontalAxesForUp(worldUp?: string | Vec3Tuple | null): [Vec3Tuple, Vec3Tuple] {
  const up = resolveWorldUp(worldUp);
  if (Math.abs(up[2]) > 0.92) return [[1, 0, 0], [0, 1, 0]];
  if (Math.abs(up[1]) > 0.92) return [[1, 0, 0], [0, 0, 1]];
  const seed: Vec3Tuple = Math.abs(dot(up, [1, 0, 0])) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const e1 = normalize(sub(seed, scale(up, dot(seed, up))), [1, 0, 0]);
  const e2 = normalize(cross(up, e1), [0, 0, 1]);
  return [e1, e2];
}

export function derivePipeFrame(pipeTangent: Vec3Tuple, worldUpInput: Vec3Tuple = WORLD_UP_PRESETS.Y_UP): PipeFrameBasis {
  const worldUp = resolveWorldUp(worldUpInput);
  const horizontalAxes = horizontalAxesForUp(worldUp);
  const tangent = normalize(toVec3(pipeTangent, horizontalAxes[0]), horizontalAxes[0]);
  const isVertical = Math.abs(dot(tangent, worldUp)) > 0.92;

  if (isVertical) {
    return {
      tangent,
      worldUp,
      isVertical: true,
      lateralH: horizontalAxes[0],
      lateralV: horizontalAxes[1],
      horizontalAxes,
    };
  }

  const lateralH = normalize(cross(tangent, worldUp), horizontalAxes[1]);
  let lateralV = normalize(cross(lateralH, tangent), worldUp);
  if (dot(lateralV, worldUp) < 0) lateralV = scale(lateralV, -1);

  return { tangent, worldUp, isVertical: false, lateralH, lateralV, horizontalAxes };
}

export function resolveOperatorDirection(
  pipeTangent: Vec3Tuple,
  worldUpInput: Vec3Tuple = WORLD_UP_PRESETS.Y_UP,
  explicitOperatorDir: Vec3Tuple | null = null
): { dir: Vec3Tuple; source: string; frame: PipeFrameBasis } {
  const frame = derivePipeFrame(pipeTangent, worldUpInput);
  if (explicitOperatorDir) {
    const raw = toVec3(explicitOperatorDir, [0, 0, 0]);
    if (vecLength(raw) > 1e-6) {
      const projected = sub(raw, scale(frame.tangent, dot(raw, frame.tangent)));
      if (vecLength(projected) > 1e-4) {
        return { dir: normalize(projected), source: "EXPLICIT", frame };
      }
      return { dir: normalize(raw), source: "EXPLICIT_COLLINEAR", frame };
    }
  }
  if (!frame.isVertical) return { dir: frame.lateralV, source: "GRAVITY_PROJECTED", frame };
  return { dir: frame.lateralH, source: "VERTICAL_DETERMINISTIC", frame };
}

function buildParsedAxis(axis: "X" | "Y" | "Z", sign: "+" | "-" | "", hasExplicitSign: boolean): ParsedAxisResult {
  const f = sign === "-" ? -1 : 1;
  const dir: Vec3Tuple = axis === "X" ? [f, 0, 0] : axis === "Y" ? [0, f, 0] : [0, 0, f];
  return { axis, sign, hasExplicitSign, dir };
}

export function parseAxisToken(
  axisToken: string,
  signToken = "",
  worldUpInput: Vec3Tuple = WORLD_UP_PRESETS.Y_UP
): ParsedAxisResult | null {
  const raw = String(axisToken || "").trim().toUpperCase();
  const signRaw = String(signToken || "").trim().toUpperCase();
  if (!raw && !signRaw) return null;

  const semanticMap: Record<string, string> = {
    UP: "+UP", TOP: "+UP", DOWN: "-UP", BOTTOM: "-UP",
    GLOBAL_Y: "+Y", GLOBAL_Z: "+Z", GLOBAL_X: "+X",
  };
  const resolved = semanticMap[raw] || raw;
  if (resolved === "+UP" || resolved === "-UP") {
    const up = resolveWorldUp(worldUpInput);
    const sign = resolved.startsWith("-") ? -1 : 1;
    return { axis: "UP", sign: sign > 0 ? "+" : "-", hasExplicitSign: true, dir: scale(up, sign) };
  }

  const signedMatch = resolved.match(/(?:^|[^A-Z0-9])([+-])\s*([XYZ])(?:[^A-Z0-9]|$)/);
  if (signedMatch) {
    return buildParsedAxis(signedMatch[2] as "X" | "Y" | "Z", signedMatch[1] as "+" | "-", true);
  }

  const unsignedMatch = resolved.match(/(?:^|[^A-Z0-9])([XYZ])(?:[^A-Z0-9]|$)/);
  if (!unsignedMatch) return null;

  const axis = unsignedMatch[1] as "X" | "Y" | "Z";
  if (/^-|MINUS|NEG/.test(signRaw)) return buildParsedAxis(axis, "-", true);
  if (/^\+|PLUS|POS/.test(signRaw)) return buildParsedAxis(axis, "+", true);
  return buildParsedAxis(axis, "", false);
}
