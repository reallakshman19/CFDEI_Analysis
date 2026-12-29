import {MATERIAL_SOURCE_REVISION,materialIdentityMatches} from "./pipeStressMaterialLibrary";
import type { NonlinearPipeStressSpec, NonlinearPipeSupportSpec, PipeStressElementSpec, PipeStressPhysicalArc, PipeStressMaterialSpec,PipeStressRigidBodySpec,PipeStressPhysicalTaper,PipeStressJunctionSpec,ReviewedMaterialReceipt } from "./pipeStressContracts";
import type { Vec3 } from "./math3d";
import {projectCiiIdentities} from "./pipeStressCiiIdentityProjection";
import {exactCiiStiffnessNm,sourceSupportPhysicalDirection} from "./pipeStressCiiSupportReview";
import {validPipeStressReferenceCase,type PipeStressReferenceCase} from "./pipeStressReferenceCase";
import { projectReviewedOutlets } from "./pipeStressOutletProjection";
import { projectReviewedTees } from "./pipeStressTeeProjection";
import { reviewTwoPortFittings } from "./pipeStressTwoPortReview";
import { projectReviewedArcs } from "./pipeStressArcProjection";
import { projectReviewedVisualMarkers } from "./pipeStressTopologyReview";
import type { PipingNetworkSpec, PipingSupportRecordSpec } from "./pipingContracts";

/** Owner-reviewed inputs; no value in this contract is derived from a glyph or demo default. */
export type ReviewedPipeMaterial = Pick<NonlinearPipeStressSpec,
  "youngsModulusPa" | "poissonsRatio" | "metalDensityKgM3" | "thermalAlphaPerK" |
  "allowableScPa" | "allowableShPa" | "cyclicFactorF" | "useLiberalAllowable">;
export type ReviewedPipeOperating = Pick<PipeStressElementSpec, "pressurePa" | "deltaTempC" |
  "fluidDensityKgM3" | "insulationMassKgM" | "corrosionAllowanceMm">;
export interface PipeStressReviewInput {
  material: ReviewedPipeMaterial;
  referenceCase?:PipeStressReferenceCase;
  supportStabilityProfile?:"ACTIVE_RIGID_MODE_RANK"|"EXACT_NORMAL_REFERENCE";
  operatingBySegment: Record<string, ReviewedPipeOperating>;
  /** Exact source restraint ID. A record's law is reviewed individually, never by node type. */
  supportsByRecord: Record<string, NonlinearPipeSupportSpec>;
  excludedVisualMarkerProposalIds?: string[];
  selectedArcProjectionIds?:string[];
  selectedTeeProjectionIds?:string[];
  selectedOutletProjectionIds?:string[];
  selectedCiiIdentityProjectionIds?:string[];
  outletByProjection?:Record<string,Pick<PipeStressJunctionSpec,"stiffness"|"evidenceRef">&{masslessOffsetReviewed:true;neckAnnulusReviewed:true}>;
  teeByProjection?:Record<string,Pick<PipeStressJunctionSpec,"stiffness"|"evidenceRef">>;
  materialBySegment?:Record<string,PipeStressMaterialSpec>;
  reviewedMaterialBySegment?:Record<string,ReviewedMaterialReceipt>;
  rigidBySegment?:Record<string,Pick<PipeStressRigidBodySpec,"massKg"|"cogM"|"zeroThermalStrainReviewed"> & {evidenceRef:string}>;
  taperBySegment?:Record<string,{sifInPlane:number;sifOutOfPlane:number;reviewed:true}>;
  arcFactorsByComponent?: Record<string,Pick<PipeStressPhysicalArc,"inPlaneFlexibility"|"outOfPlaneFlexibility"|"torsionFlexibility"|"sifInPlane"|"sifOutOfPlane">>;
}
export interface PipeStressReviewIssue {
  code: string; entity: "node" | "segment" | "support" | "model"; id: string; message: string;
}
export interface PipeStressReview {
  issues: PipeStressReviewIssue[];
  spec: NonlinearPipeStressSpec | null;
  nodeIds: string[];
  supportRecordIds: string[];
}
const number = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const nonnegative = (v: unknown): v is number => number(v) && v >= 0;
const positive = (v: unknown): v is number => number(v) && v > 0;
const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(number);

