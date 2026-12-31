import * as THREE from "three";

export interface ShellSubmodelRenderData {
  nodeCoordsF32: Float32Array;
  quadConnU32: Uint32Array;
  elemRegion: Uint8Array;
  weldToeRing: Uint32Array;
  nodalDispF32?: Float32Array;
  nodalVonMisesF32?: Float32Array;
  deformScale?: number;
  band?:{element:number;value:number}[];
}

function turboRgb01(x: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, x));
  const r = Math.max(0, Math.min(1, 0.1357 + 4.6154 * t - 42.6603 * t * t + 132.1311 * t * t * t - 152.9424 * t ** 4 + 59.2864 * t ** 5));
  const g = Math.max(0, Math.min(1, 0.0914 + 2.1942 * t + 4.843 * t * t - 14.185 * t * t * t + 4.2773 * t ** 4 + 2.8296 * t ** 5));
  const b = Math.max(0, Math.min(1, 0.1067 + 12.6419 * t - 60.582 * t * t + 110.3628 * t * t * t - 89.9031 * t ** 4 + 27.3482 * t ** 5));
  return [r, g, b];
}

const REGION_RGB: Record<number, [number, number, number]> = {
  0: [0.56, 0.64, 0.74], // Header carbon steel
  1: [0.16, 0.76, 0.56], // Reinforcing pad emerald
  2: [0.32, 0.66, 0.94], // Branch pipe sky blue
};

/**
 * Renders an interactive 3D MITC4 quad shell sub-model (header + pad + branch)
 * with either region shading or real deformed Turbo Von Mises stress contours,
 * crisp quad mesh edges, and a highlighted 360-deg weld-toe seam loop.
 */
export class ShellSubmodelLayer {
  readonly root = new THREE.Group();
  private solidMesh: THREE.Mesh | null = null;
  private wireLines: THREE.LineSegments | null = null;
  private weldLoop: THREE.LineLoop | null = null;

  constructor() {
    this.root.name = "__mitc4_shell_submodel__";
  }

  get isActive(): boolean {
    return this.solidMesh !== null;
  }

