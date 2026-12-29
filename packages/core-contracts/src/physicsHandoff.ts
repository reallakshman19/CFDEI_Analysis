import type { AcousticNetworkResult, AcousticNetworkSpec } from "./acousticNetworkContracts";
import type { Vec3 } from "./math3d";
import {mapPipeSourceRestraints} from "./pipeTransferRestraints";
import type {
  NonlinearPipeStressSpec,
  PipeFittingKind,
  PipeStressElementSpec,
} from "./pipeStressContracts";
import type {
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingScreeningReport,
} from "./pipingContracts";
import type { PhysicsCouplingLink, TeeSubmodelProjectState } from "./projectCouplingContracts";
import type { Iec60534AcousticSpec } from "./shellSubmodelContracts";
import type { SurgeNetworkResult, SurgeNetworkSpec } from "./surgeNetworkContracts";

function makeLinkId(kind: PhysicsCouplingLink["kind"]): string {
  return `cpl_${kind}_${Date.now().toString(36)}`;
}

function appendCouplingLink(
  prev: readonly PhysicsCouplingLink[] | undefined,
  link: PhysicsCouplingLink
): PhysicsCouplingLink[] {
  return [link, ...(prev ?? [])].slice(0, 20);
}

/**
 * Closed-Loop Handoff 1: EI AVIFF High-LOF Piping Discontinuity -> V2.1/V2.2 3D Tee Shell Sub-Model.
 * Extracts exact header OD/wall, branch OD/wall, reinforcing saddle thickness, upstream valve
 * pressure/flow/gas state, and exact propagated acoustic attenuation (dB) at the selected node.
 */
