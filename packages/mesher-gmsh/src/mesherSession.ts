import {
  isCancelBufferTriggered,
  type FeaMeshSettings,
  type PhysicalGroupSet,
  type VolumeMeshPayload,
  type WorkerProgress,
} from "@g3d/core-contracts";
import { parseFaceHint } from "./faceGeoMatch";
import { nativeFaceHistory, type DimTag } from "./fragmentFaceHistory";
import { disposeGmshWasm, loadGmshWasm, type GmshApi } from "./gmshRuntime";
import { applyLocalRefinementFields, planLocalRefinementFields, resolveBoundaryFaceTagsForHint } from "./meshFields";
import { auditTetrahedralQuality, canonicalTriKey, extractBoundarySkin, healCurvedTet10Elements } from "./meshQuality";
import { compactQuadMeshAndBuildPayload } from "./quadShellMesh";

const GMSH_TRI3 = 2;
const GMSH_QUAD4 = 3;
const GMSH_TET4 = 4;
const GMSH_TRI6 = 9;
const GMSH_TET10 = 11;

export function resolveMeshSizesFromBounds(
  bounds: readonly [number, number, number, number, number, number],
  settings: FeaMeshSettings
): { minSize: number; maxSize: number } {
  const diag = Math.max(1e-6, Math.hypot(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2]));
  const presetScale: Record<FeaMeshSettings["preset"], number> = {
    draft: 0.14, standard: 0.08, fine: 0.036, custom: 0.08,
  };
  const minRatio: Record<FeaMeshSettings["preset"], number> = {
    draft: 0.28, standard: 0.22, fine: 0.14, custom: 0.15,
  };
  const diagFloor: Record<FeaMeshSettings["preset"], number> = {
    draft: 0.015, standard: 0.010, fine: 0.004, custom: 0.004,
  };
  const maxSize =
    settings.maxElementSizeM && Number.isFinite(settings.maxElementSizeM) && settings.maxElementSizeM > 0
      ? settings.maxElementSizeM
      : diag * presetScale[settings.preset];
  const rawMin =
    settings.minElementSizeM && Number.isFinite(settings.minElementSizeM) && settings.minElementSizeM > 0
      ? settings.minElementSizeM
      : Math.max(diag * diagFloor[settings.preset], maxSize * minRatio[settings.preset]);
  const defeatureFloor =
    settings.defeatureBelowM && Number.isFinite(settings.defeatureBelowM) && settings.defeatureBelowM > 0
      ? settings.defeatureBelowM
      : 0;
  const minSize = Math.min(Math.max(rawMin, defeatureFloor), maxSize);
  return { minSize, maxSize };
}

function detectCadFormat(bytes: Uint8Array): "step" | "brep" {
  const head = new TextDecoder("ascii").decode(bytes.subarray(0, Math.min(64, bytes.byteLength)));
  return head.trimStart().startsWith("ISO-10303-21;") ? "step" : "brep";
}

function assertNotCancelled(cancelBuffer?: SharedArrayBuffer): void {
  if (isCancelBufferTriggered(cancelBuffer)) throw new Error("[CANCELLED] Meshing aborted by user.");
}

function unpackDimTags(flat: ReadonlyArray<number>): DimTag[] {
  const out: DimTag[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    out.push([Math.trunc(flat[i]), Math.trunc(flat[i + 1])] as const);
  }
  return out;
}

function packDimTags(pairs: ReadonlyArray<DimTag>): number[] {
  const out: number[] = [];
  for (const [d, t] of pairs) out.push(d, t);
  return out;
}

function readStrictConnectivity(
  gmsh: GmshApi,
  dim: number,
  tag: number,
  expectedType: number,
  width: number,
  tagToZeroBasedNode: ReadonlyMap<number, number>
): number[] {
  const { elementTypes: types, elementTags: elemTagsList, nodeTags: nodeTagsList } =
    gmsh.model.mesh.getElements(dim, tag);
  const out: number[] = [];
  for (let b = 0; b < types.length; b += 1) {
    const kind = Math.trunc(types[b]);
    const elemCount = elemTagsList[b].length;
    const flat = nodeTagsList[b];
    if (kind !== expectedType || flat.length !== elemCount * width) {
      throw new Error(`Unexpected Gmsh element type ${kind} (expected ${expectedType}) or width mismatch.`);
    }
    for (let i = 0; i < flat.length; i += 1) {
      const idx = tagToZeroBasedNode.get(Math.trunc(flat[i]));
      if (idx === undefined) throw new Error(`Element references unknown Gmsh node tag ${flat[i]}.`);
      out.push(idx);
    }
  }
  return out;
}

