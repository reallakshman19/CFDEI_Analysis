import type {
  FeaResultPayload,
  Vec3,
  VolumeMeshPayload,
  VolumetricSlicePayload,
} from "@g3d/core-contracts";
import * as THREE from "three";
import { buildFeaSkinBuffers, type FeaPostProcessBuffers } from "./feaPostProcess";
import { evaluateFeaProbeAtTriangle, type FeaProbeHit } from "./feaProbe";
import type { FeaAnimationMode, ViewportClipPlane, ViewportFeaStyle } from "./types";

const FEA_THREE_VS = /* glsl */ `
attribute vec3 aDisp;
attribute float aScalar;

uniform float uDeformScale;

varying vec3 vWorldPos;
varying float vScalar;

void main() {
  vec3 deformed = position + aDisp * uDeformScale;
  vec4 wp = modelMatrix * vec4(deformed, 1.0);
  vWorldPos = wp.xyz;
  vScalar = aScalar;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FEA_THREE_FS = /* glsl */ `
precision highp float;

varying vec3 vWorldPos;
varying float vScalar;

uniform vec4 uClipPlane;
uniform vec4 uRange;      // x=minVal, y=maxVal, z=deformScale, w=isoBands
uniform vec4 uHighlight;  // x=yieldThreshold, y=invertColormap, z=isSliceCap

vec3 turboColormap(float x) {
  float t = clamp(x, 0.0, 1.0);
  vec4 kRed   = vec4(0.13572138,  4.61539260, -42.66032258, 132.13108234);
  vec4 kGreen = vec4(0.09140261,  2.19418839,   4.84296658, -14.18503333);
  vec4 kBlue  = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  vec2 kRed2  = vec2(-152.94239396, 59.28637943);
  vec2 kGrn2  = vec2(   4.27729857,  2.82956604);
  vec2 kBlu2  = vec2( -89.90310912, 27.34824973);

  vec4 v4 = vec4(1.0, t, t * t, t * t * t);
  vec2 v2 = v4.zw * v4.z;
  return clamp(vec3(
    dot(v4, kRed) + dot(v2, kRed2),
    dot(v4, kGreen) + dot(v2, kGrn2),
    dot(v4, kBlue) + dot(v2, kBlu2)
  ), vec3(0.0), vec3(1.0));
}

void main() {
  // Discard exterior skin beyond clip plane; keep solid volumetric slice cap intact
  if (uHighlight.z < 0.5 && uClipPlane.w < 1e8 && dot(vWorldPos, uClipPlane.xyz) < uClipPlane.w) {
    discard;
  }

  float span = max(uRange.y - uRange.x, 1e-12);
  float t = clamp((vScalar - uRange.x) / span, 0.0, 1.0);
  if (uHighlight.y > 0.5) t = 1.0 - t;
  if (uRange.w >= 2.0) t = floor(t * uRange.w) / uRange.w;

  vec3 base = turboColormap(t);
  if (uHighlight.x > 0.0 && vScalar >= uHighlight.x) {
    base = vec3(1.0, 0.12, 0.72);
  }

  vec3 rawN = cross(dFdx(vWorldPos), dFdy(vWorldPos));
  float nLen = length(rawN);
  vec3 N = nLen > 1e-8 ? (rawN / nLen) : vec3(0.0, 1.0, 0.0);
  vec3 L = normalize(vec3(0.55, 0.85, 0.45));
  float shade = uHighlight.z > 0.5 ? (0.72 + 0.28 * abs(dot(N, L))) : (0.45 + 0.55 * abs(dot(N, L)));
  gl_FragColor = vec4(base * shade, 1.0);
}
`;

const FEA_WIRE_FS = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;
uniform vec4 uClipPlane;
void main() {
  if (uClipPlane.w < 1e8 && dot(vWorldPos, uClipPlane.xyz) < uClipPlane.w) discard;
  gl_FragColor = vec4(0.06, 0.09, 0.14, 0.35);
}
`;

export class FeaRenderLayer {
  readonly root = new THREE.Group();

  private skinMesh: THREE.Mesh | null = null;
  private skinWireMesh: THREE.Mesh | null = null;
  private sliceCapMesh: THREE.Mesh | null = null;
  private slicePayload: VolumetricSlicePayload | null = null;

  private readonly skinMat: THREE.ShaderMaterial;
  private readonly sliceCapMat: THREE.ShaderMaterial;
  private readonly wireMat: THREE.ShaderMaterial;

  private activeMesh: VolumeMeshPayload | null = null;
  private activeResult: FeaResultPayload | null = null;
  private style: ViewportFeaStyle | null = null;
  private clipPlane: ViewportClipPlane = { enabled: false, normal: [0, 1, 0], offset: 0 };