/** Bounded, source-faithful first gate. Complex source fittings remain explicit HOLD until physical models exist. */
export function reviewNetworkForPipeStress(network: PipingNetworkSpec, review?: PipeStressReviewInput): PipeStressReview {
  const original=network;
  const identityProjection=projectCiiIdentities(original,review?.selectedCiiIdentityProjectionIds);
  const projection=projectReviewedVisualMarkers(identityProjection.network,review?.excludedVisualMarkerProposalIds);
  const arcProjection=projectReviewedArcs(projection.network,review?.selectedArcProjectionIds);
  const teeProjection=projectReviewedTees(arcProjection.network,review?.selectedTeeProjectionIds);
  const outletProjection=projectReviewedOutlets(teeProjection.network,review?.selectedOutletProjectionIds);
  network=outletProjection.network;
  const exactNormal=review?.supportStabilityProfile==="EXACT_NORMAL_REFERENCE";
  const allowRank=review?.supportStabilityProfile==="ACTIVE_RIGID_MODE_RANK"||exactNormal;
  const hasGraphicAnchor=network.uxmlMeta?.diagnostics?.some(d=>d.code==="STRUCTURAL_GRAPHIC_ANCHOR");
  // The importer’s documented graphical fallback is not an engineering restraint.
  // Explicitly selected rank-based support review removes only that source-labelled
  // hint in the structural copy, never an actual source anchor or support record.
  const graphicFallbacks=allowRank&&hasGraphicAnchor?network.nodes.filter(n=>n.kind==="anchor"&&!n.supports?.some(s=>s.family.toUpperCase()==="ANCHOR")):[];
  const graphicFallbackId=graphicFallbacks.length===1&&network.nodes.every(n=>!n.supports?.some(s=>s.family.toUpperCase()==="ANCHOR"))?graphicFallbacks[0].id:undefined;
  if(graphicFallbackId)network={...network,nodes:network.nodes.map(n=>n.id===graphicFallbackId?{...n,kind:"free"}:n)};
  const originalIndex=new Map(original.nodes.map((n,i)=>[n.id,i]));
  const issues: PipeStressReviewIssue[] = [];
  const add = (code: string, entity: PipeStressReviewIssue["entity"], id: string, message: string) => issues.push({ code, entity, id, message });
  const ciiApprovedAnchors=new Set(identityProjection.applied.flatMap(p=>p.diagnosticAnchorIds)),ciiApplied=new Set(identityProjection.applied.map(p=>p.id));
  for(const id of identityProjection.rejectedIds)add("STALE_CII_IDENTITY","model",id,"CII original identity no longer matches selected graph node.");
  for(const p of identityProjection.proposals)if(!ciiApplied.has(p.id))add("CII_IDENTITY_REVIEW","node",p.nodeId,"Exact original CII anchor coordinates/connectivity available; preview and explicitly apply source projection.");
  const sectionApplied=new Set(identityProjection.appliedSections.map(p=>p.id));
  for(const p of identityProjection.sectionProposals)if(!sectionApplied.has(p.id))add("CII_SECTION_REVIEW","segment",p.segmentId,"Exact original CII annulus available; explicitly review display rounding restoration.");
  for(const h of identityProjection.held)add("CII_IDENTITY_CONFLICT","node",h.nodeId,h.reason);
  for(const id of projection.rejectedIds) add("STALE_PROJECTION","model",id,"Selected topology proposal is no longer eligible; no exclusions applied.");
  for(const id of outletProjection.rejectedIds)add("STALE_OUTLET_PROJECTION","model",id,"Selected outlet no longer reconciles exact source host and root.");
  for(const id of teeProjection.rejectedIds)add("STALE_TEE_PROJECTION","model",id,"Selected tee is no longer exact source geometry.");
  for(const id of arcProjection.rejectedIds) add("STALE_ARC_PROJECTION","model",id,"Selected arc is no longer eligible; no arc projection applied.");
  for (const d of network.uxmlMeta?.diagnostics ?? []) if ((d.code.startsWith("STRUCTURAL_") || ["DANGLING_PORT", "UNRESOLVED_SUPPORT", "VISUAL_CORNER_ONLY"].includes(d.code))&&!(d.code==="VISUAL_CORNER_ONLY"&&arcProjection.applied.some(a=>a.geometry.componentId===d.recordId))&&!(graphicFallbackId&&d.code==="STRUCTURAL_GRAPHIC_ANCHOR")&&!(d.code==="STRUCTURAL_COINCIDENT_JOIN"&&d.recordId&&ciiApprovedAnchors.has(d.recordId)))
    add("SOURCE_TOPOLOGY", "model", d.recordId ?? network.id, d.message);
  for(const d of network.uxmlMeta?.diagnostics??[])if(["CII_HANGER_NOT_SUPPORTED","CII_UXML_NODE_POSITION_CONFLICT","CII_UXML_BEND_DOES_NOT_FIT","CII_UXML_RESTRAINT_CNODE","CII_UXML_SECTION_CHANGE_WITHOUT_REDUCER","CII_UXML_TEE_RUN_NOT_STRAIGHT","CII_POINT_TEE_REVIEW"].includes(d.code))add("CII_SOURCE_MECHANICS_REVIEW","model",d.recordId??network.id,d.message);
  if (network.uxmlMeta?.profile === "XML-ELBOW-TOPOLOGY") add("SOURCE_TOPOLOGY", "model", network.id, "Legacy graphical elbow topology is not a source-authoritative structural model.");
  const idx = new Map<string, number>();
  const degree = network.nodes.map(() => 0);
  const adjacency = network.nodes.map(() => [] as number[]);
  const nodesM = network.nodes.map((n, i) => {
    if (!n.id || idx.has(n.id)) add("NODE_ID", "node", n.id, "Duplicate or missing stable node ID.");
    idx.set(n.id, i);
    if (!vec(n.positionM)) add("NODE_COORD", "node", n.id, "Nonfinite source coordinates.");
    return [...n.positionM] as Vec3;
  });
  const elements: PipeStressElementSpec[] = [],rigidBodies:PipeStressRigidBodySpec[]=[];
  const sourceComponentById=new Map((network.structuralSource?.components??[]).map(c=>[String(c.id),c]));
  const referenceCase=validPipeStressReferenceCase(review?.referenceCase)?review!.referenceCase:undefined;
  if(review?.referenceCase&&!referenceCase)add("REFERENCE_CASE_AUTHORITY","model",network.id,"Named W or W+H reference requires explicit verified source formula and evidence.");
  const twoPorts=new Map(reviewTwoPortFittings(network,!!referenceCase).map(p=>[p.segmentId,p]));
  const rigidSegs=new Set<string>();
  const segIds = new Set<string>();
  for (const seg of network.segments) {
    if (!seg.id || segIds.has(seg.id)) add("SEGMENT_ID", "segment", seg.id, "Duplicate or missing stable segment ID.");
    segIds.add(seg.id);
    const startNode = idx.get(seg.startNodeId), endNode = idx.get(seg.endNodeId);
    if (startNode === undefined || endNode === undefined || startNode === endNode) {
      add("SEGMENT_PORT", "segment", seg.id, "Missing or identical end ports."); continue;
    }
    degree[startNode]++; degree[endNode]++;
    adjacency[startNode].push(endNode); adjacency[endNode].push(startNode);
    if (Math.hypot(...nodesM[startNode].map((v, j) => v - nodesM[endNode][j])) < 1e-6) add("ZERO_LENGTH", "segment", seg.id, "Zero-length physical member.");
    const arc=arcProjection.applied.find(a=>a.arcSegmentId===seg.id);const factors=arc?review?.arcFactorsByComponent?.[arc.geometry.componentId]:undefined;
    let physicalArc:PipeStressPhysicalArc|undefined,physicalTaper:PipeStressPhysicalTaper|undefined;
    const comp=sourceComponentById.get(seg.sourceBinding?.componentId??"");
    const sourceType=String(comp?.normalizedType??comp?.type??"").toUpperCase();
    const two=twoPorts.get(seg.id),rigid=review?.rigidBySegment?.[seg.id],taper=review?.taperBySegment?.[seg.id];
    if(sourceType==="UNKNOWN"&&!(two?.ciiRigid&&two.geometryEligible&&rigid))add("SOURCE_COMPONENT_REVIEW","segment",seg.id,"Unknown source component cannot be treated as a straight pipe; explicit original element mechanics required.");
    const operating=review?.operatingBySegment[seg.id];
    if(referenceCase&&operating){
      const source=network.structuralSource?.operatingEvidence[seg.sourceBinding?.componentId??""];
      const originalDelta=source?.temperature1C!==undefined&&source.installationTempC!==undefined?source.temperature1C-source.installationTempC:undefined;
      if(source?.pressure1Pa!==undefined&&Math.abs(operating.pressurePa-source.pressure1Pa)>1e-6||originalDelta!==undefined&&Math.abs(operating.deltaTempC-originalDelta)>1e-8)add("REFERENCE_SOURCE_OPERATING","segment",seg.id,"Review retains exact original source P and ΔT; named case omission is applied separately.");
    }
    if(two?.kind==="rigid"&&rigid&&two.geometryEligible){
      if(!nonnegative(rigid.massKg)||!vec(rigid.cogM)||rigid.zeroThermalStrainReviewed!==true||!rigid.evidenceRef?.trim()||(two.sourceDryMassKg!==undefined&&rigid.massKg<two.sourceDryMassKg)||(two.sourceCogM&&Math.hypot(...rigid.cogM.map((x,i)=>x-two.sourceCogM![i]))>1e-8)||!operating||(!referenceCase&&operating.pressurePa!==0)||!nonnegative(operating.pressurePa)||!number(operating.deltaTempC))add("RIGID_REVIEW","segment",seg.id,"Explicit total mass, global COG, evidence reference, zero-strain authority and zero-pressure case required.");
      else {rigidBodies.push({id:seg.id,startNode,endNode,...rigid});rigidSegs.add(seg.id);continue;}
    }
    if(two?.kind==="taper"&&taper&&two.geometryEligible){
      if(taper.reviewed!==true||!positive(taper.sifInPlane)||!positive(taper.sifOutOfPlane)||!positive(two.outletOdMm)||!positive(two.outletWallMm)||!positive(two.inletOdMm)||!positive(two.inletWallMm)||(!referenceCase&&operating?.pressurePa!==0))add("TAPER_REVIEW","segment",seg.id,"Explicit zero-pressure concentric section and SIF review required.");
      else physicalTaper={concentric:true,endOuterDiameterMm:two.outletOdMm,endWallThicknessMm:two.outletWallMm,sifInPlane:taper.sifInPlane,sifOutOfPlane:taper.sifOutOfPlane};
    }
    if(arc){
      if(!factors||![factors.inPlaneFlexibility,factors.outOfPlaneFlexibility,factors.torsionFlexibility,factors.sifInPlane,factors.sifOutOfPlane].every(positive)) add("ARC_FACTORS","segment",seg.id,"Explicit directional flexibility and SIF review required; no code factors inferred.");
      else{
        const g=arc.geometry, r=g.startM.map((v,i)=>v-g.centerM[i]), s=g.endM.map((v,i)=>v-g.centerM[i]);
        const n:Vec3=[r[1]*s[2]-r[2]*s[1],r[2]*s[0]-r[0]*s[2],r[0]*s[1]-r[1]*s[0]],len=Math.hypot(...n);
        physicalArc={centerM:g.centerM,normal:n.map(x=>x/len) as Vec3,sweepRad:g.angleRad,...factors};
      }
    }else if (!physicalTaper&&(two||(seg.componentClass ?? "PIPE") !== "PIPE")) add("FITTING_MECHANICS", "segment", seg.id, "Physical fitting stiffness, mass and ports not represented by current reviewed methods.");
    const memberOd=physicalTaper?two!.inletOdMm!:seg.outerDiameterMm,memberWall=physicalTaper?two!.inletWallMm!:seg.wallThicknessMm;
    if (!positive(memberOd) || !positive(memberWall) || 2 * memberWall >= memberOd) add("SECTION", "segment", seg.id, "Invalid pipe annulus.");
    const op = review?.operatingBySegment[seg.id];
    if (!op || !nonnegative(op.pressurePa) || !number(op.deltaTempC) || !nonnegative(op.fluidDensityKgM3) || !nonnegative(op.insulationMassKgM) || !nonnegative(op.corrosionAllowanceMm) || op.corrosionAllowanceMm >= memberWall || (physicalTaper&&op.corrosionAllowanceMm>=physicalTaper.endWallThicknessMm)) {
      add("OPERATING_REVIEW", "segment", seg.id, "Review pressure, ΔT, fluid density, insulation and corrosion explicitly.");
    } else {
      elements.push({ id: seg.id, startNode, endNode, fittingKind: physicalArc?"welding_elbow":physicalTaper?"reducer":"straight", physicalArc,physicalTaper, outerDiameterMm: memberOd, wallThicknessMm: memberWall, ...op,...(referenceCase?{pressurePa:0,deltaTempC:0}:{}) });
    }
  }
  const junctions:PipeStressJunctionSpec[]=[];
  for(const p of teeProjection.applied){
    const a=idx.get(p.centerNodeId),b=idx.get(p.branchCenterNodeId),reviewed=review?.teeByProjection?.[p.id];
    if(a===undefined||b===undefined||!reviewed||!reviewed.evidenceRef?.trim()||!validJunctionMatrix(reviewed.stiffness))add("TEE_JUNCTION_REVIEW","model",p.id,"Review exact source six-DOF local stiffness matrix and evidence; no inferred joint law.");
    else if(!referenceCase&&p.sourcePressurePa!==undefined&&p.sourcePressurePa!==0)add("TEE_PRESSURE","model",p.id,"Original source pressure is nonzero; junction pressure ownership remains HOLD.");
    else if(elements.some(e=>e.pressurePa!==0))add("TEE_PRESSURE","model",p.id,"Junction pressure ownership not qualified in a nonzero pressure case.");
    else junctions.push({id:p.id,startNode:a,endNode:b,axis:p.axis,planeNormal:p.planeNormal,...reviewed});
    if(a!==undefined&&b!==undefined){adjacency[a].push(b);adjacency[b].push(a);}
  }
  for(const id of Object.keys(review?.teeByProjection??{}))if(!teeProjection.applied.some(p=>p.id===id))add("TEE_JUNCTION_REVIEW","model",id,"Junction input is not bound to a selected exact source tee.");
  for(const p of outletProjection.applied){
    const h=idx.get(p.hostNodeId),r=idx.get(p.outletRootNodeId),s=idx.get(p.shellNodeId),v=review?.outletByProjection?.[p.id];
    if(h===undefined||r===undefined||s===undefined||!v||!v.evidenceRef?.trim()||v.masslessOffsetReviewed!==true||v.neckAnnulusReviewed!==true||!validJunctionMatrix(v.stiffness))add("OUTLET_JUNCTION_REVIEW","model",p.id,"Explicit source-reviewed massless kinematic offset, effective neck annulus and mass basis, six-DOF shell/neck junction and evidence required.");
    else if(!referenceCase&&p.sourcePressurePa!==undefined&&p.sourcePressurePa!==0)add("OUTLET_PRESSURE","model",p.id,"Original source pressure is nonzero; outlet pressure ownership remains HOLD.");
    else if(elements.some(e=>e.pressurePa!==0))add("OUTLET_PRESSURE","model",p.id,"Outlet pressure ownership not qualified in a nonzero pressure case.");
    else{
      rigidBodies.push({id:p.id+":offset",startNode:h,endNode:s,massKg:0,cogM:nodesM[h],zeroThermalStrainReviewed:true,evidenceRef:v.evidenceRef+" · source exact massless kinematic offset"});
      junctions.push({id:p.id+":joint",startNode:s,endNode:r,axis:p.axis,planeNormal:p.planeNormal,stiffness:v.stiffness,evidenceRef:v.evidenceRef});
    }
    if(h!==undefined&&r!==undefined&&s!==undefined){adjacency[h].push(s);adjacency[s].push(h,r);adjacency[r].push(s);degree[h]++;degree[s]+=2;degree[r]++;}
  }
  for(const id of Object.keys(review?.outletByProjection??{}))if(!outletProjection.applied.some(p=>p.id===id))add("OUTLET_JUNCTION_REVIEW","model",id,"Outlet law not bound to selected exact source projection.");
  const supportRecordIds: string[] = [], supports: NonlinearPipeSupportSpec[] = [];
  const originalSpringPreloadByRecord:Record<string,number>={};
  const originalOperatingBySegment=Object.fromEntries(Object.entries(review?.operatingBySegment??{}).map(([id,o])=>[id,{pressurePa:o.pressurePa,deltaTempC:o.deltaTempC}]));
  const recordIds = new Set<string>(), anchorIndices = new Set<number>();
  network.nodes.forEach((n, nodeIndex) => {
    if (!degree[nodeIndex]) add("ISOLATED_NODE", "node", n.id, "Node is outside the member graph. Review attachment/topology; do not auto-delete.");
    if (["elbow", "tee", "reducer", "valve", "psv", "flange", "sbc", "dead_leg"].includes(n.kind)&&!((n.kind==="valve"||n.kind==="flange")&&rigidBodies.some(b=>b.startNode===nodeIndex||b.endNode===nodeIndex))&&!(n.kind==="reducer"&&elements.some(e=>e.physicalTaper&&(e.startNode===nodeIndex||e.endNode===nodeIndex))))
      add("NODE_FITTING", "node", n.id, "Node-resident fitting requires physical representation and review.");
    if (["anchor", "guide"].includes(n.kind) && !(n.supports?.length)) add("SUPPORT_RECORD", "node", n.id, "Graphic support has no explicit restraint record.");
    for (const r of n.supports ?? []) {
      if (!r.id || recordIds.has(r.id)) add("SUPPORT_ID", "support", r.id, "Duplicate or missing restraint ID.");
      recordIds.add(r.id);
      supportRecordIds.push(r.id);
      if (r.hostSegmentId && !network.segments.some(s => (s.id === r.hostSegmentId || s.sourceBinding?.segmentId === r.hostSegmentId) && (s.startNodeId === n.id || s.endNodeId === n.id))) {
        add("SUPPORT_HOST", "support", r.id, "Support host/station not bound to a physical endpoint.");
      }
      const law = review?.supportsByRecord[r.id];
      if (!law || law.nodeIndex !== originalIndex.get(n.id) || !validReviewedLaw(r, law, network, n.id)) {
        add("SUPPORT_LAW", "support", r.id, "Review exact restraint family, direction, sign, gap, stiffness, friction and/or spring preload."); continue;
      }
      if(law.kind==="spring_hanger")originalSpringPreloadByRecord[r.id]=law.coldLoadN;
      supports.push({...structuredClone(law),nodeIndex,...(referenceCase?.formula==="W"&&law.kind==="spring_hanger"?{coldLoadN:0}:{})});
      if (law.kind === "anchor") anchorIndices.add(nodeIndex);
    }
  });
  for (const r of Object.keys(review?.supportsByRecord ?? {})) if (!recordIds.has(r)) add("EXTRA_SUPPORT", "support", r, "Reviewed support is not an actual source restraint.");
  for (const r of Object.keys(review?.operatingBySegment ?? {})) if (!segIds.has(r)) add("EXTRA_OPERATING", "segment", r, "Reviewed member not present in network.");
  const visited = new Set<number>();
  for (let i = 0; i < degree.length; i++) {
    if (visited.has(i) || !degree[i]) continue;
    const group = [i]; visited.add(i);
    for (let j = 0; j < group.length; j++) for (const n of adjacency[group[j]]) if (!visited.has(n)) { visited.add(n); group.push(n); }
    if (!allowRank&&!group.some(n => anchorIndices.has(n))) add("UNRESTRAINED_GROUP", "node", network.nodes[i].id, "Connected component has no reviewed anchor for bounded beam solve.");
  }
  if (network.nodes.length < 2 || network.segments.length < 1) add("EMPTY_MODEL", "model", network.id, "No physical model.");
  const distinctSourceMaterials = new Set(network.segments.filter(s=>!rigidSegs.has(s.id)).map(s=>{const e=network.structuralSource?.operatingEvidence[s.sourceBinding?.componentId??""];return e?.materialNumber!==undefined?String(e.materialNumber)+":"+String(e.materialId??""):e?.materialId;}).filter(Boolean));
  const distinctSourceTemperatures = new Set(network.segments.map(s=>network.structuralSource?.operatingEvidence[s.sourceBinding?.componentId??""]?.temperature1C).filter(v=>v!==undefined));
  for(const id of Object.keys(review?.rigidBySegment??{}))if(twoPorts.get(id)?.kind!=="rigid"||!rigidSegs.has(id))add("RIGID_REVIEW","segment",id,"Selected rigid body is not eligible for this exact source case.");
  for(const id of Object.keys(review?.taperBySegment??{}))if(!elements.some(e=>e.id===id&&e.physicalTaper))add("TAPER_REVIEW","segment",id,"Selected reducer is not eligible for this exact source case.");
  if(rigidBodies.length&&elements.some(e=>e.pressurePa!==0))add("RIGID_PRESSURE","model",network.id,"Pressure thrust ownership not qualified with rigid links.");
  if(!elements.length)add("EMPTY_ELASTIC_MODEL","model",network.id,"At least one flexible member required.");
  const materialMap=review?.materialBySegment;
  if((distinctSourceMaterials.size>1||distinctSourceTemperatures.size>1)&&!materialMap) add("MEMBER_MATERIAL_REVIEW","model",network.id,"Mixed source material or temperature requires per-member engineering material/allowable review.");
  if(materialMap){
    for(const s of network.segments.filter(s=>!rigidSegs.has(s.id))){const m=materialMap[s.id];if(!m||!positive(m.youngsModulusPa)||!nonnegative(m.poissonsRatio)||m.poissonsRatio>=.5||!positive(m.metalDensityKgM3)||!number(m.thermalAlphaPerK)||!positive(m.allowableScPa)||!positive(m.allowableShPa))add("MEMBER_MATERIAL_REVIEW","segment",s.id,"Explicit per-member E, ν, density, α, Sc and Sh required.");}
    for(const id of Object.keys(materialMap))if(!segIds.has(id)||rigidSegs.has(id))add("MEMBER_MATERIAL_REVIEW","segment",id,"Material review refers to absent projected member.");
  }
  const m = review?.material;
  if (!m || !positive(m.youngsModulusPa) || !number(m.poissonsRatio) || m.poissonsRatio < 0 || m.poissonsRatio >= 0.5 ||
      !positive(m.metalDensityKgM3) || !number(m.thermalAlphaPerK) || !positive(m.allowableScPa) || !positive(m.allowableShPa) ||
      !positive(m.cyclicFactorF) || typeof m.useLiberalAllowable !== "boolean") add("MATERIAL_REVIEW", "model", network.id, "Review uniform material, allowables, cyclic factor and liberal allowable basis explicitly.");
  for(const [id,v] of Object.entries(review?.reviewedMaterialBySegment??{})){
    const seg=network.segments.find(s=>s.id===id),ev=network.structuralSource?.operatingEvidence[seg?.sourceBinding?.componentId??""],m=materialMap?.[id];
    if(!referenceCase||!seg||rigidSegs.has(id)||!ev||!materialIdentityMatches(ev,v)||v.code!=="3"||v.sourceRevision!==MATERIAL_SOURCE_REVISION||!number(v.temperatureC)||!v.evidenceRef?.trim()||!m||!v.properties||!Object.keys(m).every(k=>m[k as keyof PipeStressMaterialSpec]===v.properties[k as keyof PipeStressMaterialSpec]))add("MEMBER_MATERIAL_RECEIPT","segment",id,"Source library receipt is stale, mismatched, or outside an explicitly named cold reference.");
  }
  if(exactNormal&&(!referenceCase||supports.some(q=>!["anchor","spring_hanger","normal_constraint","fixed_dof"].includes(q.kind))))add("EXACT_NORMAL_REFERENCE","model",network.id,"Exact normal reference requires named cold case and only explicit exact normal/zero-DOF, anchor or spring laws.");
  if(!exactNormal&&supports.some(q=>q.kind==="normal_constraint"||q.kind==="fixed_dof"))add("EXACT_NORMAL_REFERENCE","model",network.id,"Explicit exact normal reference profile required.");
  const spec = issues.length === 0 && m ? { name: network.name, reviewedSource: { networkId: network.id, nodeIds: network.nodes.map(n => n.id), supportRecordIds, excludedVisualMarkerIds: projection.excludedIds, reviewedArcProjectionIds:arcProjection.applied.map(p=>p.id),reviewedTeeProjectionIds:teeProjection.applied.map(p=>p.id),reviewedOutletProjectionIds:outletProjection.applied.map(p=>p.id),reviewedCiiIdentityProjectionIds:identityProjection.applied.map(p=>p.id),reviewedCiiSectionProjectionIds:identityProjection.appliedSections.map(p=>p.id),reviewedMaterialBySegment:review?.reviewedMaterialBySegment,excludedGraphicAnchorId:graphicFallbackId,...(referenceCase?{originalOperatingBySegment,originalSpringPreloadByRecord}:{}) }, referenceCase,supportStabilityProfile:allowRank?review?.supportStabilityProfile:undefined,nodesM, elements, rigidBodies,junctions, supports, occasionalForces: [], materialByElement:materialMap, ...m, numModes: 4 } : null;
  return { issues, spec, nodeIds: network.nodes.map(n => n.id), supportRecordIds };
}

