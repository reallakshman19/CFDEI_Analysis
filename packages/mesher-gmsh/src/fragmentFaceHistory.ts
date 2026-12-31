import type { Vec3 } from "@g3d/core-contracts";

export type DimTag = readonly [dim: number, tag: number];

export interface FaceSignature {
  area: number;
  centroid: Vec3;
  bounds: readonly [number, number, number, number, number, number];
}

export interface RegionHistoryPlan {
  mode: "native-fragment-history" | "partial-history-geometric" | "sampled-union";
  required: number[];
  candidates: number[] | null;
  missing: number[];
}

export function nativeFaceHistory(
  sourceFaces: readonly number[],
  maps: ReadonlyArray<ReadonlyArray<DimTag>>
): Map<number, Set<number>> {
  if (sourceFaces.length !== new Set(sourceFaces).size || maps.length !== sourceFaces.length) {
    throw new Error("Ambiguous native fragment input history.");
  }
  const history = new Map<number, Set<number>>();
  for (let i = 0; i < sourceFaces.length; i += 1) {
    const descendants = new Set<number>();
    for (const [dim, tag] of maps[i]) if (dim === 2) descendants.add(Math.trunc(tag));
    history.set(sourceFaces[i], descendants);
  }
  return history;
}

export function descendantBoundaryTags(
  sourceTags: readonly number[],
  history: ReadonlyMap<number, ReadonlySet<number>>,
  boundary: ReadonlySet<number>
): number[] {
  if (sourceTags.length === 0 || sourceTags.length !== new Set(sourceTags).size) {
    throw new Error("Missing or duplicate original region faces.");
  }
  const descendants = new Set<number>();
  for (const tag of sourceTags) {
    const mapped = history.get(tag);
    if (!mapped || mapped.size === 0) throw new Error(`Missing native fragment history for source face ${tag}.`);
    for (const child of mapped) {
      if (!boundary.has(child)) throw new Error(`Fragment face ${child} lies outside original material boundary.`);
      descendants.add(child);
    }
  }
  if (descendants.size === 0) throw new Error("Empty native region descendants.");
  return [...descendants].sort((a, b) => a - b);
}

export function regionHistoryCandidates(
  sourceTags: readonly number[],
  history: ReadonlyMap<number, ReadonlySet<number>> | null,
  boundary: ReadonlySet<number>
): RegionHistoryPlan {
  if (sourceTags.length === 0 || sourceTags.length !== new Set(sourceTags).size) {
    throw new Error("Missing or duplicate original region faces.");
  }
  const known = new Set<number>();
  const missing: number[] = [];
  for (const tag of sourceTags) {
    const mapped = history ? history.get(tag) : undefined;
    if (!mapped || mapped.size === 0) { missing.push(tag); continue; }
    for (const child of mapped) {
      if (!boundary.has(child)) throw new Error(`Fragment face ${child} lies outside original material boundary.`);
      known.add(child);
    }
  }
  const required = [...known].sort((a, b) => a - b);
  if (missing.length === 0) return { mode: "native-fragment-history", required, candidates: [...required], missing: [] };
  return { mode: known.size > 0 ? "partial-history-geometric" : "sampled-union", required, candidates: null, missing };
}

export function requireHistorySelection(plan: RegionHistoryPlan, selected: readonly number[]): number[] {
  const selectedSet = new Set(selected);
  if (selected.length === 0 || selected.length !== selectedSet.size) {
    throw new Error("Missing or duplicate selected region faces.");
  }
  for (const req of plan.required) {
    if (!selectedSet.has(req)) throw new Error("Geometric association omits known native descendants.");
  }
  if (plan.candidates !== null) {
    if (selectedSet.size !== plan.candidates.length || !plan.candidates.every((c) => selectedSet.has(c))) {
      throw new Error("Geometric association changes complete native history.");
    }
  }
  return [...selected];
}

export function sameFaceSignature(
  a: FaceSignature, b: FaceSignature, distanceTol: number, measureRelTol: number
): boolean {
  if (Math.abs(a.area - b.area) > measureRelTol * Math.max(a.area, b.area)) return false;
  if (Math.hypot(a.centroid[0] - b.centroid[0], a.centroid[1] - b.centroid[1], a.centroid[2] - b.centroid[2]) > distanceTol) return false;
  for (let i = 0; i < 6; i += 1) if (Math.abs(a.bounds[i] - b.bounds[i]) > distanceTol) return false;
  return true;
}