export function buildTeeSubmodelFromEiNode(
  network: PipingNetworkSpec,
  report: PipingScreeningReport,
  nodeId: string,
  prevLinks?: readonly PhysicsCouplingLink[]
): { teeSubmodel: TeeSubmodelProjectState; link: PhysicsCouplingLink; couplingLinks: PhysicsCouplingLink[] } {
  const node = network.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error(`Piping node "${nodeId}" not found in network.`);

  const incident = network.segments.filter(
    (s) => s.startNodeId === nodeId || s.endNodeId === nodeId
  );
  const sortedSegs = [...incident].sort((a,b)=>b.outerDiameterMm-a.outerDiameterMm);
  const headerSeg=sortedSegs[0];
  if(!headerSeg)throw Error("Tee handoff HELD: no source-connected header segment.");
  const headerOdMm=headerSeg.outerDiameterMm,headerWallMm=headerSeg.wallThicknessMm;
  const valid=(od:number,t:number)=>Number.isFinite(od)&&Number.isFinite(t)&&od>2*t&&t>0;
  if(!valid(headerOdMm,headerWallMm))throw Error("Tee handoff HELD: invalid source header dimensions.");
  const sameHeader=sortedSegs.filter(s=>s.outerDiameterMm===headerOdMm);
  if(sameHeader.some(s=>s.wallThicknessMm!==headerWallMm||s.operatingPressurePa!==headerSeg.operatingPressurePa))throw Error("Tee handoff HELD: header wall or operating pressure is ambiguous.");
  const rawBranchOd=node.branchOdMm??node.sbc?.branchOdMm;
  const branchSeg=sortedSegs.find(s=>s.outerDiameterMm<headerOdMm&&(!rawBranchOd||Math.abs(s.outerDiameterMm-rawBranchOd)<1e-6));
  if(rawBranchOd!==undefined&&branchSeg&&Math.abs(rawBranchOd-branchSeg.outerDiameterMm)>1e-6)throw Error("Tee handoff HELD: inconsistent source branch OD.");
  const branchOdMm=rawBranchOd??branchSeg?.outerDiameterMm,branchWallMm=node.sbc?.branchWallMm??branchSeg?.wallThicknessMm;
  if(branchOdMm===undefined||branchWallMm===undefined||!valid(branchOdMm,branchWallMm))throw Error("Tee handoff HELD: exact branch OD/wall is absent or invalid.");
  if(branchSeg&&Math.abs(branchWallMm-branchSeg.wallThicknessMm)>1e-6)throw Error("Tee handoff HELD: inconsistent source branch wall.");
  if((branchOdMm-branchWallMm)/2>=.84*(headerOdMm-headerWallMm)/2)throw Error("Tee handoff HELD: exact branch exceeds the qualified O-grid domain; geometry will not be resized.");
  if(node.weldType==="full_encirclement_saddle")throw Error("Tee handoff HELD: saddle pad thickness and dimensions must be explicitly supplied; no assumed pad.");
  if(!Number.isFinite(headerSeg.operatingPressurePa)||headerSeg.operatingPressurePa<0)throw Error("Tee handoff HELD: source operating pressure missing.");
  const padThicknessMm=0,padOuterRadiusMm=0;
  // Directed predecessors: never select an unrelated acoustic source.
  const upstream=new Set([nodeId]);for(let changed=true;changed;){changed=false;for(const seg of network.segments)if(upstream.has(seg.endNodeId)&&!upstream.has(seg.startNodeId)){upstream.add(seg.startNodeId);changed=true;}}
  const sourceNodes=network.nodes.filter(n=>upstream.has(n.id)&&n.acousticSource);
  const sourceNode=sourceNodes.length===1?sourceNodes[0]:undefined;
  const nodeRes=report.nodeResults[nodeId],srcRes=sourceNode?report.nodeResults[sourceNode.id]:undefined;
  const pwlLocal=Number.isFinite(nodeRes?.aivPwlDb)?nodeRes.aivPwlDb:undefined;
  const upstreamAttenDb=pwlLocal!==undefined&&Number.isFinite(srcRes?.aivPwlDb)?srcRes!.aivPwlDb-pwlLocal:undefined;
  const warnings=["Local shell domain lengths and mesh density are modelling choices, not extracted pipe lengths.","Tee/acoustic/fatigue results are screening; source geometry and design authority are distinct."];
  if(!sourceNode||upstreamAttenDb===undefined||upstreamAttenDb<0)warnings.push("Acoustic handoff HELD: unique directed source and nonnegative measured propagation are not established.");
  const a=sourceNode?.acousticSource;
  const acoustic:Iec60534AcousticSpec|undefined=a&&upstreamAttenDb!==undefined&&upstreamAttenDb>=0?{
    p1Pa:a.p1Pa,p2Pa:a.p2Pa,massFlowKgS:a.massFlowKgS,tempK:a.tempK,molecularWeight:a.molecularWeight,gamma:a.gamma,flFactor:a.flFactor,
    pipeIdMm:headerOdMm-2*headerWallMm,upstreamAttenuationDb:upstreamAttenDb
  }:undefined;
  if(acoustic&&(acoustic.gamma===undefined||acoustic.flFactor===undefined))warnings.push("Missing gas ratio or valve recovery factor requires explicit screening assumption; no source value invented.");
  const teeSubmodel: TeeSubmodelProjectState = {
    mesh: {
      headerOdMm,
      headerWallMm,
      headerLengthM: Number(Math.max(1.2, (headerOdMm * 0.001) * 3.5).toFixed(2)),
      branchOdMm,
      branchWallMm,
      branchLengthM: Number(Math.max(0.35, (branchOdMm * 0.001) * 2.8).toFixed(2)),
      padThicknessMm,
      padOuterRadiusMm,
      nCirc: 24,
      nRings: 6,
      nBack: 8,
      nEnd: 4,
      nBranch: 6,
    },
    acoustic,
    internalPressurePa: headerSeg.operatingPressurePa,
    transferWarnings:warnings,
    sourcePipingNodeId: nodeId,
    sourceLabel: `${network.name} · ${node.label}`,
    propagatedPwlDb: pwlLocal,
  };

  const link: PhysicsCouplingLink = {
    id: makeLinkId("ei_to_tee_aiv"),
    kind: "ei_to_tee_aiv",
    timestampIso: new Date().toISOString(),
    sourceLabel: `${node.label} (EI LOF ${nodeRes?.governingLof.toFixed(2) ?? "—"})`,
    targetWorkspace: "tee_submodel",
    summary: `Draft exact ${headerOdMm}x${branchOdMm} mm 3D MITC4 Tee; acoustic ${acoustic?"source mapped, screening only":"HELD"}; review model assumptions`,
    transferredPeakValue: pwlLocal===undefined?undefined:`${pwlLocal.toFixed(1)} dB`,
  };

  return { teeSubmodel, link, couplingLinks: appendCouplingLink(prevLinks, link) };
}

