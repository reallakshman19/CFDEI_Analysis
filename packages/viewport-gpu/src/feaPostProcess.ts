import type { FeaResultPayload, VolumeMeshPayload } from "@g3d/core-contracts";

export type FeaScalarFieldKind =
  | "von_mises"
  | "displacement"
  | "safety_factor"
  | "element_quality"
  | "shell_membrane_vm"
  | "shell_bending_vm"
  | "tresca"
  | "max_principal"
  | "stress_error";

export interface FeaPostProcessBuffers {
  basePositions: Float32Array;
  displacements: Float32Array;
  scalars: Float32Array;
  vertexTriIds: Uint32Array;
  indices: Uint32Array;
  triElementIds: Uint32Array;
  minScalar: number;
  maxScalar: number;
}

export function buildFeaSkinBuffers(
  mesh: VolumeMeshPayload,
  result: FeaResultPayload,
  field: FeaScalarFieldKind
): FeaPostProcessBuffers {
  const bTris = mesh.boundaryTriIndices;
  const triCount = Math.floor(bTris.length / 3);
  const vCount = triCount * 3;

  const basePositions = new Float32Array(vCount * 3);
  const displacements = new Float32Array(vCount * 3);
  const scalars = new Float32Array(vCount);
  const vertexTriIds = new Uint32Array(vCount);
  const indices = new Uint32Array(vCount);

  let minScalar = Number.POSITIVE_INFINITY;
  let maxScalar = Number.NEGATIVE_INFINITY;

  for (let t = 0; t < triCount; t += 1) {
    const elemId = mesh.boundaryTriToElement[t] ?? 0;
    const elemQual = mesh.elementQuality[elemId] ?? 0;
    const triIdOneBased = t + 1;

    for (let k = 0; k < 3; k += 1) {
      const v = t * 3 + k;
      const g = bTris[v];
      const g3 = g * 3;
      const v3 = v * 3;

      basePositions[v3] = mesh.nodeCoordsF64[g3];
      basePositions[v3 + 1] = mesh.nodeCoordsF64[g3 + 1];
      basePositions[v3 + 2] = mesh.nodeCoordsF64[g3 + 2];

      const ux = result.nodalDisplacementF32[g3];
      const uy = result.nodalDisplacementF32[g3 + 1];
      const uz = result.nodalDisplacementF32[g3 + 2];
      displacements[v3] = ux;
      displacements[v3 + 1] = uy;
      displacements[v3 + 2] = uz;

      let s = 0;
      if (field === "von_mises") s = result.nodalVonMisesPaF32[g];
      else if (field === "displacement") s = Math.hypot(ux, uy, uz);
      else if (field === "safety_factor") s = result.nodalSafetyFactorF32[g];
      else if (field === "shell_membrane_vm") s=result.nodalShellMembraneVmPaF32?.[g]??NaN;
      else if (field === "shell_bending_vm") s=result.nodalShellBendingVmPaF32?.[g]??NaN;
      else if (field === "tresca") s = result.nodalTrescaPaF32?.[g] ?? NaN;
      else if (field === "max_principal") s = result.nodalPrincipalsPaF32?.[g * 3] ?? NaN;
      else if (field === "stress_error") s = result.nodalStressErrorPaF32?.[g] ?? NaN;
      else s = elemQual;

      scalars[v] = s;
      vertexTriIds[v] = triIdOneBased;
      indices[v] = v;

      if (s < minScalar) minScalar = s;
      if (s > maxScalar) maxScalar = s;
    }
  }

  return {
    basePositions,
    displacements,
    scalars,
    vertexTriIds,
    indices,
    triElementIds: mesh.boundaryTriToElement,
    minScalar: Number.isFinite(minScalar) ? minScalar : 0,
    maxScalar: Number.isFinite(maxScalar) ? maxScalar : 1,
  };
}

export const FEA_POST_WGSL = /* wgsl */ `
struct FeaUniforms {
  viewProj: mat4x4<f32>,
  cameraPos: vec4<f32>,
  clipPlane: vec4<f32>,
  range: vec4<f32>,
  highlight: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: FeaUniforms;

struct VsIn {
  @location(0) basePos: vec3<f32>,
  @location(1) disp: vec3<f32>,
  @location(2) scalar: f32,
  @location(3) triId: u32,
};

struct VsOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) scalar: f32,
  @location(2) @interpolate(flat) triId: u32,
};

@vertex
fn vsFea(in: VsIn) -> VsOut {
  var out: VsOut;
  let deformed = in.basePos + in.disp * u.range.z;
  out.clipPos = u.viewProj * vec4<f32>(deformed, 1.0);
  out.worldPos = deformed;
  out.scalar = in.scalar;
  out.triId = in.triId;
  return out;
}

fn turboColormap(x: f32) -> vec3<f32> {
  let t = clamp(x, 0.0, 1.0);
  let kRed   = vec4<f32>(0.13572138,  4.61539260, -42.66032258, 132.13108234);
  let kGreen = vec4<f32>(0.09140261,  2.19418839,   4.84296658, -14.18503333);
  let kBlue  = vec4<f32>(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  let kRed2  = vec2<f32>(-152.94239396, 59.28637943);
  let kGrn2  = vec2<f32>(   4.27729857,  2.82956604);
  let kBlu2  = vec2<f32>( -89.90310912, 27.34824973);

  let v4 = vec4<f32>(1.0, t, t * t, t * t * t);
  let v2 = v4.zw * v4.z;
  return clamp(vec3<f32>(
    dot(v4, kRed) + dot(v2, kRed2),
    dot(v4, kGreen) + dot(v2, kGrn2),
    dot(v4, kBlue) + dot(v2, kBlu2)
  ), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fsFea(in: VsOut) -> @location(0) vec4<f32> {
  if (u.clipPlane.w < 1e8 && dot(in.worldPos, u.clipPlane.xyz) < u.clipPlane.w) {
    discard;
  }

  let span = max(u.range.y - u.range.x, 1e-12);
  var t = clamp((in.scalar - u.range.x) / span, 0.0, 1.0);
  if (u.highlight.y > 0.5) { t = 1.0 - t; }
  if (u.range.w >= 2.0) { t = floor(t * u.range.w) / u.range.w; }

  var base = turboColormap(t);
  if (u.highlight.x > 0.0 && in.scalar >= u.highlight.x) {
    base = vec3<f32>(1.0, 0.12, 0.72);
  }

  let rawN = cross(dpdx(in.worldPos), dpdy(in.worldPos));
  let nLen = length(rawN);
  let N = select(vec3<f32>(0.0, 1.0, 0.0), rawN / nLen, nLen > 1e-8);
  let L = normalize(vec3<f32>(0.5, 0.85, 0.45));
  let shade = 0.42 + 0.58 * abs(dot(N, L));
  return vec4<f32>(base * shade, 1.0);
}

@fragment
fn fsFeaPick(in: VsOut) -> @location(0) vec4<f32> {
  if (u.clipPlane.w < 1e8 && dot(in.worldPos, u.clipPlane.xyz) < u.clipPlane.w) {
    discard;
  }
  let id = in.triId;
  return vec4<f32>(
    f32((id >> 24u) & 0xFFu) / 255.0,
    f32((id >> 16u) & 0xFFu) / 255.0,
    f32((id >> 8u) & 0xFFu) / 255.0,
    f32(id & 0xFFu) / 255.0
  );
}
`;
