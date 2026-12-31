import type { PipingNetworkSpec } from "./pipingContracts";
import type { EngineeringWorkspaceState } from "./projectCouplingContracts";
import type { NonlinearPipeStressSpec } from "./pipeStressContracts";

/** Compare complete engineering values. An ID or nominal span alone cannot identify a solve. */
export function modelInputs(net: PipingNetworkSpec): string {
  const { name, description, sourceXml, routeTemplates, massChanges, nodes, segments, ...rest } = net;
  return JSON.stringify({
    ...rest,
    nodes: nodes.map(({label, ...n}) => n),
    segments: segments.map(({label, sectionHistory, ...s}) => s),
  });
}

export function bindStress(net: PipingNetworkSpec, spec: NonlinearPipeStressSpec, state?: EngineeringWorkspaceState) {
  return {
    networkId: net.id, model: modelInputs(net), analysis: JSON.stringify(spec),
    material: JSON.stringify([state?.asmeMaterialId, state?.designTempC]),
    revision: state?.pipingRevision ?? 0,
  };
}

export function stressState(state?: EngineeringWorkspaceState) {
  const net = state?.pipingNetwork, spec = state?.pipeStressSpec, receipt = state?.stressBinding;
  if (!spec) return "none";
  if (!receipt) return spec.reviewedSource && !spec.referenceCase ? "unverified" : "separate";
  if (!net || receipt.networkId !== net.id || receipt.analysis !== JSON.stringify(spec)
    || receipt.material !== JSON.stringify([state?.asmeMaterialId, state?.designTempC])
    || receipt.model !== modelInputs(net)) return "historical";
  return "current";
}

export function networkLength(net: PipingNetworkSpec) {
  const points = new Map(net.nodes.map(n => [n.id, n.positionM]));
  return net.segments.reduce((sum,s) => {
    const a=points.get(s.startNodeId), b=points.get(s.endNodeId);
    return a && b ? sum + Math.hypot(...a.map((v,i)=>v-b[i])) : NaN;
  },0);
}

export function beamChordLength(spec: NonlinearPipeStressSpec) {
  return spec.elements.reduce((sum,e)=>{
    const a=spec.nodesM[e.startNode], b=spec.nodesM[e.endNode];
    return a && b ? sum+Math.hypot(...a.map((x,i)=>x-b[i])) : NaN;
  },0);
}
