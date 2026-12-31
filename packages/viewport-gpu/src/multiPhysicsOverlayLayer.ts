import type {
  MeshBufferPayload,
  NonlinearPipeStressResult,
  NonlinearPipeStressSpec,
  OpenFoamVtkSlicePayload,
} from "@g3d/core-contracts";
import * as THREE from "three";

const UP_VEC = new THREE.Vector3(0, 1, 0);

function turboRgb01(x: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, x));
  const r = Math.max(0, Math.min(1, 0.1357 + 4.6154 * t - 42.6603 * t * t + 132.1311 * t * t * t - 152.9424 * t ** 4 + 59.2864 * t ** 5));
  const g = Math.max(0, Math.min(1, 0.0914 + 2.1942 * t + 4.843 * t * t - 14.185 * t * t * t + 4.2773 * t ** 4 + 2.8296 * t ** 5));
  const b = Math.max(0, Math.min(1, 0.1067 + 12.6419 * t - 60.582 * t * t + 110.3628 * t * t * t - 89.9031 * t ** 4 + 27.3482 * t ** 5));
  return [r, g, b];
}

/**
 * Extracts a world-transformed MeshBufferPayload directly from the live Three.js CadMeshLayer
 * so V3 OpenFOAM and M5 LBM simulate the actual active 3D CAD geometry on screen.
 */
export function extractActiveCadMeshFromGroup(
  cadRoot: THREE.Group,
  preferredNodeId?: string
): MeshBufferPayload | null {
  cadRoot.updateMatrixWorld(true);
  const candidates: THREE.Mesh[] = [];

  cadRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
    const pos = obj.geometry.getAttribute("position");
    if (!pos || pos.count < 3) return;
    if (obj.name.includes("edge") || obj.name.includes("wire")) return;
    candidates.push(obj);
  });

  if (candidates.length === 0) return null;
  let picked = candidates[candidates.length - 1];
  if (preferredNodeId) {
    const match = candidates.find(
      (m) => m.name === preferredNodeId || m.userData?.nodeId === preferredNodeId || m.parent?.name === preferredNodeId
    );
    if (match) picked = match;
  }

  const geo = picked.geometry;
  const posAttr = geo.getAttribute("position");
  const normAttr = geo.getAttribute("normal");
  const idxAttr = geo.getIndex();
  const vCount = posAttr.count;

  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  const matWorld = picked.matrixWorld;
  const normMat = new THREE.Matrix3().getNormalMatrix(matWorld);
  const v = new THREE.Vector3();

  for (let i = 0; i < vCount; i += 1) {
    v.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)).applyMatrix4(matWorld);
    positions[i * 3] = v.x;
    positions[i * 3 + 1] = v.y;
    positions[i * 3 + 2] = v.z;
    if (normAttr) {
      v.set(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i)).applyMatrix3(normMat).normalize();
      normals[i * 3] = v.x;
      normals[i * 3 + 1] = v.y;
      normals[i * 3 + 2] = v.z;
    }
  }

  let indices: Uint32Array;
  if (idxAttr) {
    indices = new Uint32Array(idxAttr.count);
    for (let i = 0; i < idxAttr.count; i += 1) indices[i] = idxAttr.getX(i);
  } else {
    indices = new Uint32Array(vCount);
    for (let i = 0; i < vCount; i += 1) indices[i] = i;
  }

  return { positions, normals, indices };
}

/**
 * Renders closed-loop V1.3 Deformed 3D Pipe Stress (with cold ghost centerline, B31.3 stress
 * utilization coloring, and +Y lift-off / sliding support markers) and V3 OpenFOAM 3D VTK
 * cutting planes directly inside the main Three.js WebGL2 viewport.
 */
export class MultiPhysicsOverlayLayer {
  readonly root = new THREE.Group();
  private readonly pipeStressGroup = new THREE.Group();
  private readonly cfdSliceGroup = new THREE.Group();

  constructor() {
    this.root.name = "__multiphysics_3d_overlay__";
    this.root.add(this.pipeStressGroup, this.cfdSliceGroup);
  }

  get hasPipeStress(): boolean {
    return this.pipeStressGroup.children.length > 0;
  }

  get hasCfdSlice(): boolean {
    return this.cfdSliceGroup.children.length > 0;
  }

  get isActive(): boolean {
    return this.hasPipeStress || this.hasCfdSlice;
  }

