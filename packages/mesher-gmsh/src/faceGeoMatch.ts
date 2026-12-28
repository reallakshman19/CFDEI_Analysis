import type { Vec3 } from "@g3d/core-contracts";
import type { GmshApi } from "./gmshRuntime";

export interface ParsedFaceHint {
  cleanName: string;
  point: Vec3 | null;
  normal: Vec3 | null;
}

export function parseFaceHint(rawName: string): ParsedFaceHint {
  const parts = rawName.split("|");
  const cleanName = parts[0];
  let point: Vec3 | null = null;
  let normal: Vec3 | null = null;
  for (const part of parts.slice(1)) {
    if (part.startsWith("pt:")) {
      const nums = part.slice(3).split(",").map(Number);
      if (nums.length === 3 && nums.every(Number.isFinite)) point = [nums[0], nums[1], nums[2]];
    } else if (part.startsWith("n:")) {
      const nums = part.slice(2).split(",").map(Number);
      if (nums.length === 3 && nums.every(Number.isFinite)) {
        const len = Math.hypot(nums[0], nums[1], nums[2]);
        if (len > 1e-12) normal = [nums[0] / len, nums[1] / len, nums[2] / len];
      }
    }
  }
  return { cleanName, point, normal };
}

function pointToTriangleDistSq(p: Vec3, a: Vec3, b: Vec3, c: Vec3): { distSq: number; normal: Vec3 } {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  const uNorm: Vec3 = [nx / nLen, ny / nLen, nz / nLen];

  const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2];
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  let closest: Vec3;
  if (d1 <= 0 && d2 <= 0) {
    closest = a;
  } else {
    const bpx = p[0] - b[0], bpy = p[1] - b[1], bpz = p[2] - b[2];
    const d3 = abx * bpx + aby * bpy + abz * bpz;
    const d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) {
      closest = b;
    } else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) {
        const v = d1 / (d1 - d3);
        closest = [a[0] + v * abx, a[1] + v * aby, a[2] + v * abz];
      } else {
        const cpx = p[0] - c[0], cpy = p[1] - c[1], cpz = p[2] - c[2];
        const d5 = abx * cpx + aby * cpy + abz * cpz;
        const d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) {
          closest = c;
        } else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) {
            const w = d2 / (d2 - d6);
            closest = [a[0] + w * acx, a[1] + w * acy, a[2] + w * acz];
          } else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
              const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
              closest = [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])];
            } else {
              const denom = 1 / (va + vb + vc);
              const v = vb * denom;
              const w = vc * denom;
              closest = [a[0] + abx * v + acx * w, a[1] + aby * v + acy * w, a[2] + abz * v + acz * w];
            }
          }
        }
      }
    }
  }
  const dx = p[0] - closest[0], dy = p[1] - closest[1], dz = p[2] - closest[2];
  return { distSq: dx * dx + dy * dy + dz * dz, normal: uNorm };
}

export function matchBoundaryFaceByGeometry(
  gmsh: GmshApi,
  boundaryFaceTags: ReadonlySet<number>,
  point: Vec3,
  normal: Vec3 | null
): number | null {
  const { nodeTags, coord } = gmsh.model.mesh.getNodes();
  const posByTag = new Map<number, Vec3>();
  for (let i = 0; i < nodeTags.length; i += 1) {
    const i3 = i * 3;
    posByTag.set(Math.trunc(nodeTags[i]), [coord[i3], coord[i3 + 1], coord[i3 + 2]]);
  }

  const candidates=new Map<number,number>();
  const box=gmsh.model.getBoundingBox(-1,-1);
  const tolerance=Math.max(1e-8,1e-4*Math.hypot(box.xmax-box.xmin,box.ymax-box.ymin,box.zmax-box.zmin));

  for (const bTag of boundaryFaceTags) {
    const { elementTypes, nodeTags: triLists } = gmsh.model.mesh.getElements(2, bTag);
    for (let b = 0; b < elementTypes.length; b += 1) {
      const kind = Math.trunc(elementTypes[b]);
      if (kind !== 2 && kind !== 9) continue;
      const stride = kind === 9 ? 6 : 3;
      const flat = triLists[b];
      for (let i = 0; i + 2 < flat.length; i += stride) {
        const pa = posByTag.get(Math.trunc(flat[i]));
        const pb = posByTag.get(Math.trunc(flat[i + 1]));
        const pc = posByTag.get(Math.trunc(flat[i + 2]));
        if (!pa || !pb || !pc) continue;
        const { distSq, normal: triN } = pointToTriangleDistSq(point, pa, pb, pc);
        const alignment=normal?Math.abs(triN[0]*normal[0]+triN[1]*normal[1]+triN[2]*normal[2]):1;
        const distance=Math.sqrt(distSq);
        if(alignment<0.98 || distance>tolerance)continue;
        candidates.set(bTag,Math.min(candidates.get(bTag)??Infinity,distance));
      }
    }
  }
  return candidates.size===1?[...candidates.keys()][0]:null;
}
