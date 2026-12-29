import type { PipingNetworkSpec, Vec3 } from "@g3d/core-contracts";
import * as THREE from "three";
import type { PipingDrawCommit, PipingDrawOptions, PipingDrawPreviewInfo } from "./types";

const UP = new THREE.Vector3(0, 1, 0);

/** Counts total triangles & visible mesh parts inside any Three.js Group. */
export function countRenderableTriangles(group: THREE.Object3D): { triangleCount: number; meshCount: number } {
  let triangleCount = 0;
  let meshCount = 0;
  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
    meshCount += 1;
    const idx = obj.geometry.getIndex();
    if (idx) {
      triangleCount += Math.floor(idx.count / 3);
    } else {
      const pos = obj.geometry.getAttribute("position");
      if (pos) triangleCount += Math.floor(pos.count / 3);
    }
  });
  return { triangleCount, meshCount };
}

/**
 * Interactive 3D CAD Piping Route Preview & Node-Pivot Engine (Layer 4).
 * Provides live ghost-pipe snapping (cardinal axis lock, grid quantization,
 * and magnetic node snapping) directly on the Three.js canvas plus a draggable
 * node pivot for TransformControls.
 */
export class PipingDrawTool {
  readonly root = new THREE.Group();
  readonly nodePivot = new THREE.Group();

  private readonly ghostPipe: THREE.Mesh;
  private readonly ghostNode: THREE.Mesh;
  private readonly startBeacon: THREE.Mesh;
  private readonly snapHalo: THREE.Mesh;
  private readonly axisGuide: THREE.Line;

  private readonly tmpPlane = new THREE.Plane();
  private readonly tmpHit = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  private lastPreview: PipingDrawPreviewInfo | null = null;
  private opts: PipingDrawOptions = {
    fromNodeId: null,
    outerDiameterMm: 219.1,
    gridSnapM: 0.25,
    planeMode: "horizontal",
    axisLock: "auto",
  };

