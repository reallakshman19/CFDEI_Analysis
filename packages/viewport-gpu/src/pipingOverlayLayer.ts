import {installPiping,pipeFrame} from "@g3d/core-contracts";
import {installedGraphic,spanBatch,pickInstance} from "./installedGraphic";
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

import type { PipingPickHit } from "./installedGraphic";
export type { PipingPickHit } from "./installedGraphic";

const BAND_COLORS: Record<LofBand, number> = {
  low: 0x10b981,
  medium: 0xf59e0b,
  high: 0xef4444,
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
    low: new THREE.MeshStandardMaterial({ color: BAND_COLORS.low, metalness: 0.35, roughness: 0.38 }),
    medium: new THREE.MeshStandardMaterial({ color: BAND_COLORS.medium, metalness: 0.3, roughness: 0.35 }),
    high: new THREE.MeshStandardMaterial({ color: BAND_COLORS.high, metalness: 0.25, roughness: 0.32, emissive: new THREE.Color(0x7f1d1d), emissiveIntensity: 0.32 }),
  };
  private readonly accentMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.62, roughness: 0.28 });

  private activeSpec: PipingNetworkSpec | null = null;

  private report:PipingScreeningReport|null=null;
  private markers=new Map<string,{pos:THREE.Vector3;r:number;axis:Vec3Tuple}>();
  private marker?:THREE.Mesh;
  private markerTube?:number;
  private batch?:ReturnType<typeof spanBatch>;
  private merged?:ReturnType<typeof spanBatch>;
  private combine=false;
  private lightweight=false;
  private fastSolid=false;
  centerlines(enable:boolean,combine=false,fastSolid=this.fastSolid){
    this.fastSolid=fastSolid;
    this.batch?.flat(fastSolid);
    this.merged?.flat(fastSolid);
    this.lightweight=enable;
    this.combine=combine;
    if(this.batch){
      this.batch.mesh.visible=!enable&&!combine;this.batch.lines.visible=enable&&!combine;
      if(this.merged){this.merged.mesh.visible=!enable&&combine;this.merged.lines.visible=enable&&combine;}
    }
  }

  private highlight(id:string|null){
    const item=id?this.markers.get(id):undefined;
    if(!item){if(this.marker)this.marker.visible=false;return;}
    const {pos,r,axis}=item;
    const radius=Math.max(r,1e-9),tube=Math.max(.006/radius,.11);
    if(!this.marker||this.markerTube!==tube){
      if(this.marker){this.root.remove(this.marker);this.marker.geometry.dispose();}
      this.marker=new THREE.Mesh(new THREE.TorusGeometry(1.48,tube,10,28),this.selectedRingMat);
      this.markerTube=tube;
      this.root.add(this.marker);
    }
    const ring=this.marker;
    ring.visible=true;ring.scale.setScalar(radius);
    ring.position.copy(pos);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),new THREE.Vector3(...axis));

  }

  constructor() {
    this.root.name = "__ei_piping_network__";
  }

  get isActive(): boolean {
    return this.activeSpec !== null;
  }

  setNetwork(spec: PipingNetworkSpec | null, report: PipingScreeningReport | null, selectedId: string | null = null): void {
    if(spec && this.activeSpec===spec && this.report===report){this.highlight(selectedId);return;}
    this.report=report;
    this.clearMeshes();
    this.activeSpec = spec;
    if (!spec) return;

    const layout=spec.nodes.some(n=>n.installed)?installPiping(spec):null;
    const batch=spec.segments.length>=500?spanBatch(spec.segments.length):null;
    const merged=batch?spanBatch(spec.segments.length,true):null;
    const nodeMap = new Map<string, PipingNodeSpec>(spec.nodes.map((n) => [n.id, n]));
    const incSegsByNode = new Map<string, PipingSegmentSpec[]>();
    const maxRadiusByNode = new Map<string, number>();
    const nodesWithComponentSpan = new Set<string>();
    for (const n of spec.nodes) incSegsByNode.set(n.id, []);

    // 1. Render pipe segments + dedicated CAD components (FLANGE / VALVE / REDUCER / OLET)
    for (const seg of spec.segments) {
      const cut=layout?.spans.get(seg.id);
      const a = cut?{positionM:cut.a,id:seg.startNodeId}:nodeMap.get(seg.startNodeId);
      const b = cut?{positionM:cut.b,id:seg.endNodeId}:nodeMap.get(seg.endNodeId);
      if (!a || !b) continue;
      incSegsByNode.get(a.id)?.push(seg);
      incSegsByNode.get(b.id)?.push(seg);

      const delta = sub(b.positionM, a.positionM);
      const lenM = vecLength(delta);
      if (lenM < 1e-5) continue;

      const odMm = seg.outerDiameterMm;
      const radiusM = (odMm * 0.001) * 0.5;
      maxRadiusByNode.set(a.id, Math.max(maxRadiusByNode.get(a.id) ?? 0.05, radiusM));
      maxRadiusByNode.set(b.id, Math.max(maxRadiusByNode.get(b.id) ?? 0.05, radiusM));

      const band: LofBand = report?.segmentResults[seg.id]?.fitBand ?? "low";
      this.markers.set(seg.id,{pos:new THREE.Vector3(...a.positionM).lerp(new THREE.Vector3(...b.positionM),.5),r:radiusM,axis:normalize(delta)});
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
      } else if(batch){
        merged!.add(a.positionM,b.positionM,radiusM,seg.id,this.bandMaterials[band].color);
        batch.add(a.positionM,b.positionM,radiusM,seg.id,this.bandMaterials[band].color);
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

    }
    this.batch=batch??undefined;
    if(batch){
      this.root.add(batch.mesh,batch.lines);this.pickTargets.push(batch.mesh);
      this.merged=merged!;
      this.root.add(merged!.mesh,merged!.lines);
      batch.finish();merged!.finish();this.centerlines(this.lightweight,this.combine);
    }

    // 2. Render junctions, inline node valves/flanges, protocol supports, attachments, and rings
    for (const node of spec.nodes) {
      const nodeRes = report?.nodeResults[node.id];
      const band: LofBand = nodeRes?.governingBand ?? "low";
      const incSegs = incSegsByNode.get(node.id) ?? [];
      const baseR = maxRadiusByNode.get(node.id) ?? 0.08;
      const center=layout?.centers.get(node.id)??node.positionM;
      const pos = new THREE.Vector3(...center);
      const { tangent, odMm } = resolveHostInfo(incSegs, nodeMap);

      const body=layout?.bodies.get(node.id);
      this.markers.set(node.id,{pos,r:baseR,axis:tangent});
      if(batch&&!body&&node.kind==="free"&&!node.supports?.length&&!node.sbc&&!node.thermowell&&!node.deadLeg)continue;
      const inlineNodeComp =
        (node.kind === "valve" || node.kind === "psv" || node.kind === "flange") && !nodesWithComponentSpan.has(node.id);

      if(body){
        this.root.add(installedGraphic(body,this.pickTargets,node,band));
      } else if (inlineNodeComp) {
        const spanMm = node.kind === "flange" ? Math.max(odMm * 0.45, 90) : Math.max(odMm * 1.45, 220);
        const cMm: Vec3Tuple = scale(center, 1000);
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
        let vertical:Vec3Tuple=[0,1,0];
        if(sup.localGuide){
          try{vertical=pipeFrame(supHostInfo.tangent,sup.localGuide.up).vertical;}catch{/* validation reports axis conflict */}
        }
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
          point: scale(center, 1000),
          tangent: supHostInfo.tangent,
          odMm: supHostInfo.odMm,
          worldUp: vertical,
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
        const stubLen = node.sbc.overhangLengthM;
        const stubR = node.sbc.branchOdMm / 2000;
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
      if (node.deadLeg && node.kind!=="dead_leg") {
        const dlLen = Math.max(0.3, Math.min(3.0, node.deadLeg.lengthM));
        const dlR = Math.max(0.025, (node.deadLeg.branchIdMm * 0.001) * 0.5);
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(dlR, dlR, dlLen, 14), this.bandMaterials[band]);
        stub.rotation.x = Math.PI / 2;
        stub.position.set(pos.x, pos.y, pos.z + baseR + dlLen * 0.5);
        stub.userData.pipingPick = { kind: "node", id: node.id } satisfies PipingPickHit;
        this.root.add(stub);
        this.pickTargets.push(stub);
      }

      // Straight insertion from the lower surface toward +Y.
      if (node.thermowell) {
        const twLen = node.thermowell.lengthMm * 0.001;
        const twR = node.thermowell.rootOdMm / 2000;
        const probe = new THREE.Mesh(new THREE.CylinderGeometry(node.thermowell.tipOdMm / 2000, twR, twLen, 10), this.accentMat);
        probe.position.set(pos.x, pos.y - baseR + twLen * 0.5, pos.z);
        probe.userData.pipingPick = { kind: "node", id: node.id } satisfies PipingPickHit;
        this.root.add(probe);
        this.pickTargets.push(probe);
      }

      // Crisp selection or node-specific High-LOF collar ring (keeps supports & valves uncluttered)
      const hasNodeHighRisk =
        nodeRes !== undefined &&
        Math.max(
          nodeRes.aivLof,
          nodeRes.cavitationLof,
          nodeRes.deadLegLof,
          nodeRes.sbcLof,
          nodeRes.twLof ?? 0
        ) >= 0.5;
      if (hasNodeHighRisk && !body) {
        const ringMat = this.highRingMat;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(baseR * 1.48, Math.max(0.008, baseR * 0.1), 10, 24), ringMat);
        ring.position.copy(pos);
        ring.quaternion.setFromUnitVectors(UP_VEC, new THREE.Vector3(...tangent));
        ring.rotateX(Math.PI / 2);
        this.root.add(ring);
      }
    }
    this.highlight(selectedId);
  }

  pickRay(raycaster: THREE.Raycaster): PipingPickHit | null {
    if (this.pickTargets.length === 0) return null;
    const hits = raycaster.intersectObjects(this.pickTargets, false);
    for (const h of hits) {
      const tag = pickInstance(h);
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
    this.merged?.flat(false);this.batch?.flat(false);
    this.merged=undefined;this.batch=undefined;this.pickTargets.length = 0;this.marker=undefined;this.markers.clear();
    const keep = new Set<THREE.Material>([
      this.bandMaterials.low,
      this.bandMaterials.medium,
      this.bandMaterials.high,
      this.accentMat,
      this.selectedRingMat,
      this.highRingMat,
    ]);
    const children=this.root.children.slice();this.root.clear();
    for(const child of children){
      if(child instanceof THREE.InstancedMesh)child.dispose();
      disposeGroupTree(child, keep);
    }
  }

  clear(): void {
    this.clearMeshes();
    this.activeSpec = null;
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