  setPipeStressResult(
    spec: NonlinearPipeStressSpec | null,
    result: NonlinearPipeStressResult | null,
    deformScale = 25
  ): void {
    this.clearGroup(this.pipeStressGroup);
    if (!spec || !result) return;

    const coldPts = spec.nodesM.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const hotPts = spec.nodesM.map((p, i) => {
      const d = result.opeDispM[i] ?? [0, 0, 0];
      return new THREE.Vector3(p[0] + d[0] * deformScale, p[1] + d[1] * deformScale, p[2] + d[2] * deformScale);
    });

    const ghostMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.45 });

    for(const b of spec.rigidBodies??[]){
      const a=hotPts[b.startNode],z=hotPts[b.endNode],d=z.clone().sub(a);
      const link=new THREE.Mesh(new THREE.CylinderGeometry(.036,.036,d.length(),12),new THREE.MeshBasicMaterial({color:0xf1ad45}));
      link.position.lerpVectors(a,z,.5);
      link.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());
      this.pipeStressGroup.add(link);
      if(b.massKg>0){
        const cg=new THREE.Mesh(new THREE.SphereGeometry(.05,12,8),new THREE.MeshBasicMaterial({color:0xff73be}));
        cg.position.set(...b.cogM);this.pipeStressGroup.add(cg);
      }
    }
    spec.elements.forEach((el, idx) => {
      const cA = coldPts[el.startNode], cB = coldPts[el.endNode];
      const hA = hotPts[el.startNode], hB = hotPts[el.endNode];
      if (!cA || !cB || !hA || !hB) return;

      // Physical arc cold geometry is exact. Do not fake an interior deformed chord:
      // accepted end translations only until validated station-displacement recovery exists.
      if(el.physicalArc){
        const a=el.physicalArc, center=new THREE.Vector3(...a.centerM), axis=new THREE.Vector3(...a.normal).normalize(), radial=cA.clone().sub(center);
        const points=Array.from({length:33},(_,i)=>radial.clone().applyAxisAngle(axis,a.sweepRad*i/32).add(center));
        this.pipeStressGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),ghostMat.clone()));
        for(const p of [hA,hB]){
          const marker=new THREE.Mesh(new THREE.SphereGeometry(Math.max(.01,el.outerDiameterMm*.00015),8,6),new THREE.MeshStandardMaterial({color:0x38bdf8}));
          marker.position.copy(p);this.pipeStressGroup.add(marker);
        }
        return;
      }
      // Cold undeformed ghost centerline
      const ghostGeo = new THREE.BufferGeometry().setFromPoints([cA, cB]);
      this.pipeStressGroup.add(new THREE.Line(ghostGeo, ghostMat.clone()));

      // Hot deformed pipe cylinder color-coded by peak ASME B31.3 utilization ratio
      const delta = hB.clone().sub(hA);
      const len = delta.length();
      if (len < 1e-5) return;

      const st = result.elementStresses[idx];
      const ratio = !result.referenceCase&&st&&st.susRatio!==null&&st.expRatio!==null&&st.occRatio!==null?Math.max(st.susRatio,st.expRatio,st.occRatio):null;
      const colorHex = ratio===null?0x94a3b8:ratio > 1.0 ? 0xef4444 : ratio > 0.7 ? 0xf59e0b : 0x10b981;
      const radiusM = Math.max(0.03, (el.outerDiameterMm * 0.001) * 0.5);

      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(radiusM, radiusM, len, 18),
        new THREE.MeshStandardMaterial({ color: colorHex, metalness: 0.3, roughness: 0.38 })
      );
      cyl.position.copy(hA).addScaledVector(delta, 0.5);
      cyl.quaternion.setFromUnitVectors(UP_VEC, delta.clone().normalize());
      cyl.castShadow = true;
      this.pipeStressGroup.add(cyl);
    });

    // Support status markers: Red lifted cone for LIFT_OFF, Amber disc for SLIDING, Blue cube for ANCHOR
    for (const sr of result.supportReactions) {
      const p = hotPts[sr.nodeIndex];
      if (!p) continue;
      if (sr.opeStatus === "LIFT_OFF") {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(0.14, 0.32, 12),
          new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0x881337, emissiveIntensity: 0.45 })
        );
        cone.position.set(p.x, p.y + 0.25, p.z);
        this.pipeStressGroup.add(cone);
      } else if (sr.opeStatus === "SLIDING") {
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.16, 0.05, 16),
          new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 })
        );
        disc.position.set(p.x, p.y - 0.14, p.z);
        this.pipeStressGroup.add(disc);
      } else if (sr.opeStatus === "ANCHORED") {
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(0.24, 0.24, 0.24),
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.5, roughness: 0.35 })
        );
        box.position.copy(p);
        this.pipeStressGroup.add(box);
      }
    }
    ghostMat.dispose();
  }

  setOpenFoamVtkSlice(slice: OpenFoamVtkSlicePayload | null, field: "velocity" | "pressure" = "velocity"): void {
    this.clearGroup(this.cfdSliceGroup);
    if (!slice || slice.triangleCount === 0) return;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(slice.positionsF32), 3));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(slice.indicesU32), 1));

    const colors = new Float32Array(slice.pointCount * 3);
    const uMax = Math.max(1e-4, slice.maxSpeedMs);
    const pSpan = Math.max(1e-4, slice.maxPressure - slice.minPressure);

    for (let i = 0; i < slice.pointCount; i += 1) {
      const norm =
        field === "velocity"
          ? slice.speedMsF32[i] / uMax
          : (slice.pressureF32[i] - slice.minPressure) / pSpan;
      const [r, g, b] = turboRgb01(norm);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.86,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    this.cfdSliceGroup.add(mesh);
  }

  computeBounds(): THREE.Box3 {
    const box = new THREE.Box3();
    if (this.hasPipeStress) box.union(new THREE.Box3().setFromObject(this.pipeStressGroup));
    if (this.hasCfdSlice) box.union(new THREE.Box3().setFromObject(this.cfdSliceGroup));
    return box;
  }

  clearAll(): void {
    this.clearGroup(this.pipeStressGroup);
    this.clearGroup(this.cfdSliceGroup);
  }

  private clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      const child = g.children[0];
      g.remove(child);
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }
  }

  dispose(): void {
    this.clearAll();
  }
}