  constructor() {
    this.root.name = "__piping_draw_tool__";
    this.nodePivot.name = "__piping_node_pivot__";
    this.root.add(this.nodePivot);

    const pipeMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.55, depthWrite: false, roughness: 0.3,
    });
    const nodeMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 });
    const startMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
    const snapMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide });
    const lineMat = new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.7 });

    this.ghostPipe = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 18), pipeMat);
    this.ghostNode = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), nodeMat);
    this.startBeacon = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), startMat);
    this.snapHalo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.16, 10, 24), snapMat);
    this.snapHalo.rotation.x = Math.PI / 2;
    this.axisGuide = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      lineMat
    );

    this.ghostPipe.visible = false;
    this.ghostNode.visible = false;
    this.startBeacon.visible = false;
    this.snapHalo.visible = false;
    this.axisGuide.visible = false;
    this.root.add(this.ghostPipe, this.ghostNode, this.startBeacon, this.snapHalo, this.axisGuide);
  }

  setOptions(next: Partial<PipingDrawOptions>): void {
    this.opts = { ...this.opts, ...next };
  }

  getOptions(): PipingDrawOptions {
    return this.opts;
  }

  getLastPreview(): PipingDrawPreviewInfo | null {
    return this.lastPreview;
  }

  hidePreview(): void {
    this.ghostPipe.visible = false;
    this.ghostNode.visible = false;
    this.startBeacon.visible = false;
    this.snapHalo.visible = false;
    this.axisGuide.visible = false;
    this.lastPreview = null;
  }

  syncNodePivot(spec: PipingNetworkSpec | null, selectedNodeId: string | null): THREE.Group | null {
    if (!spec || !selectedNodeId) return null;
    const node = spec.nodes.find((n) => n.id === selectedNodeId);
    if (!node) return null;
    this.nodePivot.position.set(node.positionM[0], node.positionM[1], node.positionM[2]);
    this.nodePivot.quaternion.identity();
    this.nodePivot.scale.set(1, 1, 1);
    this.nodePivot.updateMatrixWorld();
    return this.nodePivot;
  }

  private resolveFromNode(spec: PipingNetworkSpec) {
    return (
      (this.opts.fromNodeId ? spec.nodes.find((n) => n.id === this.opts.fromNodeId) : undefined)
      ?? spec.nodes[spec.nodes.length - 1]
      ?? null
    );
  }

  updateHover(
    raycaster: THREE.Raycaster,
    cameraPos: THREE.Vector3,
    spec: PipingNetworkSpec | null,
    active: boolean
  ): PipingDrawPreviewInfo | null {
    if (!active || !spec) {
      this.hidePreview();
      return null;
    }

    const fromNode = this.resolveFromNode(spec);
    const startVec = fromNode ? new THREE.Vector3(...fromNode.positionM) : new THREE.Vector3(0, 0.8, 0);

    // Intersect active horizontal (XZ at startY) or vertical (view-aligned XY/ZY through start) workplane
    if (this.opts.planeMode === "vertical" || this.opts.axisLock === "Y") {
      this.tmpDir.set(cameraPos.x - startVec.x, 0, cameraPos.z - startVec.z);
      if (this.tmpDir.lengthSq() < 1e-6) this.tmpDir.set(0, 0, 1);
      this.tmpDir.normalize();
      this.tmpPlane.setFromNormalAndCoplanarPoint(this.tmpDir, startVec);
    } else {
      this.tmpPlane.set(UP, -startVec.y);
    }

    if (!raycaster.ray.intersectPlane(this.tmpPlane, this.tmpHit)) {
      this.hidePreview();
      return null;
    }

    // 1. Check magnetic snap against existing nodes near the ray (for tying headers / loops)
    const camDist = Math.max(0.5, cameraPos.distanceTo(startVec));
    const snapRadius = Math.max(0.28, camDist * 0.032);
    let snapNodeId: string | null = null;
    let snapNodeLabel: string | null = null;
    let bestSnapDist = snapRadius;
    const endVec = this.tmpHit.clone();

    for (const candidate of spec.nodes) {
      if (fromNode && candidate.id === fromNode.id) continue;
      const p = new THREE.Vector3(...candidate.positionM);
      const rayDist = raycaster.ray.distanceToPoint(p);
      if (rayDist < bestSnapDist) {
        bestSnapDist = rayDist;
        endVec.copy(p);
        snapNodeId = candidate.id;
        snapNodeLabel = candidate.label;
      }
    }

    // 2. If not magnetically snapped to another node, apply grid + cardinal axis locking
    const step = Math.max(0.05, this.opts.gridSnapM);
    const quant = (v: number) => Math.round(v / step) * step;
    if (!snapNodeId) {
      let dx = endVec.x - startVec.x;
      let dy = this.opts.planeMode === "vertical" || this.opts.axisLock === "Y" ? endVec.y - startVec.y : 0;
      let dz = endVec.z - startVec.z;

      if (this.opts.axisLock === "X") { dy = 0; dz = 0; dx = quant(dx); }
      else if (this.opts.axisLock === "Y") { dx = 0; dz = 0; dy = quant(dy); }
      else if (this.opts.axisLock === "Z") { dx = 0; dy = 0; dz = quant(dz); }
      else if (this.opts.axisLock === "auto") {
        const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
        if (this.opts.planeMode === "vertical" && ay >= Math.max(ax, az) * 0.55) {
          dx = 0; dz = 0; dy = quant(dy);
        } else if (ax >= az) {
          dy = 0; dz = 0; dx = quant(dx);
        } else {
          dx = 0; dy = 0; dz = quant(dz);
        }
      } else {
        dx = quant(dx); dy = quant(dy); dz = quant(dz);
      }
      endVec.set(startVec.x + dx, startVec.y + dy, startVec.z + dz);
    }

    const delta = endVec.clone().sub(startVec);
    const lenM = delta.length();
    const rM = Math.max(0.025, (this.opts.outerDiameterMm * 0.001) * 0.5);

    this.startBeacon.scale.setScalar(rM * 1.4);
    this.startBeacon.position.copy(startVec);
    this.startBeacon.visible = Boolean(fromNode);

    this.ghostNode.scale.setScalar(rM * 1.35);
    this.ghostNode.position.copy(endVec);
    this.ghostNode.visible = true;

    this.snapHalo.visible = Boolean(snapNodeId);
    if (snapNodeId) {
      this.snapHalo.scale.setScalar(rM * 2.1);
      this.snapHalo.position.copy(endVec);
    }

    if (lenM >= 0.05) {
      this.ghostPipe.visible = true;
      this.ghostPipe.scale.set(rM, lenM, rM);
      this.ghostPipe.position.copy(startVec).addScaledVector(delta, 0.5);
      this.ghostPipe.quaternion.setFromUnitVectors(UP, delta.clone().normalize());

      this.axisGuide.visible = true;
      const guidePos = this.axisGuide.geometry.getAttribute("position") as THREE.BufferAttribute;
      guidePos.setXYZ(0, startVec.x, startVec.y, startVec.z);
      guidePos.setXYZ(1, endVec.x, endVec.y, endVec.z);
      guidePos.needsUpdate = true;
    } else {
      this.ghostPipe.visible = false;
      this.axisGuide.visible = false;
    }

    const ax = Math.abs(delta.x), ay = Math.abs(delta.y), az = Math.abs(delta.z);
    const axisLabel =
      lenM < 0.05 ? "0"
      : snapNodeId ? "TIE"
      : ax >= ay && ax >= az && ay < 1e-3 && az < 1e-3 ? (delta.x >= 0 ? "+X" : "-X")
      : ay >= ax && ay >= az && ax < 1e-3 && az < 1e-3 ? (delta.y >= 0 ? "+Y" : "-Y")
      : az >= ax && az >= ay && ax < 1e-3 && ay < 1e-3 ? (delta.z >= 0 ? "+Z" : "-Z")
      : "3D";

    const info: PipingDrawPreviewInfo = {
      active: true,
      startM: [Number(startVec.x.toFixed(3)), Number(startVec.y.toFixed(3)), Number(startVec.z.toFixed(3))],
      endM: [Number(endVec.x.toFixed(3)), Number(endVec.y.toFixed(3)), Number(endVec.z.toFixed(3))],
      deltaM: [Number(delta.x.toFixed(3)), Number(delta.y.toFixed(3)), Number(delta.z.toFixed(3))],
      lengthM: Number(lenM.toFixed(3)),
      axisLabel,
      snapNodeId,
      snapNodeLabel,
    };
    this.lastPreview = info;
    return info;
  }

  buildCommitPayload(spec: PipingNetworkSpec | null): PipingDrawCommit | null {
    const p = this.lastPreview;
    if (!p || !spec) return null;
    if (p.lengthM < 0.05 && !p.snapNodeId) return null;
    const fromNode = this.resolveFromNode(spec);
    return {
      fromNodeId: fromNode?.id ?? null,
      startM: p.startM,
      endM: p.endM,
      deltaM: p.deltaM,
      snapNodeId: p.snapNodeId,
    };
  }

  dispose(): void {
    for (const obj of [this.ghostPipe, this.ghostNode, this.startBeacon, this.snapHalo, this.axisGuide]) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  }
}

export function intersectGroundPlane(raycaster: THREE.Raycaster): Vec3 | null {
  const pt = new THREE.Vector3();
  return raycaster.ray.intersectPlane(new THREE.Plane(UP, 0), pt) ? [pt.x, pt.y, pt.z] : null;
}

export function resolvePipingFocusPoint(spec: PipingNetworkSpec, kind: "node" | "segment", id: string): Vec3 | null {
  if (kind === "node") return spec.nodes.find((n) => n.id === id)?.positionM ?? null;
  const seg = spec.segments.find((s) => s.id === id);
  const a = seg ? spec.nodes.find((n) => n.id === seg.startNodeId) : undefined;
  const b = seg ? spec.nodes.find((n) => n.id === seg.endNodeId) : undefined;
  return a && b ? [(a.positionM[0] + b.positionM[0]) * 0.5, (a.positionM[1] + b.positionM[1]) * 0.5, (a.positionM[2] + b.positionM[2]) * 0.5] : null;
}