  private animMode: FeaAnimationMode = "off";
  private animPhaseRad = 0;
  private lastAnimMs = 0;
  private effectiveDeformScale = 0;

  constructor() {
    this.root.name = "__fea_post_layer__";
    const makeUniforms = (isSliceCap: number) => ({
      uDeformScale: { value: 0 },
      uClipPlane: { value: new THREE.Vector4(0, 1, 0, 1e9) },
      uRange: { value: new THREE.Vector4(0, 1, 0, 0) },
      uHighlight: { value: new THREE.Vector4(0, 0, isSliceCap, 0) },
    });

    this.skinMat = new THREE.ShaderMaterial({
      vertexShader: FEA_THREE_VS,
      fragmentShader: FEA_THREE_FS,
      side: THREE.DoubleSide,
      uniforms: makeUniforms(0),
    });

    this.sliceCapMat = new THREE.ShaderMaterial({
      vertexShader: FEA_THREE_VS,
      fragmentShader: FEA_THREE_FS,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: makeUniforms(1),
    });

    this.wireMat = new THREE.ShaderMaterial({
      vertexShader: FEA_THREE_VS,
      fragmentShader: FEA_WIRE_FS,
      wireframe: true,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uDeformScale: { value: 0 },
        uClipPlane: { value: new THREE.Vector4(0, 1, 0, 1e9) },
      },
    });
  }

  get isActive(): boolean {
    return this.skinMesh !== null && this.style !== null;
  }

  get currentStyle(): ViewportFeaStyle | null {
    return this.style;
  }

  get currentDeformScale(): number {
    return this.effectiveDeformScale;
  }

  get showUndeformedEdges(): boolean {
    return this.style?.showUndeformedEdges ?? true;
  }

  get currentMesh(): VolumeMeshPayload | null {
    return this.activeMesh;
  }

  get currentResult(): FeaResultPayload | null {
    return this.activeResult;
  }

  setResult(mesh: VolumeMeshPayload, result: FeaResultPayload, style: ViewportFeaStyle): FeaPostProcessBuffers {
    this.clearSkinOnly();
    this.activeMesh = mesh;
    this.activeResult = result;
    const buffers = buildFeaSkinBuffers(mesh, result, style.field);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(buffers.basePositions, 3));
    geo.setAttribute("aDisp", new THREE.BufferAttribute(buffers.displacements, 3));
    geo.setAttribute("aScalar", new THREE.BufferAttribute(buffers.scalars, 1));
    geo.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();

    this.skinMesh = new THREE.Mesh(geo, this.skinMat);
    this.skinMesh.frustumCulled = false; // Deformed positions can extend beyond undeformed bbox
    this.root.add(this.skinMesh);

    this.skinWireMesh = new THREE.Mesh(geo, this.wireMat);
    this.skinWireMesh.frustumCulled = false;
    this.skinWireMesh.visible = Boolean(style.showMeshWireframe);
    this.skinWireMesh.renderOrder = 2;
    this.root.add(this.skinWireMesh);

    this.style = {
      ...style,
      minVal: Number.isFinite(style.minVal) ? style.minVal : buffers.minScalar,
      maxVal: Number.isFinite(style.maxVal) ? style.maxVal : buffers.maxScalar,
    };
    this.effectiveDeformScale = this.style.deformScale;
    this.syncUniforms();
    return buffers;
  }

  /** Renders solid interior cross-section triangles emitted by Rust `slice_tet_mesh_by_plane` */
  setVolumetricSliceCap(slice: VolumetricSlicePayload | null): void {
    if (this.sliceCapMesh) {
      this.root.remove(this.sliceCapMesh);
      this.sliceCapMesh.geometry.dispose();
      this.sliceCapMesh = null;
    }
    this.slicePayload = slice;
    if (!slice || slice.triangleCount === 0) return;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(slice.basePositionsF32, 3));
    geo.setAttribute("aDisp", new THREE.BufferAttribute(slice.displacementsF32, 3));
    geo.setAttribute("aScalar", new THREE.BufferAttribute(slice.scalarsF32, 1));
    geo.computeBoundingSphere();

    this.sliceCapMesh = new THREE.Mesh(geo, this.sliceCapMat);
    this.sliceCapMesh.frustumCulled = false;
    this.sliceCapMesh.renderOrder = 1;
    this.root.add(this.sliceCapMesh);
    this.syncUniforms();
  }

  updateStyle(style: ViewportFeaStyle): void {
    const prevField = this.style?.field;
    this.style = { ...style };
    if (this.activeMesh && this.activeResult && prevField !== style.field) {
      this.setResult(this.activeMesh, this.activeResult, style);
      return;
    }
    if (this.skinWireMesh) {
      this.skinWireMesh.visible = Boolean(style.showMeshWireframe);
    }
    if (this.animMode === "off") {
      this.effectiveDeformScale = style.deformScale;
    }
    this.syncUniforms();
  }

  setClipPlane(clipPlane: ViewportClipPlane): void {
    this.clipPlane = { ...clipPlane, normal: [...clipPlane.normal] };
    if (!clipPlane.enabled) {
      this.setVolumetricSliceCap(null);
    }
    this.syncUniforms();
  }

  setAnimationMode(mode: FeaAnimationMode): void {
    this.animMode = mode;
    this.lastAnimMs = performance.now();
    if (mode === "off" && this.style) {
      this.effectiveDeformScale = this.style.deformScale;
      this.syncUniforms();
    }
  }

  /** Advances smooth static ramp or modal sinusoidal animation; returns true while running */
  tickAnimation(nowMs: number): boolean {
    if (this.animMode === "off" || !this.isActive || !this.style) return false;
    const dtSec = Math.min(0.1, Math.max(0, (nowMs - this.lastAnimMs) * 0.001));
    this.lastAnimMs = nowMs;
    this.animPhaseRad += dtSec * 3.2;

    const factor =
      this.animMode === "modal_harmonic"
        ? Math.sin(this.animPhaseRad)
        : 0.5 * (1 - Math.cos(this.animPhaseRad));
    this.effectiveDeformScale = this.style.deformScale * factor;
    this.syncUniforms();
    return true;
  }

  private syncUniforms(): void {
    const s = this.style;
    const clipW = this.clipPlane.enabled ? this.clipPlane.offset : 1e9;
    for (const mat of [this.skinMat, this.sliceCapMat]) {
      mat.uniforms.uDeformScale.value = this.effectiveDeformScale;
      mat.uniforms.uClipPlane.value.set(
        this.clipPlane.normal[0], this.clipPlane.normal[1], this.clipPlane.normal[2], clipW
      );
      if (s) {
        mat.uniforms.uRange.value.set(s.minVal, s.maxVal, this.effectiveDeformScale, s.isoBands);
        mat.uniforms.uHighlight.value.x = s.yieldThresholdPa;
        mat.uniforms.uHighlight.value.y = s.invertColormap ? 1 : 0;
      }
    }
    this.wireMat.uniforms.uDeformScale.value = this.effectiveDeformScale;
    this.wireMat.uniforms.uClipPlane.value.set(
      this.clipPlane.normal[0], this.clipPlane.normal[1], this.clipPlane.normal[2], clipW
    );
  }

  /**
   * Exact deformed ray probing across BOTH the exterior skin and solid volumetric slice cap.
   * Uses a fast exact triangle test against deformed positions matching the vertex shader.
   */
  probeRay(rayOrigin: Vec3, rayDir: Vec3): FeaProbeHit | null {
    if (!this.activeMesh || !this.activeResult || !this.style) return null;
    const mesh = this.activeMesh;
    const result = this.activeResult;
    const scale = this.effectiveDeformScale;
    const bTris = mesh.boundaryTriIndices;
    const triCount = Math.floor(bTris.length / 3);

    let bestDist = Number.POSITIVE_INFINITY;
    let bestTri = -1;

    const hitDeformedTri = (
      p0x: number, p0y: number, p0z: number,
      p1x: number, p1y: number, p1z: number,
      p2x: number, p2y: number, p2z: number
    ): number => {
      const e1x = p1x - p0x, e1y = p1y - p0y, e1z = p1z - p0z;
      const e2x = p2x - p0x, e2y = p2y - p0y, e2z = p2z - p0z;
      const hx = rayDir[1] * e2z - rayDir[2] * e2y;
      const hy = rayDir[2] * e2x - rayDir[0] * e2z;
      const hz = rayDir[0] * e2y - rayDir[1] * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-12) return -1;
      const inv = 1 / det;
      const sx = rayOrigin[0] - p0x, sy = rayOrigin[1] - p0y, sz = rayOrigin[2] - p0z;
      const u = (sx * hx + sy * hy + sz * hz) * inv;
      if (u < -1e-5 || u > 1 + 1e-5) return -1;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (rayDir[0] * qx + rayDir[1] * qy + rayDir[2] * qz) * inv;
      if (v < -1e-5 || u + v > 1 + 1e-5) return -1;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      return t > 1e-5 ? t : -1;
    };

    const c = mesh.nodeCoordsF64;
    const u = result.nodalDisplacementF32;
    const clipOn = this.clipPlane.enabled;
    const [cnx, cny, cnz] = this.clipPlane.normal;
    const cOff = this.clipPlane.offset;

    for (let t = 0; t < triCount; t += 1) {
      const a3 = bTris[t * 3] * 3, b3 = bTris[t * 3 + 1] * 3, c3 = bTris[t * 3 + 2] * 3;
      const p0x = c[a3] + u[a3] * scale, p0y = c[a3 + 1] + u[a3 + 1] * scale, p0z = c[a3 + 2] + u[a3 + 2] * scale;
      const p1x = c[b3] + u[b3] * scale, p1y = c[b3 + 1] + u[b3 + 1] * scale, p1z = c[b3 + 2] + u[b3 + 2] * scale;
      const p2x = c[c3] + u[c3] * scale, p2y = c[c3 + 1] + u[c3 + 1] * scale, p2z = c[c3 + 2] + u[c3 + 2] * scale;

      const dist = hitDeformedTri(p0x, p0y, p0z, p1x, p1y, p1z, p2x, p2y, p2z);
      if (dist > 0 && dist < bestDist) {
        if (clipOn) {
          const hx = rayOrigin[0] + rayDir[0] * dist;
          const hy = rayOrigin[1] + rayDir[1] * dist;
          const hz = rayOrigin[2] + rayDir[2] * dist;
          if (hx * cnx + hy * cny + hz * cnz < cOff) continue;
        }
        bestDist = dist;
        bestTri = t;
      }
    }

    // Also test solid volumetric slice cap triangles if closer
    if (this.slicePayload && this.slicePayload.triangleCount > 0) {
      const sp = this.slicePayload;
      for (let t = 0; t < sp.triangleCount; t += 1) {
        const b = t * 9;
        const p0x = sp.basePositionsF32[b] + sp.displacementsF32[b] * scale;
        const p0y = sp.basePositionsF32[b + 1] + sp.displacementsF32[b + 1] * scale;
        const p0z = sp.basePositionsF32[b + 2] + sp.displacementsF32[b + 2] * scale;
        const p1x = sp.basePositionsF32[b + 3] + sp.displacementsF32[b + 3] * scale;
        const p1y = sp.basePositionsF32[b + 4] + sp.displacementsF32[b + 4] * scale;
        const p1z = sp.basePositionsF32[b + 5] + sp.displacementsF32[b + 5] * scale;
        const p2x = sp.basePositionsF32[b + 6] + sp.displacementsF32[b + 6] * scale;
        const p2y = sp.basePositionsF32[b + 7] + sp.displacementsF32[b + 7] * scale;
        const p2z = sp.basePositionsF32[b + 8] + sp.displacementsF32[b + 8] * scale;

        const dist = hitDeformedTri(p0x, p0y, p0z, p1x, p1y, p1z, p2x, p2y, p2z);
        if (dist > 0 && dist < bestDist) {
          bestDist = dist;
          const elemId = sp.triElementIds[t] ?? 0;
          const sAvg = (sp.scalarsF32[t * 3] + sp.scalarsF32[t * 3 + 1] + sp.scalarsF32[t * 3 + 2]) / 3;
          const ux = (sp.displacementsF32[b] + sp.displacementsF32[b + 3] + sp.displacementsF32[b + 6]) / 3;
          const uy = (sp.displacementsF32[b + 1] + sp.displacementsF32[b + 4] + sp.displacementsF32[b + 7]) / 3;
          const uz = (sp.displacementsF32[b + 2] + sp.displacementsF32[b + 5] + sp.displacementsF32[b + 8]) / 3;
          return {
            boundaryTriIndex: -1,
            elementId: elemId,
            worldPos: [
              rayOrigin[0] + rayDir[0] * dist,
              rayOrigin[1] + rayDir[1] * dist,
              rayOrigin[2] + rayDir[2] * dist,
            ],
            vonMisesPa: this.style.field === "von_mises" ? sAvg : 0,
            displacementVecM: [ux, uy, uz],
            displacementMagM: Math.hypot(ux, uy, uz),
            safetyFactor: this.style.field === "safety_factor" ? sAvg : 99.9,
            elementQuality: mesh.elementQuality[elemId] ?? 0,
            barycentric: [1 / 3, 1 / 3, 1 / 3],
          };
        }
      }
    }

    if (bestTri < 0) return null;
    return evaluateFeaProbeAtTriangle(bestTri, rayOrigin, rayDir, mesh, result, scale);
  }

  private clearSkinOnly(): void {
    if (this.skinMesh) {
      this.root.remove(this.skinMesh);
      this.skinMesh.geometry.dispose();
      this.skinMesh = null;
    }
    if (this.skinWireMesh) {
      this.root.remove(this.skinWireMesh);
      this.skinWireMesh = null;
    }
  }

  clear(): void {
    this.clearSkinOnly();
    this.setVolumetricSliceCap(null);
    this.activeMesh = null;
    this.activeResult = null;
    this.style = null;
    this.animMode = "off";
  }

  dispose(): void {
    this.clear();
    this.skinMat.dispose();
    this.sliceCapMat.dispose();
    this.wireMat.dispose();
  }
}