function mapWeldToFitting(nodeA: PipingNodeSpec, nodeB: PipingNodeSpec): PipeFittingKind {
  for (const n of [nodeA, nodeB]) {
    if (n.kind === "elbow") return "welding_elbow";
    if (n.kind === "tee" || n.kind === "dead_leg" || n.kind === "sbc") {
      if (n.weldType === "forged_tee") return "forged_tee";
      if (n.weldType === "weldolet") return "weldolet";
      if (n.weldType === "full_encirclement_saddle") return "reinforced_tee";
      return "unreinforced_tee";
    }
  }
  return "straight";
}

/**
 * Closed-Loop Handoff 2: 3D EI AVIFF Piping Isometric -> V1.3 Nonlinear 3D Pipe Stress (ASME B31.3).
 * Converts all 3D nodes, pipe segments, fittings, anchors, guides, and resting shoes into a
 * ready-to-solve NonlinearPipeStressSpec with default thermal operating ΔT.
 */
export function buildPipeStressFromEiNetwork(
  network: PipingNetworkSpec,
  deltaTempC?:number,
  prevLinks?: readonly PhysicsCouplingLink[]
): { pipeStressSpec: NonlinearPipeStressSpec; link: PhysicsCouplingLink; couplingLinks: PhysicsCouplingLink[] } {
  const idToIdx = new Map<string, number>();
  const used=new Set(network.segments.flatMap(s=>[s.startNodeId,s.endNodeId]));
  const isolatedNodeIds=network.nodes.filter(n=>!used.has(n.id)).map(n=>n.id);
  const connected=network.nodes.filter(n=>used.has(n.id));
  const nodesM: Vec3[] = connected.map((n, idx) => {
    if(idToIdx.has(n.id)||n.positionM.some(v=>!Number.isFinite(v)))throw Error("Pipe stress handoff HELD: duplicate node or invalid source coordinates.");
    idToIdx.set(n.id, idx);
    return [...n.positionM] as Vec3;
  });
  const warnings=["Geometry and identifiers transferred as an editable draft. Review pressure basis, corrosion, actual temperatures, material/allowable values, component and support mapping before screening.","Elastic material properties and allowables remain provisional. Explicit source temperatures, density, corrosion and insulation are retained; missing numeric fields are review values, not source-qualified design inputs.","Declared tee branch sections retained separately; visual elbow corners and other unsupported fittings are straight beam screening idealizations pending explicit review. No valve, elbow, tee or unspecified node is an automatic structural support."];
  const sourceLengths=new Map<string,number>(),sourceWeights=new Map<string,number>();
  for(const seg of network.segments){
    if(seg.sourceRigidOffset||!seg.structuralSource)continue;
    const q=seg.structuralSource,a=idToIdx.get(seg.startNodeId),b=idToIdx.get(seg.endNodeId);
    if(a===undefined||b===undefined)continue;
    const len=Math.hypot(...nodesM[a].map((v,i)=>v-nodesM[b][i]));
    sourceLengths.set(q.sourceComponentId,(sourceLengths.get(q.sourceComponentId)??0)+len);
    if(q.componentDryMassKg!==undefined){
      const prev=sourceWeights.get(q.sourceComponentId);
      if(prev!==undefined&&prev!==q.componentDryMassKg)throw Error("Conflicting source component dry mass.");
      sourceWeights.set(q.sourceComponentId,q.componentDryMassKg);
    }
  }
  const ids=new Set<string>(),elements:PipeStressElementSpec[]=[],rigidLinks:NonNullable<NonlinearPipeStressSpec["rigidLinks"]>=[];
  for(const seg of network.segments){
    const sn=idToIdx.get(seg.startNodeId),en=idToIdx.get(seg.endNodeId);
    if(sn===undefined||en===undefined||sn===en||ids.has(seg.id)||!Number.isFinite(seg.outerDiameterMm)||!Number.isFinite(seg.wallThicknessMm)||seg.outerDiameterMm<=2*seg.wallThicknessMm||seg.wallThicknessMm<=0)throw Error("Pipe stress handoff HELD: invalid segment geometry, endpoint or duplicate source ID.");
    ids.add(seg.id);
    if(seg.sourceRigidOffset){rigidLinks.push({id:seg.id,masterNode:sn,slaveNode:en});continue;}
    // Only a source-identified tee branch leg receives branch flexibility. Adjacent
    // straight runs and visual-corner elbow projections retain their beam geometry.
    const cg=seg.componentGraphic,branch=seg.componentClass==="TEE"&&cg?.sourcePortRole==="BP"&&cg.branchOdMm!==undefined&&cg.branchWallMm!==undefined&&cg.headerOdMm!==undefined&&cg.headerWallMm!==undefined;
    const fittingKind=branch?mapWeldToFitting(connected[sn],connected[en]):"straight";
    if(branch&&fittingKind==="unreinforced_tee")warnings.push(`${seg.id}: unreinforced tee screening class; source weld/reinforcement geometry must be verified.`);
    const q=seg.structuralSource,len=Math.hypot(...nodesM[sn].map((v,i)=>v-nodesM[en][i]));
    const temperature=q?.installedTempC!==undefined&&q.operatingTempC!==undefined?q.operatingTempC-q.installedTempC:undefined;
    const ti=q?.insulationThicknessMm,di=q?.insulationDensityKgM3,ro=seg.outerDiameterMm*.0005;
    const insulationMassKgM=ti!==undefined&&di!==undefined?di*Math.PI*((ro+ti*.001)**2-ro**2):undefined;
    const sourceMass=q&&sourceWeights.get(q.sourceComponentId),sourceLen=q&&sourceLengths.get(q.sourceComponentId);
    const componentDryMassKg=sourceMass!==undefined&&sourceLen&&sourceLen>0?sourceMass*len/sourceLen:undefined;
    const corrosionAllowanceMm=q?.corrosionAllowanceMm;
    if(q&&temperature===undefined)warnings.push(`${seg.id}: source temperature pair absent; explicit review required.`);
    if(q&&corrosionAllowanceMm!==undefined&&corrosionAllowanceMm>=seg.wallThicknessMm)throw Error(`Source corrosion allowance invalid for ${seg.id}.`);
    if(q&&seg.componentClass!=="PIPE"&&componentDryMassKg===undefined)warnings.push(`${seg.id}: actual fitting dry mass absent; tube-equivalent mass is provisional.`);
    elements.push({id:seg.id,startNode:sn,endNode:en,outerDiameterMm:seg.outerDiameterMm,wallThicknessMm:seg.wallThicknessMm,fittingKind,pressurePa:seg.operatingPressurePa,deltaTempC:deltaTempC??temperature??0,fluidDensityKgM3:seg.fluidDensityKgM3,...(q?{sourceComponentId:q.sourceComponentId,metalDensityKgM3:q.metalDensityKgM3,corrosionAllowanceMm,insulationMassKgM,componentDryMassKg}:{}),...(branch?{branchOdMm:cg.branchOdMm,branchWallMm:cg.branchWallMm,fittingHeaderOdMm:cg.headerOdMm,fittingHeaderWallMm:cg.headerWallMm}:{})});
  }
  if(elements.some(e=>e.componentDryMassKg!==undefined))warnings.push("Source UXML WEIGHT in kg is interpreted as catalog dry mass and replaces tube metal mass once per component and is distributed by projected span length; fluid/insulation and inertia remain geometry-based screening approximations.");
  const transfer=mapPipeSourceRestraints(network,idToIdx),supports=transfer.supports;
  warnings.push(...transfer.warnings);
  if(isolatedNodeIds.length)warnings.push(`Excluded ${isolatedNodeIds.length} isolated source nodes from the analysis DOFs; source IDs retained for review.`);
  if(!supports.some(s=>s.kind==="anchor"))warnings.push("No verified structural anchor; supply real restraints, not an invented anchor.");
  const pipeStressSpec: NonlinearPipeStressSpec = {
    name: `${network.name} (EI geometry draft)`,
    sourceBasis:{networkId:network.id,segmentIds:[...ids],warnings,reviewed:false,restraints:transfer.audit,isolatedNodeIds},rigidLinks,
    nodesM,
    elements,
    supports,
    occasionalForces: [],
    youngsModulusPa: 200e9,
    poissonsRatio: 0.3,
    metalDensityKgM3: 7850,
    thermalAlphaPerK: 12e-6,
    allowableScPa: 138e6,
    allowableShPa: 138e6,
    cyclicFactorF: 1.0,
    useLiberalAllowable: true,
    numModes: 4,
  };

  const link: PhysicsCouplingLink = {
    id: makeLinkId("ei_to_pipe_stress"),
    kind: "ei_to_pipe_stress",
    timestampIso: new Date().toISOString(),
    sourceLabel: `EI Piping "${network.name}"`,
    targetWorkspace: "pipe_stress",
    summary: `Editable geometry draft: ${nodesM.length} nodes, ${elements.length} source segments; ${transfer.audit.length} source restraint records, ${supports.length} mapped supports, ${rigidLinks.length} source rigid offsets; review required.`,
    transferredPeakValue: `${elements.length} pipes`,
  };

  return { pipeStressSpec, link, couplingLinks: appendCouplingLink(prevLinks, link) };
}

