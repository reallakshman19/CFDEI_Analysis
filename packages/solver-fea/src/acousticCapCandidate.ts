import type { AcousticNetworkSpec, NonlinearPipeStressSpec, Vec3 } from "@g3d/core-contracts";
import { solveBranchedAcousticNetworkTs } from "./acousticNetworkTs";

// Explicit bounded witness only. A closed cap is a physical pressure boundary;
// an acoustic closed boundary alone does not prove that a real structural cap exists.
export interface AcousticPressurePhasorReceipt {
 sourceKey:string;
 frequencyHz:number;
 nodes:readonly { nodeId:string; peakPressureRealPa:number; peakPressureImagPa:number }[];
}
export interface ReviewedClosedCapBinding {nodeId:string;memberId:string;evidenceRef:string;physicalClosedCap:true;}
const finite=(n:number)=>Number.isFinite(n);
const dist=(a:Vec3,b:Vec3)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export function solveAcousticPhasorAtFrequencyTs(spec:AcousticNetworkSpec,frequencyHz:number):AcousticPressurePhasorReceipt {
 if(!finite(frequencyHz)||frequencyHz<=0||frequencyHz<spec.freqMinHz||frequencyHz>spec.freqMaxHz) throw Error("Frequency outside reviewed acoustic sweep");
 if(spec.nodes.length!==2||spec.pipes.length!==1||spec.orifices?.length||spec.nodes.some(n=>n.deadLeg||n.bottleVolumeM3)||new Set(spec.nodes.map(n=>n.id)).size!==2) throw Error("Bounded phasor candidate requires one explicit straight two-node tube");
 const pipe=spec.pipes[0];
 if(pipe.startNode===pipe.endNode||![0,1].includes(pipe.startNode)||![0,1].includes(pipe.endNode)||pipe.lengthOverrideM!==undefined||!finite(pipe.innerDiameterMm)||pipe.innerDiameterMm<5||!finite(pipe.dampingFactor??NaN)||(pipe.dampingFactor??0)<1e-4||!finite(spec.kinematicViscosityM2s??NaN)||(spec.kinematicViscosityM2s??-1)<0||!finite(spec.fluidDensityKgM3)||spec.fluidDensityKgM3<.1||!finite(spec.speedOfSoundMs)||spec.speedOfSoundMs<20||!finite(spec.linePressurePa)||spec.linePressurePa<1e4||dist(spec.nodes[0].positionM,spec.nodes[1].positionM)<=1e-3||spec.nodes.some(n=>n.positionM.some(v=>!finite(v)))||!spec.sources.length||spec.sources.some(q=>![0,1].includes(q.nodeIndex)||!finite(q.qReM3s)||!finite(q.qImM3s))) throw Error("Reviewed physical acoustic properties required; no implicit solver clamps");
 const holder:{nodes?:AcousticPressurePhasorReceipt["nodes"]}={};
 solveBranchedAcousticNetworkTs({...spec,freqMinHz:frequencyHz,freqMaxHz:frequencyHz,numFreqSteps:20,discreteFreqsHz:[frequencyHz]},(f,p)=>{
  if(f!==frequencyHz)return;
  holder.nodes=p.map((v,i)=>({nodeId:spec.nodes[i].id,peakPressureRealPa:v.re,peakPressureImagPa:v.im}));
 });
 const nodes=holder.nodes;
 if(!nodes||nodes.some(n=>!finite(n.peakPressureRealPa)||!finite(n.peakPressureImagPa))) throw Error("No finite coherent pressure phasor");
 return {sourceKey:JSON.stringify(spec),frequencyHz,nodes};
}
/** Maps only exact reviewed straight closed-cap identities and dimensions; returns phasor loads, never a static OCC case. */
export function deriveReviewedClosedCapHarmonicForces(spec:AcousticNetworkSpec,receipt:AcousticPressurePhasorReceipt,structural:Pick<NonlinearPipeStressSpec,"reviewedSource"|"nodesM"|"elements">,bindings:readonly ReviewedClosedCapBinding[]) {
 if(receipt.sourceKey!==JSON.stringify(spec)||!finite(receipt.frequencyHz)||receipt.frequencyHz<=0||receipt.frequencyHz<spec.freqMinHz||receipt.frequencyHz>spec.freqMaxHz) throw Error("Stale or invalid acoustic phasor receipt");
 const nids=structural.reviewedSource?.nodeIds;
 if(!nids||nids.length!==structural.nodesM.length||new Set(nids).size!==nids.length||!bindings.length||new Set(bindings.map(x=>x.nodeId)).size!==bindings.length) throw Error("Explicit unique reviewed structural node identities and cap bindings required");
 if(receipt.nodes.length!==spec.nodes.length||new Set(receipt.nodes.map(n=>n.nodeId)).size!==spec.nodes.length)throw Error("Pressure phasor identity mismatch");
 const loads=bindings.map(binding=>{
  const i=spec.nodes.findIndex(n=>n.id===binding.nodeId),idx=nids.indexOf(binding.nodeId),node=spec.nodes[i];
  if(i<0||idx<0||!binding.physicalClosedCap||!binding.evidenceRef.trim()||node.bcKind!=="closed"||node.deadLeg||node.bottleVolumeM3||dist(node.positionM,structural.nodesM[idx])>1e-8) throw Error("Cap source/position/physical closure not reviewed");
  const pipes=spec.pipes.filter(p=>p.startNode===i||p.endNode===i),p=pipes[0];
  if(pipes.length!==1||p.id!==binding.memberId||p.lengthOverrideM!==undefined||spec.orifices?.some(o=>o.startNode===i||o.endNode===i)) throw Error("Only an explicit straight terminal cap is supported");
  const other=spec.nodes[p.startNode===i?p.endNode:p.startNode];const otherIdx=nids.indexOf(other.id);
  const members=structural.elements.filter(e=>e.startNode===idx||e.endNode===idx),e=members[0];
  if(otherIdx<0||dist(other.positionM,structural.nodesM[otherIdx])>1e-8||members.length!==1||e.id!==p.id||e.fittingKind!=="straight"||e.physicalArc||e.physicalTaper||!([e.startNode,e.endNode].includes(otherIdx))||Math.abs(e.outerDiameterMm-2*e.wallThicknessMm-p.innerDiameterMm)>1e-6) throw Error("Exact straight member and bore mapping required");
  const d=dist(node.positionM,other.positionM);if(!finite(d)||d<=1e-8||!finite(p.innerDiameterMm)||p.innerDiameterMm<=0)throw Error("Invalid cap geometry");
  const axis=node.positionM.map((x,k)=>(x-other.positionM[k])/d) as Vec3;
  const v=receipt.nodes.find(n=>n.nodeId===node.id);if(!v||!finite(v.peakPressureRealPa)||!finite(v.peakPressureImagPa))throw Error("Missing finite cap pressure phasor");
  const area=Math.PI*(p.innerDiameterMm*.001)**2/4;
  return {nodeId:node.id,memberId:p.id,evidenceRef:binding.evidenceRef,structuralNodeIndex:idx,axis,areaM2:area,peakForceRealN:axis.map(x=>x*area*v.peakPressureRealPa) as Vec3,peakForceImagN:axis.map(x=>x*area*v.peakPressureImagPa) as Vec3};
 });
 return {disposition:"CAP_PHASOR_CANDIDATE_ONLY" as const,sourceKey:receipt.sourceKey,frequencyHz:receipt.frequencyHz,structuralNetworkId:structural.reviewedSource!.networkId,loads};
}
