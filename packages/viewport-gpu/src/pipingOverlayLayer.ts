import type {
  LofBand,
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingScreeningReport,
} from "@g3d/core-contracts";
import * as THREE from "three";

export interface PipingPickHit {
  kind: "segment" | "node";
  id: string;
}

const BAND_COLORS: Record<LofBand, number> = {
  unassessed: 0x94a3b8,
  low: 0x10b981,    // Emerald
  medium: 0xf59e0b, // Amber
  high: 0xef4444,   // Crimson
};

const UP_VEC = new THREE.Vector3(0, 1, 0);

/**
 * Renders a 3D EI AVIFF piping centerline network with real scaled pipe OD cylinders,
 * node junction spheres, valve/PSV/SBC/dead-leg visual markers, and LOF risk color-coding.
 */
export class PipingOverlayLayer {
  readonly root = new THREE.Group();
  private readonly pickTargets: THREE.Object3D[] = [];
  private readonly selectedRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
  });
  private readonly highHaloMat = new THREE.MeshBasicMaterial({
    color: 0xf87171,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private readonly bandMaterials: Record<LofBand, THREE.MeshStandardMaterial> = {
    unassessed: new THREE.MeshStandardMaterial({ color: BAND_COLORS.unassessed, roughness: 0.5 }),
    low: new THREE.MeshStandardMaterial({ color: BAND_COLORS.low, metalness: 0.35, roughness: 0.38 }),
    medium: new THREE.MeshStandardMaterial({ color: BAND_COLORS.medium, metalness: 0.3, roughness: 0.35 }),
    high: new THREE.MeshStandardMaterial({
      color: BAND_COLORS.high,
      metalness: 0.25,
      roughness: 0.32,
      emissive: new THREE.Color(0x7f1d1d),
      emissiveIntensity: 0.35,
    }),
  };
  private readonly accentMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.6,
    roughness: 0.3,
  });

  private activeSpec: PipingNetworkSpec | null = null;
  private selectedId: string | null = null;

  constructor() {
    this.root.name = "__ei_piping_network__";
  }

  get isActive(): boolean {
    return this.activeSpec !== null;
  }

  setNetwork(
    spec: PipingNetworkSpec | null,
    report: PipingScreeningReport | null,
    selectedId: string | null = null
  ): void {
    this.clearMeshes();
    this.activeSpec = spec;
    this.selectedId = selectedId;
    if (!spec) return;

    const nodeMap = new Map<string, PipingNodeSpec>(spec.nodes.map((n) => [n.id, n]));
    const maxOdByNode = new Map<string, number>();

    // 1. Render 3D pipe segments scaled to real outer diameter (meters)
    for (const seg of spec.segments) {
      const a = nodeMap.get(seg.startNodeId);
      const b = nodeMap.get(seg.endNodeId);
      if (!a || !b) continue;

      const pA = new THREE.Vector3(...a.positionM);
      const pB = new THREE.Vector3(...b.positionM);
      const delta = pB.clone().sub(pA);
      const len = delta.length();
      if (len < 1e-5) continue;

      const radiusM = Math.max(0.018, (seg.outerDiameterMm * 0.001) * 0.5);
      maxOdByNode.set(a.id, Math.max(maxOdByNode.get(a.id) ?? 0.05, radiusM));
      maxOdByNode.set(b.id, Math.max(maxOdByNode.get(b.id) ?? 0.05, radiusM));

      const segRes = report?.segmentResults[seg.id];
      const band: LofBand = segRes?.fitBand ?? "unassessed";
      const isSelected = this.selectedId === seg.id;

      const geo = new THREE.CylinderGeometry(radiusM, radiusM, len, 20);
      const mesh = new THREE.Mesh(geo, this.bandMaterials[band]);
      mesh.position.copy(pA).addScaledVector(delta, 0.5);
      mesh.quaternion.setFromUnitVectors(UP_VEC, delta.clone().normalize());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.pipingPick = { kind: "segment", id: seg.id } satisfies PipingPickHit;
      this.root.add(mesh);
      this.pickTargets.push(mesh);

      if (isSelected) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(radiusM * 1.35, radiusM * 0.14, 10, 24), this.selectedRingMat);
        ring.position.copy(mesh.position);
        ring.quaternion.copy(mesh.quaternion);
        ring.rotateX(Math.PI / 2);
        this.root.add(ring);
      }
    }

    // 2. Render junctions, valves, PSVs, SBC branches, dead legs, and high-LOF halos
    for (const node of spec.nodes) {
      const nodeRes = report?.nodeResults[node.id];
      const band: LofBand = nodeRes?.governingBand ?? "low";
      const baseR = maxOdByNode.get(node.id) ?? 0.08;
      const nodeR = baseR * (node.kind === "valve" || node.kind === "psv" ? 1.45 : 1.18);
      const pos = new THREE.Vector3(...node.positionM);

      const sphere = new THREE.Mesh(new THREE.SphereGeometry(nodeR, 18, 14), this.bandMaterials[band]);
      sphere.position.copy(pos);
      sphere.castShadow = true;
      sphere.userData.pipingPick = { kind: "node", id: node.id } satisfies PipingPickHit;
      this.root.add(sphere);
      this.pickTargets.push(sphere);

      // Valve/PSV bowtie flange collar
      if (node.kind === "valve" || node.kind === "psv") {
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(nodeR * 1.25, nodeR * 1.25, nodeR * 0.4, 16), this.accentMat);
        collar.position.copy(pos);
        this.root.add(collar);
      }

      // Cantilevered SBC visual stub protruding vertically (+Y)
      if (node.sbc) {
        const stubLen = Math.max(0.18, node.sbc.overhangLengthM);
        const stubR = Math.max(0.015, (node.sbc.branchOdMm * 0.001) * 0.5);
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(stubR, stubR, stubLen, 12), this.bandMaterials[band]);
        stub.position.set(pos.x, pos.y + baseR + stubLen * 0.5, pos.z);
        stub.userData.pipingPick = { kind: "node", id: node.id } satisfies PipingPickHit;
        this.root.add(stub);
        this.pickTargets.push(stub);

        const valveMassSphere = new THREE.Mesh(new THREE.SphereGeometry(stubR * 2.1, 12, 10), this.accentMat);
        valveMassSphere.position.set(pos.x, pos.y + baseR + stubLen, pos.z);
        this.root.add(valveMassSphere);
      }

      // Closed side-branch dead-leg visual stub protruding in +Z
      if (node.deadLeg) {
        const dlLen = Math.max(0.3, Math.min(3.0, node.deadLeg.lengthM));
        const dlR = Math.max(0.025, (node.deadLeg.branchIdMm * 0.001) * 0.5);
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(dlR, dlR, dlLen, 14), this.bandMaterials[band]);
        stub.rotation.x = Math.PI / 2;
        stub.position.set(pos.x, pos.y, pos.z + baseR + dlLen * 0.5);
        stub.userData.pipingPick = { kind: "node", id: node.id } satisfies PipingPickHit;
        this.root.add(stub);
        this.pickTargets.push(stub);
      }

      // Thermowell insertion probe cue protruding diagonally
      if (node.thermowell) {
        const twLen = Math.max(0.18, node.thermowell.lengthMm * 0.001);
        const twR = Math.max(0.014, (node.thermowell.rootOdMm * 0.001) * 0.6);
        const probe = new THREE.Mesh(new THREE.CylinderGeometry(twR * 0.7, twR, twLen, 10), this.accentMat);
        probe.position.set(pos.x, pos.y - baseR - twLen * 0.5, pos.z);
        probe.userData.pipingPick = { kind: "node", id: node.id } satisfies PipingPickHit;
        this.root.add(probe);
        this.pickTargets.push(probe);
      }

      // Highlight ring for selected node or High-LOF hotspot halo
      if (this.selectedId === node.id) {
        const sel = new THREE.Mesh(new THREE.SphereGeometry(nodeR * 1.45, 16, 12), this.selectedRingMat);
        sel.position.copy(pos);
        sel.material = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true });
        this.root.add(sel);
      } else if (band === "high") {
        const halo = new THREE.Mesh(new THREE.SphereGeometry(nodeR * 1.65, 16, 12), this.highHaloMat);
        halo.position.copy(pos);
        this.root.add(halo);
      }
    }
  }

  pickRay(raycaster: THREE.Raycaster): PipingPickHit | null {
    if (this.pickTargets.length === 0) return null;
    const hits = raycaster.intersectObjects(this.pickTargets, false);
    for (const h of hits) {
      const tag = h.object.userData.pipingPick as PipingPickHit | undefined;
      if (tag) return tag;
    }
    return null;
  }

  computeBounds(): THREE.Box3 {
    const box = new THREE.Box3();
    if (this.root.children.length > 0) box.setFromObject(this.root);
    return box;
  }

  private clearMeshes(): void {
    this.pickTargets.length = 0;
    while (this.root.children.length > 0) {
      const child = this.root.children[0];
      this.root.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (
          child.material instanceof THREE.Material &&
          child.material !== this.bandMaterials.low &&
          child.material !== this.bandMaterials.medium &&
          child.material !== this.bandMaterials.high &&
          child.material !== this.accentMat &&
          child.material !== this.selectedRingMat &&
          child.material !== this.highHaloMat
        ) {
          child.material.dispose();
        }
      }
    }
  }

  clear(): void {
    this.clearMeshes();
    this.activeSpec = null;
    this.selectedId = null;
  }

  dispose(): void {
    this.clear();
    this.bandMaterials.low.dispose();
    this.bandMaterials.medium.dispose();
    this.bandMaterials.high.dispose();
    this.accentMat.dispose();
    this.selectedRingMat.dispose();
    this.highHaloMat.dispose();
  }
}
