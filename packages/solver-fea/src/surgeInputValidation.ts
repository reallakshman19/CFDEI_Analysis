import type { SurgeNetworkSpec,WaterHammerMocSpec } from "@g3d/core-contracts";
const positive=(v:number)=>Number.isFinite(v)&&v>0;
const nonnegative=(v:number)=>Number.isFinite(v)&&v>=0;
export const ATM_PA=101325;
const gauge=(v:number)=>Number.isFinite(v)&&v+ATM_PA>0;
export function validateWaterHammerInput(s:WaterHammerMocSpec):void{
  const vap=s.vaporPressurePa??2339;
  if(![s.pipeLengthM,s.innerDiameterMm,s.wallThicknessMm,s.pipeYoungsModulusPa,s.fluidDensityKgM3,s.fluidBulkModulusPa,s.simulationTimeS,vap].every(positive)||!nonnegative(s.initialVelocityMs)||!nonnegative(s.darcyFriction)||!nonnegative(s.valveClosureTimeS)||(s.waveSpeedOverrideMs!==undefined&&!positive(s.waveSpeedOverrideMs))||!Number.isFinite(s.reservoirPressurePa)||s.reservoirPressurePa+ATM_PA<=vap||!Number.isInteger(s.numReaches)||s.numReaches<8||s.numReaches>200)throw Error("Invalid water hammer geometry, fluid, gauge reservoir pressure, initial forward flow, closure, time or grid.");
}
export function validateSurgeInput(s:SurgeNetworkSpec):void{
 const n=s.nodes.length;
 const fail=(m:string):never=>{throw Error(m);};
 if(n<2||!s.pipes.length||![s.fluidDensityKgM3,s.fluidBulkModulusPa,s.pipeYoungsModulusPa,s.vaporPressurePa,s.simulationTimeS].every(positive)||!gauge(s.initialRefPressurePa)||s.initialRefPressurePa+ATM_PA<s.vaporPressurePa||!Number.isInteger(s.minReachesShortestPipe)||s.minReachesShortestPipe<2||s.minReachesShortestPipe>40)fail("Invalid surge fluid, gauge pressure, time or mesh input.");
 const ids=new Set<string>();const unique=(id:string)=>{if(!id.trim()||ids.has(id))fail(`Invalid or duplicate ID ${id}`);ids.add(id);};
 const index=(v:number)=>Number.isInteger(v)&&v>=0&&v<n;
 const graph:number[][]=Array.from({length:n},()=>[]);
 let reference=false;
 for(const node of s.nodes){
  unique(node.id);
  if(node.positionM.length!==3||!node.positionM.every(Number.isFinite)||!["junction","reservoir","valve","dead_end","pump_trip","surge_vessel","air_valve","relief_valve"].includes(node.kind))fail(`Invalid surge node ${node.id}`);
  if(node.kind==="reservoir"){
    reference=true;const p=node.reservoirPressurePa;
    if(p===undefined||!gauge(p)||p+ATM_PA<s.vaporPressurePa||!gauge(p+(node.reservoirStepPressurePa??0)))fail(`Invalid reservoir initial/step pressure ${node.id}`);
  }
  const {valve:v,pump:p,surgeVessel:sv,airValve:a,reliefValve:r}=node;
  if((node.kind==="valve")!==!!v||(node.kind==="pump_trip")!==!!p||(node.kind==="surge_vessel")!==!!sv||(node.kind==="air_valve")!==!!a||(node.kind==="relief_valve")!==!!r)fail(`Boundary ${node.id} missing or mismatches device data.`);
  if(v&&(!gauge(v.downstreamPressurePa)||!nonnegative(v.closeStartS)||!nonnegative(v.closeDurationS)||!positive(v.closureExponent??1)))fail(`Invalid timed valve ${node.id}`);
  if(p){reference=true;if(!gauge(p.suctionPressurePa)||![p.ratedHeadM,p.shutoffHeadM,p.ratedFlowM3s,p.ratedRpm,p.inertiaKgM2].every(positive)||p.shutoffHeadM<p.ratedHeadM||!nonnegative(p.tripTimeS))fail(`Invalid pump ${node.id}`);}
  if(sv&&(!positive(sv.initialGasVolumeM3)||!Number.isFinite(sv.polytropicExponent)||sv.polytropicExponent<1||sv.polytropicExponent>1.6||!nonnegative(sv.orificeLossCoeff)))fail(`Invalid vessel ${node.id}`);
  if(a&&(!positive(a.inflowOrificeMm)||!positive(a.outflowOrificeMm)||!positive(a.cd??.65)||(a.cd??.65)>1))fail(`Invalid air valve ${node.id}`);
  if(r&&(!gauge(r.setPressurePa)||!gauge(r.fullOpenPressurePa)||r.fullOpenPressurePa<=r.setPressurePa||!positive(r.fullOpenFlowM3s)))fail(`Invalid relief valve ${node.id}`);
 }
 if(!reference)fail("Surge network requires a physical reservoir or pump boundary.");
 ids.clear();
 for(const p of s.pipes){
  unique(p.id);const a=p.startNode,b=p.endNode;
  if(!index(a)||!index(b)||a===b||!positive(p.innerDiameterMm)||!positive(p.wallThicknessMm)||!nonnegative(p.darcyFriction)||!Number.isFinite(p.initialFlowM3s)||(p.waveSpeedOverrideMs!==undefined&&!positive(p.waveSpeedOverrideMs))||(p.lengthOverrideM!==undefined&&!positive(p.lengthOverrideM))||(p.checkValveSlamVelMs!==undefined&&!nonnegative(p.checkValveSlamVelMs)))fail(`Invalid surge pipe ${p.id}`);
  const l=Math.hypot(...s.nodes[a].positionM.map((x,k)=>x-s.nodes[b].positionM[k]));
  if(l<=1e-6||(p.lengthOverrideM!==undefined&&p.lengthOverrideM+1e-9<l))fail(`Invalid/coincident geometry or shorter-than-chord length ${p.id}`);
  graph[a].push(b);graph[b].push(a);
 }
 const seen=new Set([0]),q=[0];for(let i=0;i<q.length;i++)for(const j of graph[q[i]])if(!seen.has(j)){seen.add(j);q.push(j);}if(seen.size!==n)fail("Disconnected surge network.");
}