export class GmshMesherSession {
  async init(): Promise<void> { await loadGmshWasm(); }

  async generateVolumeMesh(
    reqId: string,
    brepBytes: Uint8Array,
    settings: FeaMeshSettings,
    faceTagMap: Record<number, string>,
    emitProgress?: (ev: WorkerProgress) => void,
    cancelBuffer?: SharedArrayBuffer
  ): Promise<VolumeMeshPayload> {
    if (!brepBytes || brepBytes.byteLength === 0) throw new Error("Empty CAD payload passed to mesher.");
    const report = (progress: number, stage: string, detail?: string) =>
      emitProgress?.({ reqId, kind: "progress", progress, stage, detail });

    assertNotCancelled(cancelBuffer);
    report(5, "init", "Loading Gmsh WASM kernel");
    const gmsh = await loadGmshWasm();

    const ext = detectCadFormat(brepBytes);
    const virtualPath = `/in_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;

    try {
      assertNotCancelled(cancelBuffer);
      report(15, "import", `Importing lossless .${ext} geometry`);
      gmsh.clear();
      gmsh.model.add("fea_body");
      gmsh.option.setNumber("Mesh.RecombineAll", 0);
      gmsh.option.setNumber("Mesh.SubdivisionAlgorithm", 0);
      gmsh.option.setNumber("Mesh.MeshSizeExtendFromBoundary", 1);
      gmsh.option.setNumber("Mesh.Algorithm", 6);
      gmsh.FS.writeFile(virtualPath, brepBytes);
      gmsh.model.occ.importShapes(virtualPath);
      gmsh.model.occ.synchronize();

      const isShellQuad = settings.formulation === "shell_quad";
      let volumes: DimTag[] = unpackDimTags(gmsh.model.getEntities(3).dimTags);
      const rawSurfaces = unpackDimTags(gmsh.model.getEntities(2).dimTags);
      if (volumes.length === 0 && !(isShellQuad && rawSurfaces.length > 0)) {
        throw new Error("Imported CAD payload contains no 3D solid volumes.");
      }

      const preFragmentFaces = unpackDimTags(gmsh.model.getEntities(2).dimTags).map(([, t]) => t);
      let faceHistory: Map<number, Set<number>> | null = null;

      if (volumes.length > 1) {
        assertNotCancelled(cancelBuffer);
        report(25, "fragment", `Conformal OCC fragmentation (${volumes.length} solids)`);
        const { outDimTagsMap: volMaps } = gmsh.model.occ.fragment(
          packDimTags(volumes.slice(0, 1)),
          packDimTags(volumes.slice(1))
        );
        gmsh.model.occ.synchronize();
        const parts = volMaps.map(
          (flat) => new Set(unpackDimTags(flat).filter(([d]) => d === 3).map(([, t]) => t))
        );
        const unionTags = new Set<number>();
        let sumCount = 0;
        for (const p of parts) { sumCount += p.size; for (const t of p) unionTags.add(t); }
        if (parts.length !== volumes.length || parts.some((p) => p.size === 0) || sumCount !== unionTags.size) {
          throw new Error("Conformal fragment partition produced overlapping or unowned solid material.");
        }
        volumes = [...unionTags].sort((a, b) => a - b).map((t) => [3, t] as const);
        const postFaces = unpackDimTags(gmsh.model.getEntities(2).dimTags);
        if (postFaces.length === preFragmentFaces.length) {
          faceHistory = nativeFaceHistory(preFragmentFaces, postFaces.map((dt) => [dt]));
        }
      }

      let boundaryFaceTags = new Set(
        (volumes.length > 0
          ? unpackDimTags(gmsh.model.getBoundary(packDimTags(volumes), true, false).outDimTags)
          : rawSurfaces
        )
          .filter(([d]) => d === 2)
          .map(([, t]) => t)
      );
      if (boundaryFaceTags.size === 0) throw new Error("Solid has no exterior 2D boundary faces.");

      if (volumes.length > 0 && settings.defeatureBelowM && Number.isFinite(settings.defeatureBelowM) && settings.defeatureBelowM > 0) {
        try {
          gmsh.model.occ.healShapes(packDimTags(volumes), settings.defeatureBelowM, true, true, true, false, false);
          gmsh.model.occ.synchronize();
          const healedVols = unpackDimTags(gmsh.model.getEntities(3).dimTags);
          const healedBnd = new Set(
            unpackDimTags(gmsh.model.getBoundary(packDimTags(healedVols), true, false).outDimTags)
              .filter(([d]) => d === 2).map(([, t]) => t)
          );
          if (healedVols.length > 0 && healedBnd.size > 0) { volumes = healedVols; boundaryFaceTags = healedBnd; }
        } catch { /* fallback cleanly to unhealed B-Rep if OCC healing rejects tolerance */ }
      }

      const bbox = gmsh.model.getBoundingBox(-1, -1);
      const diag = Math.max(1e-6, Math.hypot(bbox.xmax - bbox.xmin, bbox.ymax - bbox.ymin, bbox.zmax - bbox.zmin));
      let { minSize, maxSize } = resolveMeshSizesFromBounds(
        [bbox.xmin, bbox.ymin, bbox.zmin, bbox.xmax, bbox.ymax, bbox.zmax],
        settings
      );
      let totalVol = 0;
      let totalArea = 0;
      for (const [, vTag] of volumes) totalVol += Math.abs(gmsh.model.occ.getMass(3, vTag).mass);
      for (const fTag of boundaryFaceTags) totalArea += Math.abs(gmsh.model.occ.getMass(2, fTag).mass);
      const estThick = volumes.length > 0 && totalArea > 1e-12 ? (2 * totalVol) / totalArea : Math.max(0.004, diag * 0.015);
      const isThinWall = diag / Math.max(1e-6, estThick) > 28;
      if (settings.preset !== "custom" && (isThinWall || (settings.thinWallLayers && settings.thinWallLayers > 1))) {
        // Guard curved thin shells against chord-sagitta PLC self-intersections and single-layer shear locking
        const layers = Math.max(1, Math.min(6, settings.thinWallLayers ?? 2));
        minSize = Math.min(minSize, Math.max(estThick / layers, diag * 0.0015));
        maxSize = Math.min(maxSize, Math.max(estThick * (8.0 / Math.max(1, layers - 0.5)), minSize * 5.0));
      }
      if (volumes.length > 0) gmsh.model.addPhysicalGroup(3, volumes.map(([, t]) => t), 1, "solid_domain");

      const parsedEntries = Object.entries(faceTagMap)
        .map(([rawId, rawName]) => ({ faceId: Number(rawId), rawName, hint: parseFaceHint(rawName) }))
        .filter((e) => Number.isSafeInteger(e.faceId));

      const needsGeomPass = parsedEntries.some((e) => e.hint.point !== null);

      const elementType: "tet4" | "tet10" = settings.elementOrder === 2 ? "tet10" : "tet4";
      const useOptimizer = settings.optimizeQuality !== false;
      const startOrder = useOptimizer && !isShellQuad ? 1 : settings.elementOrder;
      report(40, "mesh", `Generating ${elementType === "tet10" ? "Tet10" : "Tet4"} volume mesh${isThinWall ? " (thin-shell sagitta guard)" : ""}`);
      gmsh.option.setNumber("Mesh.ElementOrder", startOrder);
      gmsh.option.setNumber("Mesh.CharacteristicLengthMin", minSize);
      gmsh.option.setNumber("Mesh.CharacteristicLengthMax", maxSize);
      const presetCurv = settings.preset === "draft" ? 6 : settings.preset === "standard" ? 8 : 14;
      const curvPts = settings.curvatureRefinement ? (settings.curvaturePointsPer2Pi ?? (isThinWall ? 20 : presetCurv)) : 0;
      gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", curvPts);
      if (isThinWall) gmsh.option.setNumber("Mesh.Algorithm", 6);
      gmsh.option.setNumber("Mesh.Optimize", 1);
      gmsh.option.setNumber("Mesh.OptimizeNetgen", useOptimizer ? 1 : 0);
      gmsh.option.setNumber("Mesh.SaveAll", 1);

      if (needsGeomPass) {
        gmsh.model.mesh.generate(2);
      }

      const resolvedFaceGroups: Array<{ tag: number; name: string; surfaceTags: number[] }> = [];
      let nextGroupTag = 100;
      for (const { faceId, rawName } of parsedEntries) {
        const resolved = resolveBoundaryFaceTagsForHint(gmsh, faceId, rawName, faceHistory, boundaryFaceTags);
        if (resolved.surfaceTags.length > 0) {
          const pgTag = gmsh.model.addPhysicalGroup(2, resolved.surfaceTags, nextGroupTag++, resolved.cleanName);
          resolvedFaceGroups.push({ tag: pgTag, name: resolved.cleanName, surfaceTags: resolved.surfaceTags });
        }
      }

      const localZones = settings.localRefinements ?? [];
      const zoneSurfaceMap = new Map<string, number[]>();
      for (const zone of localZones) {
        if (zone.target.kind !== "face") continue;
        const resolved = resolveBoundaryFaceTagsForHint(gmsh, zone.target.entityId, faceTagMap[zone.target.entityId], faceHistory, boundaryFaceTags);
        if (resolved.surfaceTags.length > 0) zoneSurfaceMap.set(zone.id, resolved.surfaceTags);
      }
      const plannedFields = planLocalRefinementFields(localZones, zoneSurfaceMap, maxSize, diag, settings.growthRate);
      if (plannedFields.length > 0) {
        // Clear preliminary triangles before applying the local field.
        if (needsGeomPass) gmsh.model.mesh.clear();
        applyLocalRefinementFields(gmsh, plannedFields, minSize);
      }

      if (isShellQuad) {
        const shellThicknessM =
          settings.shellThicknessM && Number.isFinite(settings.shellThicknessM) && settings.shellThicknessM > 0
            ? settings.shellThicknessM
            : Math.max(diag * 0.002, estThick);
        report(50, "mesh", "Generating all-quad MITC4 shell mesh");
        if(needsGeomPass)gmsh.model.mesh.clear();
        gmsh.option.setNumber("Mesh.ElementOrder", 1);
        gmsh.option.setNumber("Mesh.CharacteristicLengthMin", minSize * 1.8);
        gmsh.option.setNumber("Mesh.CharacteristicLengthMax", maxSize * 1.8);
        gmsh.option.setNumber("Mesh.Algorithm", 8);
        gmsh.option.setNumber("Mesh.RecombineAll", 1);
        gmsh.option.setNumber("Mesh.RecombinationAlgorithm", 2);
        gmsh.option.setNumber("Mesh.SubdivisionAlgorithm", 1);
        for (const sTag of boundaryFaceTags) gmsh.model.mesh.setRecombine(2, sTag, 45);
        assertNotCancelled(cancelBuffer);
        gmsh.model.mesh.generate(2);
        for (const [, vTag] of volumes) { try { gmsh.model.mesh.setOutwardOrientation(vTag); } catch { /* ignore */ } }
        if (useOptimizer) { try { gmsh.model.mesh.optimize("QuadQuasiStructured"); } catch { /* ignore */ } }

        const { nodeTags: rawTags, coord: rawCoords } = gmsh.model.mesh.getNodes();
        const tagToIdx = new Map<number, number>();
        const rawCoordsF64 = new Float64Array(rawTags.length * 3);
        for (let i = 0; i < rawTags.length; i += 1) {
          tagToIdx.set(Math.trunc(rawTags[i]), i);
          rawCoordsF64[i * 3] = rawCoords[i * 3];
          rawCoordsF64[i * 3 + 1] = rawCoords[i * 3 + 1];
          rawCoordsF64[i * 3 + 2] = rawCoords[i * 3 + 2];
        }
        const flatQuads: number[] = [];
        for (const sTag of boundaryFaceTags) {
          for (const qIdx of readStrictConnectivity(gmsh, 2, sTag, GMSH_QUAD4, 4, tagToIdx)) flatQuads.push(qIdx);
        }
        const surfaceFaceGroups = resolvedFaceGroups.map((grp) => {
          const quads=grp.surfaceTags.flatMap(sTag=>readStrictConnectivity(gmsh,2,sTag,GMSH_QUAD4,4,tagToIdx));
          const hint=parsedEntries.find(e=>e.hint.cleanName===grp.name)?.hint;
          return {tag:grp.tag,name:grp.name,quads,witness:hint?{quads,point:hint.point,normal:hint.normal}:undefined};
        });
        const shellPayload = compactQuadMeshAndBuildPayload(rawCoordsF64, flatQuads, surfaceFaceGroups, shellThicknessM);
        report(100, "done", `${shellPayload.qualityStats.elementCount.toLocaleString()} QUAD4 shells`);
        return shellPayload;
      }

      assertNotCancelled(cancelBuffer);
      gmsh.model.mesh.generate(3);

      if (useOptimizer) {
        try { gmsh.model.mesh.optimize("Netgen"); } catch { /* ignore if Netgen pass unavailable */ }
        if (elementType === "tet10") {
          gmsh.model.mesh.setOrder(2);
          try { gmsh.model.mesh.optimize("HighOrderFastCurving", false, 3); } catch { /* fallback to progressive healer */ }
        }
      }

      assertNotCancelled(cancelBuffer);
      report(75, "extract", "Extracting flat f64 coordinates & connectivity");
      const { nodeTags: rawNodeTags, coord: rawNodeCoords } = gmsh.model.mesh.getNodes();
      const nodeCount = rawNodeTags.length;
      const nodeCoordsF64 = new Float64Array(nodeCount * 3);
      const tagToIndex = new Map<number, number>();
      for (let i = 0; i < nodeCount; i += 1) {
        tagToIndex.set(Math.trunc(rawNodeTags[i]), i);
        const i3 = i * 3;
        nodeCoordsF64[i3] = rawNodeCoords[i3];
        nodeCoordsF64[i3 + 1] = rawNodeCoords[i3 + 1];
        nodeCoordsF64[i3 + 2] = rawNodeCoords[i3 + 2];
      }

      const tetCode = elementType === "tet10" ? GMSH_TET10 : GMSH_TET4;
      const tetWidth = elementType === "tet10" ? 10 : 4;
      const triCode = elementType === "tet10" ? GMSH_TRI6 : GMSH_TRI3;
      const triWidth = elementType === "tet10" ? 6 : 3;
      const nodesPerSurfaceTri: 3 | 6 = elementType === "tet10" ? 6 : 3;

      const flatTets: number[] = [];
      for (const [, vTag] of volumes) {
        const volConn = readStrictConnectivity(gmsh, 3, vTag, tetCode, tetWidth, tagToIndex);
        for (let i = 0; i < volConn.length; i += 1) flatTets.push(volConn[i]);
      }
      const elementConn = Int32Array.from(flatTets);
      if (elementType === "tet10") healCurvedTet10Elements(nodeCoordsF64, elementConn);

      report(88, "audit", "Extracting boundary skin, Tri6 surface groups & element quality");
      const { boundaryTriIndices, boundaryTriToElement, triKeyToBoundaryIdx } = extractBoundarySkin(elementConn, elementType);
      const { elementQuality, qualityStats } = auditTetrahedralQuality(nodeCoordsF64, elementConn, elementType);

      const physicalGroups: PhysicalGroupSet[] = resolvedFaceGroups.map((grp) => {
        const nodeSet = new Set<number>();
        const bTriSet = new Set<number>();
        const surfaceTrisFlat: number[] = [];
        let nxSum = 0, nySum = 0, nzSum = 0;

        for (const sTag of grp.surfaceTags) {
          const triNodes = readStrictConnectivity(gmsh, 2, sTag, triCode, triWidth, tagToIndex);
          for (let i = 0; i < triNodes.length; i += triWidth) {
            const n0 = triNodes[i], n1 = triNodes[i + 1], n2 = triNodes[i + 2];
            for (let k = 0; k < triWidth; k += 1) {
              nodeSet.add(triNodes[i + k]);
              surfaceTrisFlat.push(triNodes[i + k]);
            }
            const p0 = n0 * 3, p1 = n1 * 3, p2 = n2 * 3;
            const ux = nodeCoordsF64[p1] - nodeCoordsF64[p0], uy = nodeCoordsF64[p1 + 1] - nodeCoordsF64[p0 + 1], uz = nodeCoordsF64[p1 + 2] - nodeCoordsF64[p0 + 2];
            const vx = nodeCoordsF64[p2] - nodeCoordsF64[p0], vy = nodeCoordsF64[p2 + 1] - nodeCoordsF64[p0 + 1], vz = nodeCoordsF64[p2 + 2] - nodeCoordsF64[p0 + 2];
            nxSum += uy * vz - uz * vy;
            nySum += uz * vx - ux * vz;
            nzSum += ux * vy - uy * vx;

            const bIdx = triKeyToBoundaryIdx.get(canonicalTriKey(n0, n1, n2));
            if (bIdx !== undefined) bTriSet.add(bIdx);
          }
        }
        const nMag = Math.hypot(nxSum, nySum, nzSum);
        return {
          tag: grp.tag, name: grp.name, dim: 2,
          nodeIndices: Uint32Array.from([...nodeSet].sort((a, b) => a - b)),
          boundaryTriIds: Uint32Array.from([...bTriSet].sort((a, b) => a - b)),
          surfaceTris: Uint32Array.from(surfaceTrisFlat),
          nodesPerSurfaceTri,
          averageNormal: nMag > 1e-18 ? [nxSum / nMag, nySum / nMag, nzSum / nMag] : undefined,
        };
      });

      report(100, "done", `${qualityStats.elementCount.toLocaleString()} ${elementType.toUpperCase()} elements`);
      return { nodeCoordsF64, elementConn, elementType, boundaryTriIndices, boundaryTriToElement, elementQuality, physicalGroups, qualityStats };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/memory access out of bounds|RuntimeError|unreachable/i.test(msg)) {
        disposeGmshWasm();
      }
      throw err;
    } finally {
      try { gmsh.FS.unlink(virtualPath); } catch { /* ignore */ }
    }
  }

  dispose(): void { disposeGmshWasm(); }
}
