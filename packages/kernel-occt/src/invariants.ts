import type { BooleanKind, Generic3dDocument, SolidNode, Vec3 } from "@g3d/core-contracts";

export interface RawFaceGroup {
  start: number;
  count: number;
  faceId: number;
}

export interface ValidatedFaceGroupsResult {
  ok: boolean;
  reason?: string;
  triFaceIds: Uint32Array;
}

export function booleanVolumeBounds(op: BooleanKind, volumes: readonly number[]): [number, number] {
  if (volumes.length < 2 || !volumes.every((v) => Number.isFinite(v) && v > 0)) {
    throw new Error("Invalid operand volume for boolean conservation bounds.");
  }
  const [first, ...rest] = volumes;
  const sumAll = volumes.reduce((acc, v) => acc + v, 0);
  const maxAll = Math.max(...volumes);
  const minAll = Math.min(...volumes);

  if (op === "union") return [maxAll, sumAll];
  if (op === "intersect") return [0, minAll];
  if (op === "subtract") {
    const restSum = rest.reduce((acc, v) => acc + v, 0);
    return [Math.max(0, first - restSum), first];
  }
  throw new Error(`Unknown boolean operation: ${String(op)}`);
}

export function checkBooleanVolumeConservation(
  op: BooleanKind,
  operandVolumes: readonly number[],
  resultVolume: number,
  relTolerance = 1e-3
): { ok: boolean; warning?: string } {
  const [low, high] = booleanVolumeBounds(op, operandVolumes);
  const scale = Math.max(high, ...operandVolumes);
  const slack = scale * relTolerance;
  if (resultVolume < low - slack || resultVolume > high + slack) {
    return {
      ok: false,
      warning: `Boolean "${op}" volume (${resultVolume.toExponential(4)} m³) outside bounds [${low.toExponential(4)}, ${high.toExponential(4)}].`,
    };
  }
  return { ok: true };
}

export function validateAndExpandFaceGroups(
  faceGroups: readonly RawFaceGroup[],
  triangleIndexCount: number
): ValidatedFaceGroupsResult {
  const triCount = Math.floor(triangleIndexCount / 3);
  const triFaceIds = new Uint32Array(triCount);

  if (!Number.isSafeInteger(triangleIndexCount) || triangleIndexCount <= 0 || triangleIndexCount % 3 !== 0) {
    return { ok: false, reason: "Invalid triangle index count.", triFaceIds };
  }
  if (!Array.isArray(faceGroups) || faceGroups.length === 0) {
    return { ok: false, reason: "Empty faceGroups table.", triFaceIds };
  }

  const seen = new Set<number>();
  let next = 0;

  for (const g of faceGroups) {
    if (
      !Number.isSafeInteger(g.faceId) ||
      seen.has(g.faceId) ||
      g.start !== next ||
      !Number.isSafeInteger(g.count) ||
      g.count <= 0 ||
      g.count % 3 !== 0 ||
      g.start + g.count > triangleIndexCount
    ) {
      return {
        ok: false,
        reason: `Ambiguous or non-contiguous display face group (faceId=${g.faceId}, start=${g.start}, expected=${next}).`,
        triFaceIds,
      };
    }
    seen.add(g.faceId);
    const gpuFaceId = g.faceId + 1;
    const triStart = g.start / 3;
    const triEnd = (g.start + g.count) / 3;
    for (let t = triStart; t < triEnd; t += 1) {
      triFaceIds[t] = gpuFaceId;
    }
    next += g.count;
  }

  if (next !== triangleIndexCount) {
    return {
      ok: false,
      reason: `Incomplete display face mapping: covered ${next} of ${triangleIndexCount} indices.`,
      triFaceIds,
    };
  }
  return { ok: true, triFaceIds };
}

export function aabbOverlap(
  aMin: Vec3,
  aMax: Vec3,
  bMin: Vec3,
  bMax: Vec3,
  marginM = 1e-6
): boolean {
  return (
    aMin[0] <= bMax[0] + marginM &&
    aMax[0] >= bMin[0] - marginM &&
    aMin[1] <= bMax[1] + marginM &&
    aMax[1] >= bMin[1] - marginM &&
    aMin[2] <= bMax[2] + marginM &&
    aMax[2] >= bMin[2] - marginM
  );
}

export function buildNodeCacheKey(
  doc: Generic3dDocument,
  nodeId: string,
  depGenerations: readonly number[]
): string {
  const node: SolidNode | undefined = doc.nodes[nodeId];
  if (!node) throw new Error(`Node not found: ${nodeId}`);
  const wpId =
    node.type === "primitive" && (node.op.kind === "extrude" || node.op.kind === "revolve")
      ? node.op.workplaneId
      : undefined;
  const workplane = wpId ? doc.workplanes[wpId] : undefined;
  return JSON.stringify({
    type: node.type,
    transform: node.transform,
    op: node.type === "primitive" ? node.op : undefined,
    booleanOp: node.type === "boolean" ? node.booleanOp : undefined,
    modifiers: node.type === "primitive" || node.type === "boolean" ? node.modifiers : undefined,
    workplane,
    depGenerations,
  });
}

export function hashStringHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}
