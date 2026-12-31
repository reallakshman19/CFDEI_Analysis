import type { Vec3 } from "@g3d/core-contracts";
import * as THREE from "three";
import type { BcGlyphSceneSpec } from "./types";

const UP = new THREE.Vector3(0, 1, 0);

function orientToDir(obj: THREE.Object3D, dir: Vec3): void {
  const v = new THREE.Vector3(dir[0], dir[1], dir[2]);
  if (v.lengthSq() < 1e-12) return;
  v.normalize();
  obj.quaternion.setFromUnitVectors(UP, v);
}

/**
 * Renders 3D engineering boundary-condition & load symbols directly in the viewport:
 * - Fixed support: emerald clamp cone anchored on face centroid
 * - Sliding plane: cyan roller sphere + tangent disc aligned to face normal
 * - Cylindrical support: cobalt collar ring aligned to cylinder axis
 * - Force / Pressure: crimson/amber 3D directional arrows
 */
export class BcGlyphLayer {
  readonly root = new THREE.Group();
  private readonly fixedMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.35, metalness: 0.4 });
  private readonly slidingMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.3, metalness: 0.35 });
  private readonly cylMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.35, metalness: 0.45 });
  private readonly elasticMat = new THREE.MeshStandardMaterial({ color: 0xa855f7, roughness: 0.4, metalness: 0.3 });
  private readonly forceMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.3, metalness: 0.25 });
  private readonly pressureMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.25 });

  constructor() {
    this.root.name = "__fea_bc_glyphs__";
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  clear(): void {
    while (this.root.children.length > 0) {
      const child = this.root.children[0];
      this.root.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
        }
      });
    }
  }

  private buildArrow(origin: Vec3, dir: Vec3, length: number, mat: THREE.Material): THREE.Group {
    const grp = new THREE.Group();
    const shaftLen = length * 0.72;
    const headLen = length * 0.28;
    const shaftRadius = length * 0.045;
    const headRadius = length * 0.12;

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftRadius, shaftRadius, shaftLen, 12), mat);
    shaft.position.y = shaftLen * 0.5;
    const head = new THREE.Mesh(new THREE.ConeGeometry(headRadius, headLen, 14), mat);
    head.position.y = shaftLen + headLen * 0.5;

    grp.add(shaft, head);
    grp.position.set(origin[0], origin[1], origin[2]);
    orientToDir(grp, dir);
    return grp;
  }

  sync(spec: BcGlyphSceneSpec): void {
    this.clear();
    const unitScale = Math.max(0.05, Math.min(0.6, spec.modelRadiusM * 0.22));

    for (const c of spec.constraints) {
      for (const target of c.targets) {
        const face = spec.faceLookup.get(`${target.nodeId}:${target.entityId}`);
        if (!face) continue;

        if (c.kind === "fixed") {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(unitScale * 0.38, unitScale * 0.65, 16), this.fixedMat);
          const grp = new THREE.Group();
          cone.position.y = unitScale * 0.325;
          grp.add(cone);
          grp.position.set(face.centroid[0], face.centroid[1], face.centroid[2]);
          orientToDir(grp, face.normal);
          this.root.add(grp);
        } else if (c.kind === "sliding") {
          const grp = new THREE.Group();
          const sphere = new THREE.Mesh(new THREE.SphereGeometry(unitScale * 0.22, 16, 12), this.slidingMat);
          sphere.position.y = unitScale * 0.22;
          const plate = new THREE.Mesh(new THREE.CylinderGeometry(unitScale * 0.42, unitScale * 0.42, unitScale * 0.07, 18), this.slidingMat);
          plate.position.y = unitScale * 0.46;
          grp.add(sphere, plate);
          grp.position.set(face.centroid[0], face.centroid[1], face.centroid[2]);
          orientToDir(grp, c.normalOverride ?? face.normal);
          this.root.add(grp);
        } else if (c.kind === "cylindrical") {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(unitScale * 0.45, unitScale * 0.07, 12, 24), this.cylMat);
          ring.rotation.x = Math.PI / 2;
          const grp = new THREE.Group();
          grp.add(ring);
          grp.position.set(face.centroid[0], face.centroid[1], face.centroid[2]);
          orientToDir(grp, c.axisDir);
          this.root.add(grp);
        } else if (c.kind === "elastic") {
          const spring = new THREE.Mesh(new THREE.TorusKnotGeometry(unitScale * 0.22, unitScale * 0.05, 24, 6, 2, 3), this.elasticMat);
          spring.position.set(
            face.centroid[0] + face.normal[0] * unitScale * 0.28,
            face.centroid[1] + face.normal[1] * unitScale * 0.28,
            face.centroid[2] + face.normal[2] * unitScale * 0.28
          );
          this.root.add(spring);
        } else if (c.kind === "prescribed") {
          const arrow = this.buildArrow(face.centroid, c.direction, unitScale * 1.15, this.slidingMat);
          this.root.add(arrow);
        }
      }
    }

    for (const l of spec.loads) {
      if (l.kind === "gravity") {
        const gOrigin: Vec3 = [0, spec.modelRadiusM * 1.35, 0];
        this.root.add(this.buildArrow(gOrigin, l.accelerationMs2, unitScale * 1.3, this.pressureMat));
        continue;
      }
      for (const target of l.targets) {
        const face = spec.faceLookup.get(`${target.nodeId}:${target.entityId}`);
        if (!face) continue;

        if (l.kind === "force") {
          const mag = Math.hypot(l.vectorN[0], l.vectorN[1], l.vectorN[2]);
          if (mag < 1e-12) continue;
          const dir: Vec3 = [l.vectorN[0] / mag, l.vectorN[1] / mag, l.vectorN[2] / mag];
          // Arrow tip touches the loaded face centroid
          const tail: Vec3 = [
            face.centroid[0] - dir[0] * unitScale * 1.45,
            face.centroid[1] - dir[1] * unitScale * 1.45,
            face.centroid[2] - dir[2] * unitScale * 1.45,
          ];
          this.root.add(this.buildArrow(tail, dir, unitScale * 1.45, this.forceMat));
        } else if (l.kind === "pressure") {
          // Positive pressure acts inward along -normal
          const sign = l.pressurePa >= 0 ? -1 : 1;
          const dir: Vec3 = [face.normal[0] * sign, face.normal[1] * sign, face.normal[2] * sign];
          const tail: Vec3 = [
            face.centroid[0] - dir[0] * unitScale * 1.25,
            face.centroid[1] - dir[1] * unitScale * 1.25,
            face.centroid[2] - dir[2] * unitScale * 1.25,
          ];
          this.root.add(this.buildArrow(tail, dir, unitScale * 1.25, this.pressureMat));
        }
      }
    }
  }

  dispose(): void {
    this.clear();
    this.fixedMat.dispose();
    this.slidingMat.dispose();
    this.cylMat.dispose();
    this.elasticMat.dispose();
    this.forceMat.dispose();
    this.pressureMat.dispose();
  }
}
