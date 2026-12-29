import type { FeaLocalRefinementZone } from "@g3d/core-contracts";
import { matchBoundaryFaceByGeometry, parseFaceHint } from "./faceGeoMatch";
import { descendantBoundaryTags } from "./fragmentFaceHistory";
import type { GmshApi } from "./gmshRuntime";

export interface PlannedLocalFieldSpec {
  id: string;
  surfaceTags: number[];
  sizeMin: number;
  sizeMax: number;
  distMin: number;
  distMax: number;
}

export function resolveBoundaryFaceTagsForHint(
  gmsh: GmshApi,
  faceId: number,
  rawName: string | undefined,
  faceHistory: ReadonlyMap<number, ReadonlySet<number>> | null,
  boundaryFaceTags: ReadonlySet<number>
): { cleanName: string; surfaceTags: number[] } {
  const hint = parseFaceHint(rawName ?? `face_${faceId}`);
  if (hint.point) {
    const matched = matchBoundaryFaceByGeometry(gmsh, boundaryFaceTags, hint.point, hint.normal);
    if(matched===null)throw new Error(`Cannot uniquely rebind CAD witness ${hint.cleanName}; pick the face again or refine the surface.`);
    return { cleanName: hint.cleanName, surfaceTags: [matched] };
  }
  if (faceHistory && faceHistory.has(faceId)) {
    return {
      cleanName: hint.cleanName,
      surfaceTags: descendantBoundaryTags([faceId], faceHistory, boundaryFaceTags),
    };
  }
return {
    cleanName: hint.cleanName,
    surfaceTags: boundaryFaceTags.has(faceId) ? [faceId] : [],
  };
}

export function planLocalRefinementFields(
  zones: readonly FeaLocalRefinementZone[],
  surfaceTagMap: ReadonlyMap<string, number[]>,
  maxSize: number,
  diag: number,
  growthRate = 1.25
): PlannedLocalFieldSpec[] {
  const rate = Math.max(1.05, Math.min(2.5, Number.isFinite(growthRate) ? growthRate : 1.25));
  const specs: PlannedLocalFieldSpec[] = [];
  for (const zone of zones) {
    const surfaceTags = surfaceTagMap.get(zone.id) ?? [];
    if (surfaceTags.length === 0 || !Number.isFinite(zone.sizeM) || zone.sizeM <= 0) continue;
    const sizeMin = Math.max(diag * 1e-4, Math.min(zone.sizeM, maxSize));
    const sizeMax = Math.max(maxSize, sizeMin);
    const defaultSpan = (sizeMin * (Math.pow(rate, 6) - 1)) / Math.max(0.05, rate - 1);
    const distMin = sizeMin * 1.25;
    const distMax = Math.max(
      distMin * 1.5,
      zone.transitionDistM && zone.transitionDistM > 0 ? zone.transitionDistM : defaultSpan
    );
    specs.push({ id: zone.id, surfaceTags, sizeMin, sizeMax, distMin, distMax });
  }
  return specs;
}

export function applyLocalRefinementFields(
  gmsh: GmshApi,
  specs: readonly PlannedLocalFieldSpec[],
  minSize: number
): number {
  if (specs.length === 0 || !gmsh.model.mesh.field) return 0;

  const thresholdFieldTags: number[] = [];
  let effectiveMin = minSize;

  for (const spec of specs) {
    const distTag = gmsh.model.mesh.field.add("Distance");
    gmsh.model.mesh.field.setNumbers(distTag, "SurfacesList", spec.surfaceTags);
    const boundaryEdges = gmsh.model.getBoundary(spec.surfaceTags.flatMap((t) => [2, t]), false, false, false).outDimTags;
    const edgeTags: number[] = [];
    for (let i = 0; i + 1 < boundaryEdges.length; i += 2) {
      if (Math.trunc(boundaryEdges[i]) === 1) edgeTags.push(Math.trunc(boundaryEdges[i + 1]));
    }
    if (edgeTags.length > 0) gmsh.model.mesh.field.setNumbers(distTag, "CurvesList", edgeTags);
    gmsh.model.mesh.field.setNumber(distTag, "Sampling", 40);

    const threshTag = gmsh.model.mesh.field.add("Threshold");
    gmsh.model.mesh.field.setNumber(threshTag, "InField", distTag);
    gmsh.model.mesh.field.setNumber(threshTag, "SizeMin", spec.sizeMin);
    gmsh.model.mesh.field.setNumber(threshTag, "SizeMax", spec.sizeMax);
    gmsh.model.mesh.field.setNumber(threshTag, "DistMin", spec.distMin);
    gmsh.model.mesh.field.setNumber(threshTag, "DistMax", spec.distMax);
    thresholdFieldTags.push(threshTag);
    effectiveMin = Math.min(effectiveMin, spec.sizeMin);
  }

  const minFieldTag = gmsh.model.mesh.field.add("Min");
  gmsh.model.mesh.field.setNumbers(minFieldTag, "FieldsList", thresholdFieldTags);
  gmsh.model.mesh.field.setAsBackgroundMesh(minFieldTag);
  gmsh.option.setNumber("Mesh.CharacteristicLengthMin", effectiveMin);
  gmsh.option.setNumber("Mesh.MeshSizeExtendFromBoundary", 0);
  return thresholdFieldTags.length;
}
