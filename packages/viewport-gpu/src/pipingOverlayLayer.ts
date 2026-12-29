import type {
  LofBand,
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingSegmentSpec,
  PipingSupportRecordSpec,
  PipingScreeningReport,
} from "@g3d/core-contracts";
import * as THREE from "three";
import { compileComponentGraphicIR } from "./pipingComponentProtocol";
import { add, dot, normalize, scale, sub, vecLength, type Vec3Tuple } from "./pipingGraphicMath";
import { compileSupportGraphicIR, type GraphicColorRole } from "./pipingSupportProtocol";
import { buildThreeGroupFromGraphicIR, disposeGroupTree } from "./pipingThreeRenderer";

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

function resolveHostInfo(incSegs: PipingSegmentSpec[], nodeMap: Map<string, PipingNodeSpec>) {
  const seg = incSegs[0];
  let tangent: Vec3Tuple = [1, 0, 0];
  if (seg) {
    const a = nodeMap.get(seg.startNodeId);
    const b = nodeMap.get(seg.endNodeId);
    if (a && b) {
      const d = sub(b.positionM, a.positionM);
      if (vecLength(d) > 1e-5) tangent = normalize(d);
    }
  }
  const odMm = incSegs.reduce((m, s) => Math.max(m, s.outerDiameterMm), 100);
  return { tangent, odMm: Math.max(36, odMm) };
}

function areCollinear(segs: PipingSegmentSpec[], nodeMap: Map<string, PipingNodeSpec>): boolean {
  if (segs.length !== 2) return false;
  const dirs = segs.map((s) => {
    const a = nodeMap.get(s.startNodeId)?.positionM ?? [0, 0, 0];
    const b = nodeMap.get(s.endNodeId)?.positionM ?? [1, 0, 0];
    return normalize(sub(b as Vec3Tuple, a as Vec3Tuple));
  });
  return Math.abs(dot(dirs[0], dirs[1])) > 0.985 && Math.abs(segs[0].outerDiameterMm - segs[1].outerDiameterMm) < 1;
}

