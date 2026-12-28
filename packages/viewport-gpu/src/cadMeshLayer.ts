import type {
  MeshBufferPayload,
  TopologyMapPayload,
  Transform3D,
  Vec3,
} from "@g3d/core-contracts";
import * as THREE from "three";
import type {
  PickFilterMode,
  ViewportMeshOptions,
  ViewportPickHit,
  ViewportSelectionHighlight,
} from "./types";

interface CadBodyRecord {
  nodeId: string;
  group: THREE.Group;
  solidMesh: THREE.Mesh;
  solidMat: THREE.MeshStandardMaterial;
  edgeLines?: THREE.LineSegments;
  edgeMat?: THREE.LineBasicMaterial;
  rawMesh: MeshBufferPayload;
  topology?: TopologyMapPayload;
  triangleCount: number;
  hoverFaceOverlay?: THREE.Mesh;
  selectFaceOverlay?: THREE.Mesh;
  hoverEdgeOverlay?: THREE.LineSegments;
  selectEdgeOverlay?: THREE.LineSegments;
}

function applyTransformToObject(obj: THREE.Object3D, t: Transform3D): void {
  obj.position.set(t.position[0], t.position[1], t.position[2]);
  obj.quaternion.set(t.rotation[0], t.rotation[1], t.rotation[2], t.rotation[3]);
  obj.scale.set(t.scale[0], t.scale[1], t.scale[2]);
  obj.updateMatrixWorld();
}

export function extractTransformFromObject(obj: THREE.Object3D): Transform3D {
  return {
    position: [obj.position.x, obj.position.y, obj.position.z],
    rotation: [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w],
    scale: [obj.scale.x, obj.scale.y, obj.scale.z],
  };
}