  setSubmodel(data: ShellSubmodelRenderData | null): void {
    this.clear();
    if (!data || data.quadConnU32.length < 4) return;

    const coords = data.nodeCoordsF32;
    const quads = data.quadConnU32;
    const disp = data.nodalDispF32;
    const vm = data.nodalVonMisesF32;
    const scale = data.deformScale ?? 25;
    const quadCount = Math.floor(quads.length / 4);

    let vmMax = 1e-6;
    if (vm) {
      for (let i = 0; i < vm.length; i += 1) if (vm[i] > vmMax) vmMax = vm[i];
    }

    // Build non-indexed triangle buffers (2 tris = 6 verts per quad) for crisp region/contour shading
    const positions = new Float32Array(quadCount * 6 * 3);
    const colors = new Float32Array(quadCount * 6 * 3);
    const wirePos = new Float32Array(quadCount * 8 * 3);

    const getPos = (n: number): [number, number, number] => {
      const i3 = n * 3;
      const dx = disp ? (disp[i3] ?? 0) * scale : 0;
      const dy = disp ? (disp[i3 + 1] ?? 0) * scale : 0;
      const dz = disp ? (disp[i3 + 2] ?? 0) * scale : 0;
      return [coords[i3] + dx, coords[i3 + 1] + dy, coords[i3 + 2] + dz];
    };

    const getCol = (n: number, reg: number): [number, number, number] => {
      if (vm) return turboRgb01((vm[n] ?? 0) / vmMax);
      return REGION_RGB[reg] ?? REGION_RGB[0];
    };

    const field=data.band&&new Map(data.band.map(v=>[v.element,v.value]));
    const limit=Math.max(1e-12,...(data.band??[]).map(v=>Math.abs(v.value)));
    function tint(q:number):[number,number,number]{
      const value=field?.get(q);
      if(value===undefined)return [.24,.27,.3];
      const f=1-Math.abs(value)/limit;
      return value>=0?[1,.9*f,.85*f]:[.84*f,.1+.8*f,1];
    }
    let pOff = 0;
    let wOff = 0;
    for (let q = 0; q < quadCount; q += 1) {
      const b = q * 4;
      const n0 = quads[b], n1 = quads[b + 1], n2 = quads[b + 2], n3 = quads[b + 3];
      const reg = data.elemRegion[q] ?? 0;

      const p0 = getPos(n0), p1 = getPos(n1), p2 = getPos(n2), p3 = getPos(n3);
      const c0 = getCol(n0, reg), c1 = getCol(n1, reg), c2 = getCol(n2, reg), c3 = getCol(n3, reg);

      // Tri 1: (0,1,2), Tri 2: (0,2,3)
      const triPts = [p0, p1, p2, p0, p2, p3];
      const triCols = field?Array(6).fill(tint(q)):[c0, c1, c2, c0, c2, c3];
      for (let k = 0; k < 6; k += 1) {
        positions[pOff] = triPts[k][0]; positions[pOff + 1] = triPts[k][1]; positions[pOff + 2] = triPts[k][2];
        colors[pOff] = triCols[k][0]; colors[pOff + 1] = triCols[k][1]; colors[pOff + 2] = triCols[k][2];
        pOff += 3;
      }

      // 4 quad edges for crisp mesh inspection
      const edges = [p0, p1, p1, p2, p2, p3, p3, p0];
      for (let k = 0; k < 8; k += 1) {
        wirePos[wOff] = edges[k][0]; wirePos[wOff + 1] = edges[k][1]; wirePos[wOff + 2] = edges[k][2];
        wOff += 3;
      }
    }

    const solidGeo = new THREE.BufferGeometry();
    solidGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    solidGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    solidGeo.computeVertexNormals();
    solidGeo.computeBoundingBox();
    solidGeo.computeBoundingSphere();

    const solidMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      metalness: vm ? 0.12 : 0.35,
      roughness: vm ? 0.55 : 0.4,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.solidMesh = new THREE.Mesh(solidGeo, solidMat);
    this.solidMesh.castShadow = true;
    this.solidMesh.receiveShadow = true;
    this.root.add(this.solidMesh);

    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute("position", new THREE.BufferAttribute(wirePos, 3));
    const wireMat = new THREE.LineBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.45 });
    this.wireLines = new THREE.LineSegments(wireGeo, wireMat);
    this.wireLines.renderOrder = 2;
    this.root.add(this.wireLines);

    // Highlight 360-deg weld-toe seam loop
    if (data.weldToeRing.length >= 3) {
      const toePos = new Float32Array(data.weldToeRing.length * 3);
      for (let i = 0; i < data.weldToeRing.length; i += 1) {
        const p = getPos(data.weldToeRing[i]);
        toePos[i * 3] = p[0]; toePos[i * 3 + 1] = p[1]; toePos[i * 3 + 2] = p[2];
      }
      const toeGeo = new THREE.BufferGeometry();
      toeGeo.setAttribute("position", new THREE.BufferAttribute(toePos, 3));
      const toeMat = new THREE.LineBasicMaterial({ color: 0xf97316, depthTest: false });
      this.weldLoop = new THREE.LineLoop(toeGeo, toeMat);
      this.weldLoop.renderOrder = 3;
      this.root.add(this.weldLoop);
    }
  }

  computeBounds(): THREE.Box3 {
    const box = new THREE.Box3();
    if (this.solidMesh) box.setFromObject(this.solidMesh);
    return box;
  }

  clear(): void {
    for (const obj of [this.solidMesh, this.wireLines, this.weldLoop]) {
      if (!obj) continue;
      this.root.remove(obj);
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else obj.material.dispose();
    }
    this.solidMesh = null;
    this.wireLines = null;
    this.weldLoop = null;
  }

  dispose(): void {
    this.clear();
  }
}