export class PipingOverlayLayer {
  readonly root = new THREE.Group();
  private readonly pickTargets: THREE.Object3D[] = [];
  private readonly selectedRingMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide });
  private readonly highRingMat = new THREE.MeshBasicMaterial({ color: 0xf87171, side: THREE.DoubleSide });
  private readonly bandMaterials: Record<LofBand, THREE.MeshStandardMaterial> = {
    unassessed: new THREE.MeshStandardMaterial({ color: BAND_COLORS.unassessed, roughness: 0.5 }),
    low: new THREE.MeshStandardMaterial({ color: BAND_COLORS.low, metalness: 0.35, roughness: 0.38 }),
    medium: new THREE.MeshStandardMaterial({ color: BAND_COLORS.medium, metalness: 0.3, roughness: 0.35 }),
    high: new THREE.MeshStandardMaterial({ color: BAND_COLORS.high, metalness: 0.25, roughness: 0.32, emissive: new THREE.Color(0x7f1d1d), emissiveIntensity: 0.32 }),
  };
  private readonly accentMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.62, roughness: 0.28 });

  private activeSpec: PipingNetworkSpec | null = null;
  private selectedId: string | null = null;

  constructor() {
    this.root.name = "__ei_piping_network__";
  }

  get isActive(): boolean {
    return this.activeSpec !== null;
  }

  setNetwork(spec: PipingNetworkSpec | null, report: PipingScreeningReport | null, selectedId: string | null = null): void {
    this.clearMeshes();
    this.activeSpec = spec;
    this.selectedId = selectedId;
    if (!spec) return;

    const nodeMap = new Map<string, PipingNodeSpec>(spec.nodes.map((n) => [n.id, n]));
    const incSegsByNode = new Map<string, PipingSegmentSpec[]>();
    const maxRadiusByNode = new Map<string, number>();
    const nodesWithComponentSpan = new Set<string>();
    for (const n of spec.nodes) incSegsByNode.set(n.id, []);

    // 1. Render pipe segments + dedicated CAD components (FLANGE / VALVE / REDUCER / OLET)
    for (const seg of spec.segments) {
      const a = nodeMap.get(seg.startNodeId);
      const b = nodeMap.get(seg.endNodeId);
      if (!a || !b) continue;
      incSegsByNode.get(a.id)?.push(seg);
      incSegsByNode.get(b.id)?.push(seg);

      const delta = sub(b.positionM, a.positionM);
      const lenM = vecLength(delta);
      if (lenM < 1e-5) continue;

      if(seg.sourceRigidOffset){
        const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a.positionM),new THREE.Vector3(...b.positionM)]),new THREE.LineDashedMaterial({color:0x94a3b8,dashSize:.012,gapSize:.006}));
        line.computeLineDistances();line.name="EXPLICIT_HEADER_RIGID_OFFSET";this.root.add(line);continue;
      }
      const odMm = Math.max(36, seg.outerDiameterMm);
      const radiusM = (odMm * 0.001) * 0.5;
      maxRadiusByNode.set(a.id, Math.max(maxRadiusByNode.get(a.id) ?? 0.05, radiusM));
      maxRadiusByNode.set(b.id, Math.max(maxRadiusByNode.get(b.id) ?? 0.05, radiusM));

      const segRes = report?.segmentResults[seg.id];
      const band: LofBand = segRes?.fitBand ?? "unassessed";
      const isSelected = this.selectedId === seg.id;
      const compCls = seg.componentClass && seg.componentClass !== "PIPE" ? seg.componentClass : null;

      if (compCls && ["FLANGE", "VALVE", "REDUCER", "OLET"].includes(compCls)) {
        if (compCls === "VALVE" || compCls === "FLANGE" || compCls === "REDUCER") {
          nodesWithComponentSpan.add(a.id);
          nodesWithComponentSpan.add(b.id);
        }
        const g = seg.componentGraphic || {};
        const ep1Mm: Vec3Tuple = scale(a.positionM, 1000);
        const ep2Mm: Vec3Tuple = scale(b.positionM, 1000);
        const ir = compileComponentGraphicIR({
          id: seg.id,
          type: compCls,
          rawType: g.rawType,
          subtype: g.subtype,
          ep1: ep1Mm,
          ep2: ep2Mm,
          odMm,
          operatorDir: g.operatorDir,
          props: {
            ...g,
            cpPointMm: g.cpPointM ? scale(g.cpPointM, 1000) : undefined,
          },
        }, { worldUp: [0, 1, 0], detailTier: "engineering_3d" });

        const paletteOverride: Partial<Record<GraphicColorRole, number>> = {
          fitting: band === "high" ? 0xf87171 : band === "medium" ? 0xfbbf24 : 0x94a3b8,
          valve: band === "high" ? 0xf43f5e : band === "medium" ? 0xf59e0b : 0x21d4c4,
        };
        const grp = buildThreeGroupFromGraphicIR(ir, {
          sceneScale: 0.001,
          pickTag: { kind: "segment", id: seg.id } satisfies PipingPickHit,
          paletteOverride,
        }, this.pickTargets);
        this.root.add(grp);
      } else {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusM, radiusM, lenM, 20), this.bandMaterials[band]);
        mesh.position.set(...a.positionM).addScaledVector(new THREE.Vector3(...delta), 0.5);
        mesh.quaternion.setFromUnitVectors(UP_VEC, new THREE.Vector3(...normalize(delta)));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.pipingPick = { kind: "segment", id: seg.id } satisfies PipingPickHit;
        this.root.add(mesh);
        this.pickTargets.push(mesh);
      }

      if (isSelected) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(radiusM * 1.42, Math.max(0.008, radiusM * 0.14), 10, 24), this.selectedRingMat);
        ring.position.set(...a.positionM).addScaledVector(new THREE.Vector3(...delta), 0.5);
        ring.quaternion.setFromUnitVectors(UP_VEC, new THREE.Vector3(...normalize(delta)));
        ring.rotateX(Math.PI / 2);
        this.root.add(ring);
      }
    }

    // 2. Render junctions, inline node valves/flanges, protocol supports, attachments, and rings
    for (const node of spec.nodes) {
      const nodeRes = report?.nodeResults[node.id];
      const band: LofBand = nodeRes?.governingBand ?? "unassessed";
      const incSegs = incSegsByNode.get(node.id) ?? [];
      const baseR = maxRadiusByNode.get(node.id) ?? 0.08;
      const pos = new THREE.Vector3(...node.positionM);
      const { tangent, odMm } = resolveHostInfo(incSegs, nodeMap);

      const inlineNodeComp =
        (node.kind === "valve" || node.kind === "psv" || node.kind === "flange") && !nodesWithComponentSpan.has(node.id);

      if (inlineNodeComp) {
        const spanMm = node.kind === "flange" ? Math.max(odMm * 0.45, 90) : Math.max(odMm * 1.45, 220);
        const cMm: Vec3Tuple = scale(node.positionM, 1000);
        const ep1Mm = add(cMm, scale(tangent, -spanMm * 0.5));
        const ep2Mm = add(cMm, scale(tangent, spanMm * 0.5));
        const g = node.componentGraphic || {};
        const compType = node.kind === "flange" ? "FLANGE" : "VALVE";
        const subtype = g.subtype || (node.kind === "psv" ? "VALVE_PSV" : node.kind === "flange" ? "FLANGE_PAIR" : "VALVE_GATE");
        const ir = compileComponentGraphicIR({
          id: node.id,
          type: compType,
          subtype,
          ep1: ep1Mm,
          ep2: ep2Mm,
          odMm,
          props: { ...g, endPrep: g.endPrep || "FLANGED" },
        }, { worldUp: [0, 1, 0], detailTier: "engineering_3d" });
        const grp = buildThreeGroupFromGraphicIR(ir, {
          sceneScale: 0.001,
          pickTag: { kind: "node", id: node.id } satisfies PipingPickHit,
          paletteOverride: { valve: band === "high" ? 0xf43f5e : band === "medium" ? 0xf59e0b : 0x21d4c4 },
        }, this.pickTargets);
        this.root.add(grp);
      } else {
        const collinear = areCollinear(incSegs, nodeMap);
        const isTeeOrElbow = node.kind === "tee" || node.kind === "elbow";
        if (!collinear || isTeeOrElbow || incSegs.length !== 2) {
          const jointScale = isTeeOrElbow ? 1.05 : 1.01;
          const joint = new THREE.Mesh(new THREE.SphereGeometry(baseR * jointScale, 16, 12), this.bandMaterials[band]);
          joint.position.copy(pos);
          joint.castShadow = true;
          joint.userData.pipingPick = { kind: "node", id: node.id } satisfies PipingPickHit;
          this.root.add(joint);
          this.pickTargets.push(joint);
        }
      }

      // Protocol support symbols (UXML multi-restraints + UI anchors/guides)
      const supportRecords: PipingSupportRecordSpec[] = node.supports && node.supports.length > 0
        ? node.supports
        : node.kind === "anchor"
          ? [{ id: `${node.id}_anchor`, family: "ANCHOR", tag: node.label }]
          : node.kind === "guide"
            ? [{ id: `${node.id}_guide`, family: "GUIDE", tag: node.label }]
            : [];

      const occupiedDirs: Vec3Tuple[] = [];
      supportRecords.forEach((sup, slotIndex) => {
        const supHostSeg = sup.hostSegmentId ? incSegs.find((s) => s.id === sup.hostSegmentId) : undefined;
        const supHostInfo = supHostSeg ? resolveHostInfo([supHostSeg], nodeMap) : { tangent, odMm };
        const supIr = compileSupportGraphicIR({
          id: sup.id,
          node: node.id,
          supportTag: sup.tag || node.label,
          family: sup.family,
          axis: sup.axis,
          sign: sup.sign,
          gapMm: sup.gapMm,
          springResolved: sup.springResolved,
          attrs: sup.sourceAttrs,
        }, {
          point: scale(node.positionM, 1000),
          tangent: supHostInfo.tangent,
          odMm: supHostInfo.odMm,
          worldUp: [0, 1, 0],
          slotIndex,
          occupiedDirs,
        });
        if (supIr.family === "REST" || supIr.family === "SPRING_CAN") occupiedDirs.push([0, -1, 0]);
        const grp = buildThreeGroupFromGraphicIR(supIr, {
          sceneScale: 0.001,
          pickTag: { kind: "node", id: node.id } satisfies PipingPickHit,
        }, this.pickTargets);
        this.root.add(grp);
      });

      // Cantilevered SBC visual stub protruding vertically (+Y)
      if (node.sbc) {
        const stubLen = Math.max(0.18, node.sbc.overhangLengthM);
        const stubR = Math.max(0.015, (node.sbc.branchOdMm * 0.001) * 0.5);
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(stubR, stubR, stubLen, 12), this.bandMaterials[band]);
        stub.position.set(pos.x, pos.y + baseR + stubLen * 0.5, pos.z);
        stub.userData.pipingPick = { kind: "node", id: node.id } satisfies PipingPickHit;
        this.root.add(stub);
        this.pickTargets.push(stub);

        const valveMass = new THREE.Mesh(new THREE.SphereGeometry(stubR * 1.9, 12, 10), this.accentMat);
        valveMass.position.set(pos.x, pos.y + baseR + stubLen, pos.z);
        this.root.add(valveMass);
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

      // Crisp selection or node-specific High-LOF collar ring (keeps supports & valves uncluttered)
      const hasNodeHighRisk =
        nodeRes !== undefined &&
        [nodeRes.aivLof,nodeRes.cavitationLof,nodeRes.deadLegLof,nodeRes.sbcLof,nodeRes.twLof].some(v=>typeof v==="number"&&Number.isFinite(v)&&v>=0.5);
      if (this.selectedId === node.id || hasNodeHighRisk) {
        const ringMat = this.selectedId === node.id ? this.selectedRingMat : this.highRingMat;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(baseR * 1.48, Math.max(0.008, baseR * 0.1), 10, 24), ringMat);
        ring.position.copy(pos);
        ring.quaternion.setFromUnitVectors(UP_VEC, new THREE.Vector3(...tangent));
        ring.rotateX(Math.PI / 2);
        this.root.add(ring);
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
    const keep = new Set<THREE.Material>([
      this.bandMaterials.low,
      this.bandMaterials.medium,
      this.bandMaterials.high,
      this.accentMat,
      this.selectedRingMat,
      this.highRingMat,
    ]);
    while (this.root.children.length > 0) {
      const child = this.root.children[0];
      this.root.remove(child);
      disposeGroupTree(child, keep);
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
    this.highRingMat.dispose();
  }
}