function buildFaceSubsetGeometry(mesh: MeshBufferPayload, faceId: number): THREE.BufferGeometry | null {
  if (!mesh.faceGroupIds || faceId <= 0) return null;
  const triCount = Math.floor(mesh.indices.length / 3);
  const matchedIndices: number[] = [];
  for (let t = 0; t < triCount; t += 1) {
    if (mesh.faceGroupIds[t] === faceId) {
      matchedIndices.push(mesh.indices[t * 3], mesh.indices[t * 3 + 1], mesh.indices[t * 3 + 2]);
    }
  }
  if (matchedIndices.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
  geo.setIndex(matchedIndices);
  return geo;
}

function buildEdgeSubsetGeometry(mesh: MeshBufferPayload, edgeId: number): THREE.BufferGeometry | null {
  if (!mesh.edgePositions || !mesh.edgeGroupIds || edgeId <= 0) return null;
  const segCount = mesh.edgeGroupIds.length;
  const verts: number[] = [];
  for (let s = 0; s < segCount; s += 1) {
    if (mesh.edgeGroupIds[s] === edgeId) {
      const b = s * 6;
      verts.push(
        mesh.edgePositions[b], mesh.edgePositions[b + 1], mesh.edgePositions[b + 2],
        mesh.edgePositions[b + 3], mesh.edgePositions[b + 4], mesh.edgePositions[b + 5]
      );
    }
  }
  if (verts.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  return geo;
}

export class CadMeshLayer {
  readonly root = new THREE.Group();
  private readonly bodies = new Map<string, CadBodyRecord>();
  private readonly clipPlanes: THREE.Plane[] = [];

  private readonly hoverFaceMat: THREE.MeshBasicMaterial;
  private readonly selectFaceMat: THREE.MeshBasicMaterial;
  private readonly hoverEdgeMat: THREE.LineBasicMaterial;
  private readonly selectEdgeMat: THREE.LineBasicMaterial;

  private lastHighlight: ViewportSelectionHighlight = {
    selectedNodeId: null, selectedFaceId: 0, selectedEdgeId: 0,
    hoveredNodeId: null, hoveredFaceId: 0, hoveredEdgeId: 0,
  };

  constructor() {
    this.root.name = "__cad_bodies__";
    this.hoverFaceMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.36, side: THREE.DoubleSide,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.selectFaceMat = new THREE.MeshBasicMaterial({
      color: 0xf97316, transparent: true, opacity: 0.48, side: THREE.DoubleSide,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.hoverEdgeMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, depthTest: false });
    this.selectEdgeMat = new THREE.LineBasicMaterial({ color: 0xf97316, depthTest: false });
  }

  setClipPlane(plane: THREE.Plane | null): void {
    this.clipPlanes.length = 0;
    if (plane) this.clipPlanes.push(plane);
    for (const rec of this.bodies.values()) {
      rec.solidMat.clippingPlanes = this.clipPlanes;
      if (rec.edgeMat) rec.edgeMat.clippingPlanes = this.clipPlanes;
    }
    this.hoverFaceMat.clippingPlanes = this.clipPlanes;
    this.selectFaceMat.clippingPlanes = this.clipPlanes;
  }

  setSolidsVisible(visible: boolean, keepEdges = false): void {
    for (const rec of this.bodies.values()) {
      rec.solidMesh.visible = visible;
      if (rec.edgeLines) {
        rec.edgeLines.visible = visible || keepEdges;
        if (rec.edgeMat) {
          rec.edgeMat.opacity = visible ? 0.88 : 0.28;
          rec.edgeMat.transparent = !visible;
        }
      }
      if (rec.hoverFaceOverlay) rec.hoverFaceOverlay.visible = visible;
      if (rec.selectFaceOverlay) rec.selectFaceOverlay.visible = visible;
    }
  }

  upsertMesh(nodeId: string, mesh: MeshBufferPayload, options: ViewportMeshOptions): void {
    this.removeMesh(nodeId);

    const group = new THREE.Group();
    group.name = `body_${nodeId}`;
    group.userData.nodeId = nodeId;
    group.visible = options.visible ?? true;
    applyTransformToObject(group, options.transform);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
    geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();

    const opacity = options.material?.opacity ?? 1;
    const solidMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(options.material?.baseColorHex ?? "#9aa5b1"),
      metalness: options.material?.metallic ?? 0.32,
      roughness: options.material?.roughness ?? 0.42,
      opacity,
      transparent: opacity < 0.999,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      clippingPlanes: this.clipPlanes,
    });

    const solidMesh = new THREE.Mesh(geo, solidMat);
    solidMesh.castShadow = true;
    solidMesh.receiveShadow = true;
    solidMesh.userData.nodeId = nodeId;
    group.add(solidMesh);

    let edgeLines: THREE.LineSegments | undefined;
    let edgeMat: THREE.LineBasicMaterial | undefined;
    if (mesh.edgePositions && mesh.edgePositions.length >= 6) {
      const edgeGeo = new THREE.BufferGeometry();
      edgeGeo.setAttribute("position", new THREE.BufferAttribute(mesh.edgePositions, 3));
      edgeGeo.computeBoundingSphere();
      edgeMat = new THREE.LineBasicMaterial({
        color: 0x0f172a,
        opacity: 0.88,
        transparent: true,
        clippingPlanes: this.clipPlanes,
      });
      edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
      edgeLines.userData.nodeId = nodeId;
      edgeLines.renderOrder = 1;
      group.add(edgeLines);
    }

    this.root.add(group);
    this.bodies.set(nodeId, {
      nodeId,
      group,
      solidMesh,
      solidMat,
      edgeLines,
      edgeMat,
      rawMesh: mesh,
      topology: options.topology,
      triangleCount: Math.floor(mesh.indices.length / 3),
    });
  }

  getBodyGroup(nodeId: string): THREE.Group | null {
    return this.bodies.get(nodeId)?.group ?? null;
  }

  setMeshTransform(nodeId: string, transform: Transform3D): void {
    const rec = this.bodies.get(nodeId);
    if (rec) applyTransformToObject(rec.group, transform);
  }

  setMeshVisibility(nodeId: string, visible: boolean): void {
    const rec = this.bodies.get(nodeId);
    if (rec) rec.group.visible = visible;
  }

  removeMesh(nodeId: string): void {
    const rec = this.bodies.get(nodeId);
    if (!rec) return;
    this.clearOverlaysForRecord(rec);
    rec.solidMesh.geometry.dispose();
    rec.solidMat.dispose();
    rec.edgeLines?.geometry.dispose();
    rec.edgeMat?.dispose();
    this.root.remove(rec.group);
    this.bodies.delete(nodeId);
  }

  private clearOverlaysForRecord(rec: CadBodyRecord): void {
    for (const key of ["hoverFaceOverlay", "selectFaceOverlay", "hoverEdgeOverlay", "selectEdgeOverlay"] as const) {
      const obj = rec[key];
      if (!obj) continue;
      rec.group.remove(obj);
      obj.geometry.dispose();
      rec[key] = undefined;
    }
  }

  applyHighlight(next: ViewportSelectionHighlight): void {
    const prev = this.lastHighlight;
    if (
      prev.selectedNodeId === next.selectedNodeId &&
      prev.selectedFaceId === next.selectedFaceId &&
      prev.selectedEdgeId === next.selectedEdgeId &&
      prev.hoveredNodeId === next.hoveredNodeId &&
      prev.hoveredFaceId === next.hoveredFaceId &&
      prev.hoveredEdgeId === next.hoveredEdgeId
    ) {
      return;
    }
    this.lastHighlight = { ...next };

    for (const rec of this.bodies.values()) {
      this.clearOverlaysForRecord(rec);
      const isSelected = next.selectedNodeId === rec.nodeId;
      const isHovered = next.hoveredNodeId === rec.nodeId;

      if (isSelected && next.selectedFaceId > 0) {
        const g = buildFaceSubsetGeometry(rec.rawMesh, next.selectedFaceId);
        if (g) {
          rec.selectFaceOverlay = new THREE.Mesh(g, this.selectFaceMat);
          rec.selectFaceOverlay.renderOrder = 2;
          rec.group.add(rec.selectFaceOverlay);
        }
      } else if (isSelected && next.selectedEdgeId > 0) {
        const g = buildEdgeSubsetGeometry(rec.rawMesh, next.selectedEdgeId);
        if (g) {
          rec.selectEdgeOverlay = new THREE.LineSegments(g, this.selectEdgeMat);
          rec.selectEdgeOverlay.renderOrder = 3;
          rec.group.add(rec.selectEdgeOverlay);
        }
      }

      if (isHovered && next.hoveredFaceId > 0 && !(isSelected && next.selectedFaceId === next.hoveredFaceId)) {
        const g = buildFaceSubsetGeometry(rec.rawMesh, next.hoveredFaceId);
        if (g) {
          rec.hoverFaceOverlay = new THREE.Mesh(g, this.hoverFaceMat);
          rec.hoverFaceOverlay.renderOrder = 2;
          rec.group.add(rec.hoverFaceOverlay);
        }
      } else if (isHovered && next.hoveredEdgeId > 0 && !(isSelected && next.selectedEdgeId === next.hoveredEdgeId)) {
        const g = buildEdgeSubsetGeometry(rec.rawMesh, next.hoveredEdgeId);
        if (g) {
          rec.hoverEdgeOverlay = new THREE.LineSegments(g, this.hoverEdgeMat);
          rec.hoverEdgeOverlay.renderOrder = 3;
          rec.group.add(rec.hoverEdgeOverlay);
        }
      }
    }
  }

  /** Raycasts visible CAD bodies (edges first when filter is 'edge', otherwise faces) */
  pickRay(raycaster: THREE.Raycaster, filter: PickFilterMode = "face"): ViewportPickHit | null {
    const visibleBodies = [...this.bodies.values()].filter((b) => b.group.visible);
    if (visibleBodies.length === 0) return null;

    if (filter === "edge") {
      const lineTargets = visibleBodies.map((b) => b.edgeLines).filter((l): l is THREE.LineSegments => Boolean(l));
      raycaster.params.Line = { threshold: 0.045 };
      const lineHits = raycaster.intersectObjects(lineTargets, false);
      for (const hit of lineHits) {
        const nodeId = hit.object.userData.nodeId as string | undefined;
        const rec = nodeId ? this.bodies.get(nodeId) : undefined;
        if (!rec || hit.index === undefined) continue;
        const segIdx = Math.floor(hit.index / 2);
        const edgeId = rec.rawMesh.edgeGroupIds?.[segIdx] ?? segIdx + 1;
        return {
          nodeId: rec.nodeId,
          faceId: 0,
          edgeId,
          worldPoint: [hit.point.x, hit.point.y, hit.point.z],
        };
      }
    }

    const solidTargets = visibleBodies.map((b) => b.solidMesh);
    const hits = raycaster.intersectObjects(solidTargets, false);
    for (const hit of hits) {
      if (this.clipPlanes.length > 0 && this.clipPlanes[0].distanceToPoint(hit.point) < 0) continue;
      const nodeId = hit.object.userData.nodeId as string | undefined;
      const rec = nodeId ? this.bodies.get(nodeId) : undefined;
      if (!rec) continue;
      const triIdx = hit.faceIndex ?? -1;
      const faceId =
        filter === "body"
          ? 0
          : triIdx >= 0 && rec.rawMesh.faceGroupIds
            ? (rec.rawMesh.faceGroupIds[triIdx] ?? 0)
            : 0;
      const normalMat = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
      const wn = hit.face ? hit.face.normal.clone().applyMatrix3(normalMat).normalize() : new THREE.Vector3(0, 1, 0);
      return {
        nodeId: rec.nodeId,
        faceId,
        worldPoint: [hit.point.x, hit.point.y, hit.point.z],
        worldNormal: [wn.x, wn.y, wn.z],
      };
    }
    return null;
  }

  /** Builds a lookup of `"nodeId:faceId"` -> world-space centroid, outward normal, and area for BC glyphs */
  buildFaceLookup(): Map<string, { centroid: Vec3; normal: Vec3; areaM2: number }> {
    const map = new Map<string, { centroid: Vec3; normal: Vec3; areaM2: number }>();
    const tmpP = new THREE.Vector3();
    const tmpN = new THREE.Vector3();
    const normalMat = new THREE.Matrix3();

    for (const rec of this.bodies.values()) {
      rec.group.updateMatrixWorld();
      normalMat.getNormalMatrix(rec.group.matrixWorld);

      if (rec.topology && rec.topology.faces.length > 0) {
        for (const f of rec.topology.faces) {
          tmpP.set(f.centroid[0], f.centroid[1], f.centroid[2]).applyMatrix4(rec.group.matrixWorld);
          const nh = f.normalHint ?? [0, 1, 0];
          tmpN.set(nh[0], nh[1], nh[2]).applyMatrix3(normalMat).normalize();
          map.set(`${rec.nodeId}:${f.faceId}`, {
            centroid: [tmpP.x, tmpP.y, tmpP.z],
            normal: [tmpN.x, tmpN.y, tmpN.z],
            areaM2: f.areaM2,
          });
        }
        continue;
      }

      // Compute face centroids/normals directly from mesh faceGroupIds if topology map is absent
      const { positions, indices, faceGroupIds } = rec.rawMesh;
      if (!faceGroupIds) continue;
      const accum = new Map<number, { cx: number; cy: number; cz: number; nx: number; ny: number; nz: number; area: number }>();
      const triCount = Math.floor(indices.length / 3);
      for (let t = 0; t < triCount; t += 1) {
        const fid = faceGroupIds[t];
        if (!fid) continue;
        const i0 = indices[t * 3] * 3, i1 = indices[t * 3 + 1] * 3, i2 = indices[t * 3 + 2] * 3;
        const ux = positions[i1] - positions[i0], uy = positions[i1 + 1] - positions[i0 + 1], uz = positions[i1 + 2] - positions[i0 + 2];
        const vx = positions[i2] - positions[i0], vy = positions[i2 + 1] - positions[i0 + 1], vz = positions[i2 + 2] - positions[i0 + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const area = 0.5 * Math.hypot(nx, ny, nz);
        const cx = (positions[i0] + positions[i1] + positions[i2]) / 3;
        const cy = (positions[i0 + 1] + positions[i1 + 1] + positions[i2 + 1]) / 3;
        const cz = (positions[i0 + 2] + positions[i1 + 2] + positions[i2 + 2]) / 3;
        const slot = accum.get(fid) ?? { cx: 0, cy: 0, cz: 0, nx: 0, ny: 0, nz: 0, area: 0 };
        slot.cx += cx * area; slot.cy += cy * area; slot.cz += cz * area;
        slot.nx += nx; slot.ny += ny; slot.nz += nz; slot.area += area;
        accum.set(fid, slot);
      }
      for (const [fid, s] of accum) {
        if (s.area <= 1e-18) continue;
        tmpP.set(s.cx / s.area, s.cy / s.area, s.cz / s.area).applyMatrix4(rec.group.matrixWorld);
        tmpN.set(s.nx, s.ny, s.nz).applyMatrix3(normalMat).normalize();
        map.set(`${rec.nodeId}:${fid}`, {
          centroid: [tmpP.x, tmpP.y, tmpP.z],
          normal: [tmpN.x, tmpN.y, tmpN.z],
          areaM2: s.area,
        });
      }
    }
    return map;
  }

  computeSceneBounds(): THREE.Box3 {
    const box = new THREE.Box3();
    for (const rec of this.bodies.values()) {
      if (rec.group.visible) box.expandByObject(rec.group);
    }
    return box;
  }

  getStats(): { meshCount: number; triangleCount: number } {
    let triangleCount = 0;
    for (const rec of this.bodies.values()) {
      if (rec.group.visible) triangleCount += rec.triangleCount;
    }
    return { meshCount: this.bodies.size, triangleCount };
  }

  dispose(): void {
    for (const id of [...this.bodies.keys()]) this.removeMesh(id);
    this.hoverFaceMat.dispose();
    this.selectFaceMat.dispose();
    this.hoverEdgeMat.dispose();
    this.selectEdgeMat.dispose();
  }
}
