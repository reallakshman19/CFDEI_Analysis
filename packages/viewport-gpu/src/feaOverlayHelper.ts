import type { FeaConstraint, FeaLoad, PipingNetworkSpec, Vec3 } from "@g3d/core-contracts";
import * as THREE from "three";
import type { BcGlyphLayer } from "./bcGlyphLayer";
import type { CadMeshLayer } from "./cadMeshLayer";
import { projectFeaHotspots, type FeaHotspotPair } from "./feaHotspots";
import { projectPinnedProbes, type PinnedFeaProbe } from "./feaPinnedProbes";
import type { FeaRenderLayer } from "./feaRenderLayer";
import { countRenderableTriangles } from "./pipingDrawTool";
import type { ViewportCallbacks, ViewportClipPlane } from "./types";

export function syncBcGlyphsHelper(
  cadLayer: CadMeshLayer,
  bcLayer: BcGlyphLayer,
  constraints: readonly FeaConstraint[],
  loads: readonly FeaLoad[]
): void {
  if (constraints.length === 0 && loads.length === 0) {
    bcLayer.clear();
    return;
  }
  const bounds = cadLayer.computeSceneBounds();
  const radius = bounds.isEmpty() ? 1.0 : Math.max(0.1, bounds.getBoundingSphere(new THREE.Sphere()).radius);
  bcLayer.sync({ constraints, loads, faceLookup: cadLayer.buildFaceLookup(), modelRadiusM: radius });
}

export function emitFeaAnnotationsHelper(
  feaLayer: FeaRenderLayer,
  pinnedProbes: readonly PinnedFeaProbe[],
  hotspots: FeaHotspotPair | null,
  vp: Float32Array,
  cw: number,
  ch: number,
  clipPlane: ViewportClipPlane,
  callbacks: ViewportCallbacks
): void {
  if (!feaLayer.isActive || (pinnedProbes.length === 0 && !hotspots)) return;
  const defScale = feaLayer.currentDeformScale;
  callbacks.onPinnedProbesProject?.(projectPinnedProbes(pinnedProbes, vp, cw, ch, false, defScale, clipPlane));
  if (callbacks.onHotspotsProject) {
    const showH = feaLayer.currentStyle?.showHotspots ?? true;
    callbacks.onHotspotsProject(showH && hotspots ? projectFeaHotspots(hotspots, vp, cw, ch, defScale, clipPlane) : []);
  }
}

export function aggregateSceneTriangles(
  cadLayer: CadMeshLayer,
  groups: Array<{ active: boolean; root: THREE.Object3D }>
): { triangleCount: number; meshCount: number } {
  const cad = cadLayer.getStats();
  let triangleCount = cad.triangleCount;
  let meshCount = cad.meshCount;
  for (const g of groups) {
    if (!g.active) continue;
    const ex = countRenderableTriangles(g.root);
    triangleCount += ex.triangleCount;
    meshCount += ex.meshCount;
  }
  return { triangleCount, meshCount };
}

export function resolveHitFocusPoint(
  pipingActive: boolean,
  spec: PipingNetworkSpec | null,
  pickPiping: () => { kind: "node" | "segment"; id: string } | null,
  pickCad: () => { worldPoint?: Vec3 } | null,
  resolvePipingPt: (s: PipingNetworkSpec, k: "node" | "segment", id: string) => Vec3 | null
): { pt: Vec3; radius: number } | null {
  if (pipingActive && spec) {
    const hit = pickPiping();
    const pt = hit ? resolvePipingPt(spec, hit.kind, hit.id) : null;
    if (pt) return { pt, radius: 2.4 };
  }
  const cadHit = pickCad();
  return cadHit?.worldPoint ? { pt: cadHit.worldPoint, radius: 1.4 } : null;
}
