import type { MeshBufferPayload, Vec3 } from "@g3d/core-contracts";
import { foamHeader } from "./openFoamSystemDicts";

export interface FeatureEdgeExtractResult {
  eMeshText: string;
  pointCount: number;
  edgeCount: number;
}

function quantKey(x: number, y: number, z: number): string {
  return `${Math.round(x * 1e5)}:${Math.round(y * 1e5)}:${Math.round(z * 1e5)}`;
}

/**
 * Extracts sharp geometric feature edges from CAD surface triangles (dihedral angle >= featureAngleDeg
 * or open boundary edges) and writes a valid OpenFOAM ASCII `featureEdgeMesh` (.eMesh).
 */
export function extractOpenFoamFeatureEdges(
  solidName: string,
  mesh: MeshBufferPayload,
  featureAngleDeg = 30
): FeatureEdgeExtractResult {
  const cleanName = solidName.replace(/[^A-Za-z0-9_]/g, "_") || "obstacle";
  const pos = mesh.positions;
  const idx = mesh.indices;
  const triCount = Math.floor(idx.length / 3);
  const cosLimit = Math.cos((Math.max(5, Math.min(175, featureAngleDeg)) * Math.PI) / 180);

  const vertKeyToId = new Map<string, number>();
  const uniquePts: Vec3[] = [];
  const vertOf = (nodeIdx: number): number => {
    const i3 = nodeIdx * 3;
    const x = pos[i3], y = pos[i3 + 1], z = pos[i3 + 2];
    const k = quantKey(x, y, z);
    const existing = vertKeyToId.get(k);
    if (existing !== undefined) return existing;
    const next = uniquePts.length;
    vertKeyToId.set(k, next);
    uniquePts.push([x, y, z]);
    return next;
  };

  interface EdgeRec { u: number; v: number; normals: Vec3[] }
  const edgeMap = new Map<string, EdgeRec>();

  for (let t = 0; t < triCount; t += 1) {
    const v0 = vertOf(idx[t * 3]);
    const v1 = vertOf(idx[t * 3 + 1]);
    const v2 = vertOf(idx[t * 3 + 2]);
    if (v0 === v1 || v1 === v2 || v0 === v2) continue;

    const a = uniquePts[v0], b = uniquePts[v1], c = uniquePts[v2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-18) continue;
    const normal: Vec3 = [nx / len, ny / len, nz / len];

    for (const [p, q] of [[v0, v1], [v1, v2], [v2, v0]] as const) {
      const lo = p < q ? p : q;
      const hi = p < q ? q : p;
      const eKey = `${lo}:${hi}`;
      let rec = edgeMap.get(eKey);
      if (!rec) { rec = { u: lo, v: hi, normals: [] }; edgeMap.set(eKey, rec); }
      rec.normals.push(normal);
    }
  }

  const featureEdges: Array<[number, number]> = [];
  const usedMap = new Map<number, number>();
  const featurePts: Vec3[] = [];
  const compactPt = (id: number): number => {
    const cur = usedMap.get(id);
    if (cur !== undefined) return cur;
    const nxt = featurePts.length;
    usedMap.set(id, nxt);
    featurePts.push(uniquePts[id]);
    return nxt;
  };

  for (const rec of edgeMap.values()) {
    let isSharp = rec.normals.length === 1;
    if (!isSharp && rec.normals.length >= 2) {
      for (let i = 0; i < rec.normals.length && !isSharp; i += 1) {
        for (let j = i + 1; j < rec.normals.length; j += 1) {
          const n1 = rec.normals[i], n2 = rec.normals[j];
          const dot = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
          if (dot <= cosLimit) { isSharp = true; break; }
        }
      }
    }
    if (isSharp) featureEdges.push([compactPt(rec.u), compactPt(rec.v)]);
  }

  const header = foamHeader("featureEdgeMesh", "constant/triSurface", `${cleanName}.eMesh`);
  const ptsBody = featurePts.map((p) => `(${p[0].toExponential(6)} ${p[1].toExponential(6)} ${p[2].toExponential(6)})`).join("\n");
  const edgesBody = featureEdges.map(([u, v]) => `(${u} ${v})`).join("\n");

  return {
    eMeshText: `${header}\n${featurePts.length}\n(\n${ptsBody}\n)\n\n${featureEdges.length}\n(\n${edgesBody}\n)\n`,
    pointCount: featurePts.length,
    edgeCount: featureEdges.length,
  };
}