/**
 * Legacy envelope handover is intentionally held. Independent phase extrema are
 * not simultaneous external loads; acoustic reach pressure differences are not fitting forces.
 * Preserve the editable structural model and export diagnostic phasors for explicit review.
 */
export function applyAcousticForcesToPipeStress(
  _basePipeStress:NonlinearPipeStressSpec|undefined,_acousticSpec:AcousticNetworkSpec,_acousticResult:AcousticNetworkResult,
  _prevLinks?:readonly PhysicsCouplingLink[]
): {pipeStressSpec:NonlinearPipeStressSpec;link:PhysicsCouplingLink;couplingLinks:PhysicsCouplingLink[]} {
  throw Error("Acoustic structural transfer HELD: common-frequency physical fitting force and explicit model mapping not established.");
}
/** Pressure-traction histories are downloadable; asynchronous envelopes cannot define an OCC load. */
export function applySurgeThrustsToPipeStress(
  _basePipeStress:NonlinearPipeStressSpec|undefined,_surgeSpec:SurgeNetworkSpec,_surgeResult:SurgeNetworkResult,
  _prevLinks?:readonly PhysicsCouplingLink[]
): {pipeStressSpec:NonlinearPipeStressSpec;link:PhysicsCouplingLink;couplingLinks:PhysicsCouplingLink[]} {
  throw Error("Surge structural transfer HELD: simultaneous signed physical fitting loads and explicit model mapping not established.");
}
