import type { FeaResultPayload, Vec3, VolumeMeshPayload } from "@g3d/core-contracts";
import { projectWorldToCss } from "./feaPinnedProbes";
import type { FeaScalarFieldKind } from "./feaPostProcess";
import type { FeaHotspotAnchor, FeaHotspotPair, ProjectedHotspot, ViewportClipPlane } from "./types";

export type { FeaHotspotAnchor, FeaHotspotPair };

export function extractFeaHotspots(
  mesh: VolumeMeshPayload,
  result: FeaResultPayload,
  field: FeaScalarFieldKind
): FeaHotspotPair | null {
  const nodeCount = Math.floor(mesh.nodeCoordsF64.length / 3);
  if (nodeCount === 0) return null;

  let maxIdx = 0;
  let minIdx = 0;
  let maxVal = Number.NEGATIVE_INFINITY;
  let minVal = Number.POSITIVE_INFINITY;

  for (let n = 0; n < nodeCount; n += 1) {
    const n3 = n * 3;
    let s = 0;
    if (field === "von_mises") s = result.nodalVonMisesPaF32[n] ?? 0;
    else if (field === "displacement") {
      s = Math.hypot(
        result.nodalDisplacementF32[n3] ?? 0,
        result.nodalDisplacementF32[n3 + 1] ?? 0,
        result.nodalDisplacementF32[n3 + 2] ?? 0
      );
    } else if (field === "safety_factor") s = result.nodalSafetyFactorF32[n] ?? 99.9;
    else if (field === "shell_membrane_vm") s=result.nodalShellMembraneVmPaF32?.[n]??NaN;
    else if (field === "shell_bending_vm") s=result.nodalShellBendingVmPaF32?.[n]??NaN;
    else if (field === "tresca") s = result.nodalTrescaPaF32?.[n] ?? NaN;
    else if (field === "max_principal") s = result.nodalPrincipalsPaF32?.[n3] ?? NaN;
    else if (field === "stress_error") s = result.nodalStressErrorPaF32?.[n] ?? NaN;
    else s = 1;

    if (s > maxVal) { maxVal = s; maxIdx = n; }
    if (s < minVal) { minVal = s; minIdx = n; }
  }

  if(!Number.isFinite(maxVal)||!Number.isFinite(minVal))return null;
  const makeAnchor = (kind: "max" | "min", idx: number, value: number): FeaHotspotAnchor => {
    const i3 = idx * 3;
    return {
      kind,
      nodeIndex: idx,
      value,
      undeformedPos: [mesh.nodeCoordsF64[i3], mesh.nodeCoordsF64[i3 + 1], mesh.nodeCoordsF64[i3 + 2]],
      displacementVecM: [
        result.nodalDisplacementF32[i3] ?? 0,
        result.nodalDisplacementF32[i3 + 1] ?? 0,
        result.nodalDisplacementF32[i3 + 2] ?? 0,
      ],
    };
  };

  return {
    max: makeAnchor("max", maxIdx, maxVal),
    min: makeAnchor("min", minIdx, minVal),
  };
}

export function projectFeaHotspots(
  pair: FeaHotspotPair,
  viewProj: Float32Array,
  cssWidth: number,
  cssHeight: number,
  deformScale: number,
  clipPlane: ViewportClipPlane
): ProjectedHotspot[] {
  return [pair.max, pair.min].map((h) => {
    const pos: Vec3 = [
      h.undeformedPos[0] + h.displacementVecM[0] * deformScale,
      h.undeformedPos[1] + h.displacementVecM[1] * deformScale,
      h.undeformedPos[2] + h.displacementVecM[2] * deformScale,
    ];
    const clipped =
      clipPlane.enabled &&
      pos[0] * clipPlane.normal[0] + pos[1] * clipPlane.normal[1] + pos[2] * clipPlane.normal[2] < clipPlane.offset;
    // Three.js WebGL2 clip space uses [-1, 1] depth
    const proj = projectWorldToCss(pos, viewProj, cssWidth, cssHeight, false);
    const inView = proj.x >= -16 && proj.x <= cssWidth + 16 && proj.y >= -16 && proj.y <= cssHeight + 16;
    return {
      kind: h.kind,
      value: h.value,
      nodeIndex: h.nodeIndex,
      cssX: proj.x,
      cssY: proj.y,
      visible: !clipped && proj.inFront && proj.inDepth && inView,
    };
  });
}