function validJunctionMatrix(k:number[][]|undefined):boolean{
 if(!Array.isArray(k)||k.length!==6||!k.every(r=>Array.isArray(r)&&r.length===6&&r.every(number))||k.some((r,i)=>r[i]<0))return false;
 const d=k.map((r,i)=>Math.sqrt(r[i])||1),a=k.map((r,i)=>r.map((v,j)=>v/d[i]/d[j]));
 for(let i=0;i<6;i++)for(let j=0;j<6;j++)if(Math.abs(a[i][j]-a[j][i])>1e-10)return false;
 for(let i=0;i<6;i++){const p=a[i][i];if(p< -1e-10)return false;if(p<=1e-12){if(a[i].slice(i+1).some(v=>Math.abs(v)>1e-10))return false;continue;}for(let j=i+1;j<6;j++)for(let l=i+1;l<6;l++)a[j][l]-=a[j][i]*a[l][i]/p;}
 return true;
}
function validReviewedLaw(record: PipingSupportRecordSpec, law: NonlinearPipeSupportSpec, network:PipingNetworkSpec, nodeId:string): boolean {
  const f = record.family.toUpperCase().replace(/[_ -]/g, "");
  const axis = record.axis?.replace(/^[+-]/, "").toUpperCase();
  const sign = record.sign || record.axis?.match(/^[+-]/)?.[0];
  const aligned = (direction: Vec3) => !axis || ["X","Y","Z"].some((a,i) => a===axis && Math.abs(direction[i]) / Math.hypot(...direction) > 1-1e-8);
  const sameGap = (g: number) => record.gapMm === undefined || Math.abs(g*1000-record.gapMm)<1e-8;
  const raw=record.sourceAttrs??{}, mu=raw.frictionCoefficient;
  const approx=(v:number,x:unknown)=>typeof x!=="number"||Math.abs(v-x)<=1e-8*Math.max(1,Math.abs(x));
  const sameMu=(v:number)=>approx(v,mu);
  const sourceK=exactCiiStiffnessNm(raw),sameK=(k:number|undefined)=>positive(k)&&(sourceK!==undefined?Math.abs(k-sourceK)<=1e-10*Math.max(1,Math.abs(sourceK)):!number(raw.ciiRestraintCode));
  const cii=number(raw.ciiRestraintCode);
  const sourceDir=cii?sourceSupportPhysicalDirection(network,nodeId,record):null;
  const sourceDirectionOk=(d:Vec3,oneWay:boolean)=>{
    if(!cii)return true;
    if(!sourceDir)return false;
    const l=Math.hypot(...d),dot=d.reduce((s,v,i)=>s+v*sourceDir[i],0)/l;
    return oneWay?dot>1-1e-8:Math.abs(dot)>1-1e-8;
  };
  // A source axial/lateral restraint must be resolved against its exact bound physical host.
  const hostDirection=()=>{
    const host=network.segments.find(s=>(s.sourceBinding?.segmentId===record.hostSegmentId||s.id===record.hostSegmentId)&&(s.startNodeId===nodeId||s.endNodeId===nodeId));
    const a=network.nodes.find(n=>n.id===host?.startNodeId),b=network.nodes.find(n=>n.id===host?.endNodeId);
    if(!a||!b)return null; const d=b.positionM.map((v,i)=>v-a.positionM[i]) as Vec3;const length=Math.hypot(...d);
    return length>1e-9?d.map(v=>v/length) as Vec3:null;
  };
  const frame=String(raw.frame??"").toUpperCase(),direction=String(raw.direction??"").toUpperCase();
  const localDirectionOk=(d:Vec3)=>{
    if(frame!=="PIPE")return true;
    const host=hostDirection(); if(!host)return false;
    const len=Math.hypot(...d);if(len<1e-12)return false;
    const dot=d.reduce((v,x,i)=>v+x*host[i],0)/len;
    if(direction==="AXIAL")return Math.abs(dot)>1-1e-8;
    // Only a horizontal/skew nonvertical single lateral guide normal is mechanically represented here.
    if(direction==="LATERAL")return Math.abs(host[1])<1-1e-8 && Math.abs(dot)<1e-8 && Math.abs(d[1]/len)<1e-8;
    return false;
  };
  if (law.kind === "anchor") return f === "ANCHOR";
  if (law.kind==="fixed_dof")return f==="FIXEDDOF"&&number(raw.dof)&&raw.dof===law.dof&&Number.isInteger(law.dof)&&law.dof>=0&&law.dof<=5&&raw.value===0;
  if (law.kind==="normal_constraint")return f==="NORMALCONSTRAINT"&&vec(raw.normal)&&vec(law.direction)&&Math.hypot(...raw.normal.map((x,i)=>x-law.direction[i]))<1e-8&&Math.abs(Math.hypot(...law.direction)-1)<1e-8&&typeof raw.bilateral==="boolean"&&raw.bilateral===law.bilateral&&nonnegative(law.gapM)&&record.gapMm!==undefined&&sameGap(law.gapM)&&(!law.bilateral||law.gapM===0)&&nonnegative(raw.frictionCoefficient)&&nonnegative(law.frictionMu)&&approx(law.frictionMu,raw.frictionCoefficient)&&(law.frictionMu===0||raw.normalStiffnessNm===null)&&(raw.normalStiffnessNm===null?law.stiffnessNm===undefined:positive(raw.normalStiffnessNm)&&positive(law.stiffnessNm)&&approx(law.stiffnessNm,raw.normalStiffnessNm))&&(raw.bilinearYieldForceN===undefined?law.bilinear===undefined:!!law.bilinear&&law.bilinear.basis==="MONOTONIC_ELASTIC_BRANCH"&&nonnegative(raw.bilinearYieldForceN)&&nonnegative(raw.bilinearPostYieldStiffnessNm)&&law.bilinear.yieldForceN===raw.bilinearYieldForceN&&law.bilinear.postYieldStiffnessNm===raw.bilinearPostYieldStiffnessNm&&positive(law.stiffnessNm)&&law.frictionMu===0);

  if (law.kind === "rest_y") return f === "REST" && (!axis || axis === "Y") && sign !== "-" && sameGap(law.gapM) && raw.unilateral !== false && sameMu(law.frictionMu) && nonnegative(law.gapM) && nonnegative(law.frictionMu) && sameK(law.stiffnessNm);
  if (law.kind === "guide_gap") return (f==="GUIDE"||cii&&raw.unilateral===false&&["REST","RESTRAINT"].includes(f)) && (!sign||raw.unilateral===false) && sameGap(law.gapM) && vec(law.direction) && aligned(law.direction) && localDirectionOk(law.direction) && sourceDirectionOk(law.direction,false) && raw.unilateral!==true && sameMu(0) && Math.hypot(...law.direction)>0 && nonnegative(law.gapM) && sameK(law.stiffnessNm);
  if (law.kind === "limit_stop") return (["LINESTOP","LIMITSTOP"].includes(f)||cii&&f==="RESTRAINT") && (!sign||cii) && sameGap(law.posGapM) && vec(law.direction) && aligned(law.direction) && localDirectionOk(law.direction) && sourceDirectionOk(law.direction,raw.unilateral===true) && sameMu(0) && (raw.unilateral===false?law.negGapM!==undefined&&sameGap(law.negGapM):raw.unilateral===true?law.negGapM===undefined:true) && Math.hypot(...law.direction)>0 && nonnegative(law.posGapM) && (law.negGapM===undefined||nonnegative(law.negGapM)) && sameK(law.stiffnessNm);
  return ["SPRING", "SPRINGHANGER", "SPRINGCAN"].includes(f) && (!axis || axis==="Y") && sign !== "-" && nonnegative(law.coldLoadN) && nonnegative(law.springRateNm) && approx(law.coldLoadN,raw.coldLoadN) && approx(law.springRateNm/1000,raw.springRateNPerMm);
}
