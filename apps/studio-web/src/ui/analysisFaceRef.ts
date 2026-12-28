import type { TopoEntityRef } from "@g3d/core-contracts";
import type { ViewportPickHit } from "@g3d/viewport-gpu";

/** A display-kernel face ID is not a Gmsh entity tag. Keep the physical
 * face witness with every user-created analysis target. */
export function analysisFaceRef(hit: ViewportPickHit): TopoEntityRef {
  const p=hit.worldPoint, n=hit.worldNormal;
  if(!p || !n || !p.every(Number.isFinite) || !n.every(Number.isFinite) || Math.hypot(...n)<1e-8)
    throw new Error("Pick a CAD face interior to bind an analysis target.");
  return {nodeId:hit.nodeId,kind:"face",entityId:hit.faceId,signature:`${hit.nodeId}:face_${hit.faceId}|pt:${p.join(",")}|n:${n.join(",")}`};
}
