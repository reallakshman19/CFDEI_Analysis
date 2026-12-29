import type {SurgeNetworkSpec,SurgeNetworkResult} from "@g3d/core-contracts";
/** Independent first-sample check, not a substitute for a converged steady-state hydraulic solve. */
export function initialSurgeAudit(spec:SurgeNetworkSpec,result:SurgeNetworkResult){
 const balance=spec.nodes.map(()=>0),p0=result.history[0]?.nodePressuresPa??[];
 const rows=spec.pipes.map(p=>{
  const a=spec.nodes[p.startNode].positionM,b=spec.nodes[p.endNode].positionM,length=p.lengthOverrideM??Math.hypot(...a.map((x,i)=>b[i]-x));
  const d=p.innerDiameterMm/1000,A=Math.PI*d*d/4,v=p.initialFlowM3s/A;
  balance[p.startNode]-=p.initialFlowM3s;balance[p.endNode]+=p.initialFlowM3s;
  const actualDrop=p0[p.startNode]-p0[p.endNode]-spec.fluidDensityKgM3*9.80665*(b[1]-a[1]);
  const expectedDrop=p.darcyFriction*length/d*spec.fluidDensityKgM3*v*Math.abs(v)/2;
  return {pipeId:p.id,actualHeadLossPa:actualDrop,expectedDarcyLossPa:expectedDrop,mismatchPa:actualDrop-expectedDrop};
 });
 const nodes=spec.nodes.map((n,i)=>({nodeId:n.id,kind:n.kind,netInitialFlowM3s:balance[i]}));
 return {method:"independent first sample hydrostatic and Darcy check",pipes:rows,nodes,maxJunctionFlowImbalanceM3s:Math.max(0,...nodes.filter(n=>n.kind==="junction"||n.kind==="dead_end").map(n=>Math.abs(n.netInitialFlowM3s))),maxPipePressureMismatchPa:Math.max(0,...rows.map(r=>Math.abs(r.mismatchPa)))};
}
