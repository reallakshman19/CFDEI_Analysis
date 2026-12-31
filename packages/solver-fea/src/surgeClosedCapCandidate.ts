import type {NonlinearPipeStressSpec,SurgeNetworkSpec,SurgeNetworkResult,Vec3,SurgePressureHistoryReceipt,SurgeClosedCapReview,SurgeCapHistory} from "@g3d/core-contracts";
import {solveBranchedSurgeNetworkTs} from "./surgeNetworkClient";
export type {SurgePressureHistoryReceipt,SurgeClosedCapReview} from "@g3d/core-contracts";
const dist=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export function createSurgePressureHistoryReceipt(spec:SurgeNetworkSpec,result:SurgeNetworkResult,runtime:SurgePressureHistoryReceipt["runtime"]):SurgePressureHistoryReceipt{return {sourceKey:JSON.stringify(spec),runtime,result:structuredClone(result)};}
export function solveSurgePressureHistoryTs(spec:SurgeNetworkSpec){return createSurgePressureHistoryReceipt(spec,solveBranchedSurgeNetworkTs(spec),"TypeScript");}
/** Bounded intact-liquid, no-flow initial condition, single straight reservoir to physical blind cap.
 * Outputs incremental pressure thrust (subtract t=0 gauge pressure), every actual MOC time step.
 * No open-ended pressure loads, no synthetic momentum at a bend, no independent peak combination. */
export function deriveClosedCapSurgeHistory(spec:SurgeNetworkSpec,receipt:SurgePressureHistoryReceipt,structural:Pick<NonlinearPipeStressSpec,"reviewedSource"|"nodesM"|"elements">,binding:SurgeClosedCapReview):SurgeCapHistory{
 if(receipt.sourceKey!==JSON.stringify(spec))throw Error("Stale hydraulic source receipt");
 if(spec.nodes.length!==2||spec.pipes.length!==1||spec.enableDvcm||receipt.result.cavitationOccurred||!Number.isFinite(receipt.result.minPressurePa)||receipt.result.minPressurePa+101325<=spec.vaporPressurePa||!binding.physicalClosedCap||!binding.evidenceRef.trim())throw Error("Intact-liquid single reservoir/physical blind cap witness only");
 const cap=spec.nodes.findIndex(n=>n.id===binding.nodeId),pipe=spec.pipes[0],other=1-cap;
 if(cap<0||spec.nodes[cap].kind!=="dead_end"||spec.nodes[other].kind!=="reservoir"||pipe.id!==binding.memberId||pipe.startNode!==other||pipe.endNode!==cap||pipe.initialFlowM3s!==0||pipe.darcyFriction!==0||pipe.lengthOverrideM!==undefined||pipe.hasCheckValve||spec.nodes[0].positionM[1]!==spec.nodes[1].positionM[1])throw Error("Explicit horizontal no-flow initial reservoir-to-cap straight line required");
 const nids=structural.reviewedSource?.nodeIds;
 if(!nids||nids.length!==structural.nodesM.length||new Set(nids).size!==nids.length||structural.nodesM.length!==2||structural.elements.length!==1)throw Error("Reviewed unique structural node and member mapping required");
 const indices=spec.nodes.map(n=>nids.indexOf(n.id));
 if(indices.some((i,j)=>i<0||dist(structural.nodesM[i],spec.nodes[j].positionM)>1e-8))throw Error("Exact source/structural node coordinates required");
 const e=structural.elements[0];if(e.id!==pipe.id||e.fittingKind!=="straight"||e.physicalArc||e.physicalTaper||!([e.startNode,e.endNode].includes(indices[0])&&[e.startNode,e.endNode].includes(indices[1]))||Math.abs(e.outerDiameterMm-2*e.wallThicknessMm-pipe.innerDiameterMm)>1e-6||Math.abs(e.wallThicknessMm-pipe.wallThicknessMm)>1e-6||Math.abs(e.fluidDensityKgM3-spec.fluidDensityKgM3)>1e-9)throw Error("Exact member, bore, wall and fluid density required");
 const r=receipt.result;
 if(!Number.isFinite(r.dtS)||r.dtS<=0||r.totalSteps<1||r.history.length!==r.totalSteps+1||r.nodeEnvelopes.length!==2||r.nodeEnvelopes.some((n,i)=>n.nodeId!==spec.nodes[i].id)||r.reachEnvelopes[0]?.pipeId!==pipe.id)throw Error("Full, non-decimated, identity-matched hydraulic history required");
 const length=dist(spec.nodes[cap].positionM,spec.nodes[other].positionM);if(!Number.isFinite(length)||length<1||!Number.isFinite(pipe.innerDiameterMm)||pipe.innerDiameterMm<=0)throw Error("Invalid cap geometry");
 const axis=spec.nodes[cap].positionM.map((v,i)=>(v-spec.nodes[other].positionM[i])/length) as Vec3,A=Math.PI*(pipe.innerDiameterMm*.001)**2/4;
 const p0=r.history[0].nodePressuresPa[cap];if(!Number.isFinite(p0)||Math.abs(p0-(spec.nodes[other].reservoirPressurePa??spec.initialRefPressurePa))>1e-4)throw Error("Initial pressure reference mismatch");
 const history=r.history.map((s,i)=>{if(!Number.isFinite(s.timeS)||Math.abs(s.timeS-i*r.dtS)>1e-9||s.nodePressuresPa.length!==2||!s.nodePressuresPa.every(Number.isFinite)||s.totalVaporCavityLiters>1e-8)throw Error("Non-synchronous or cavitated sample");const deltaPressurePa=s.nodePressuresPa[cap]-p0;return {timeS:s.timeS,capGaugePa:s.nodePressuresPa[cap],deltaPressurePa,forceN:axis.map(v=>v*deltaPressurePa*A) as Vec3};});
 return {disposition:"PRESSURE_ONLY_TRANSIENT_CAP_CANDIDATE" as const,sourceKey:receipt.sourceKey,runtime:receipt.runtime,structuralNetworkId:structural.reviewedSource!.networkId,nodeId:binding.nodeId,memberId:binding.memberId,nodeIndex:indices[cap],evidenceRef:binding.evidenceRef,axis,dtS:r.dtS,initialGaugePa:p0,areaM2:A,history,limitations:["intact liquid and initially zero flow only","pressure increment at physical blind cap; no bend momentum/FSI","no transfer to static OCC, no structural transient response yet"]};
}
