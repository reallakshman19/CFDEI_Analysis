import type {CoherentSurgeInput,CoherentSurgeReceipt,PipeStressPort} from "@g3d/core-contracts";
import {frozenBeam,type SourceTube} from "./fitFipBenchmarks";
export const SURGE_ID="CA-EI06-COHERENT-SURGE-CAP";
export const SURGE_MESHES=[16,32,64] as const;
export const SURGE_STEPS=[100000,-100000] as const;
const L=8,D=.20274,OD=.2191,E=200e9,rho=7850,A=Math.PI*(OD**2-D**2)/4,capArea=Math.PI*D**2/4,dt=.0004;
export const surgeTube:SourceTube={lengthM:L,outerDiameterM:OD,innerDiameterM:D,kind:"SPAN",description:"Exact 8 m reservoir-to-blind-cap straight tube, anchor at reservoir, free terminal. Geometry preview, not a welded cap mesh."};
export function surgeSpec(step:number,mesh:number){
 if(!SURGE_STEPS.some(v=>v===step)||!SURGE_MESHES.some(v=>v===mesh))throw Error("Unregistered surge case");
 const model=frozenBeam();
 const input:CoherentSurgeInput={source:{fluidDensityKgM3:1000,fluidBulkModulusPa:2.15e9,pipeYoungsModulusPa:E,vaporPressurePa:2339,initialRefPressurePa:1e6,simulationTimeS:.028,minReachesShortestPipe:20,enableDvcm:false,nodes:[{id:"fixed",positionM:[0,0,0],kind:"reservoir",reservoirPressurePa:1e6,reservoirStepPressurePa:step},{id:"free",positionM:[8,0,0],kind:"dead_end"}],pipes:[{id:"m",startNode:0,endNode:1,innerDiameterMm:202.74,wallThicknessMm:8.18,initialFlowM3s:0,darcyFriction:0,waveSpeedOverrideMs:1000}]},binding:{nodeId:"free",memberId:"m",physicalClosedCap:true,evidenceRef:"CA-EI06 synthetic physically closed terminal"},settings:{meshElements:mesh,substepsPerHydraulicStep:20,massModel:"AXIAL_METAL_ONLY_NO_FSI"}};
 return {model,input};
}
/** Independent characteristic reflection: boundary step first imposed at grid step 1.
 * Closed cap reflects pressure positively; reservoir reflects incremental wave negatively.
 * Travel 20 reaches each way; the first cap pulse spans samples 21..60 inclusive. */
export function surgeReference(step:number){
 const pressure=Array.from({length:71},(_,i)=>i>=21&&i<61?2*step:0);
 const forces=pressure.map(p=>p*capArea),tip=new Float64Array(71),mass=rho*A*L/2;
 // Exact modal integration for piecewise-linear loading at the MOC sample times.
 for(let mode=0;mode<512;mode++){
  const w=(mode+.5)*Math.PI/L*Math.sqrt(E/rho),c=Math.cos(w*dt),s=Math.sin(w*dt);let q=0,v=0;
  for(let i=1;i<forces.length;i++){const f=forces[i-1]/mass,sl=(forces[i]-forces[i-1])/(dt*mass),next=q*c+v*s/w+f*(1-c)/w**2+sl*(dt-s/w)/w**2;v=-q*w*s+v*c+f*s/w+sl*(1-c)/w**2;q=next;tip[i]+=q;}
 }
 return {dt,pressure,forces,tip:Array.from(tip),capArea};
}
export function compareSurge(step:number,mesh:number,receipt:CoherentSurgeReceipt){
 const {model,input}=surgeSpec(step,mesh),{source,sourcePressure,cap,result}=receipt,ref=surgeReference(step);
 const identity=JSON.stringify(source)===JSON.stringify(input.source)&&sourcePressure.sourceKey===JSON.stringify(input.source)&&cap.sourceKey===sourcePressure.sourceKey&&cap.runtime==="Rust WASM"&&sourcePressure.runtime==="Rust WASM"&&!sourcePressure.result.cavitationOccurred&&cap.structuralNetworkId===model.reviewedSource!.networkId&&cap.nodeId==="free"&&cap.memberId==="m"&&cap.nodeIndex===1&&JSON.stringify(cap.axis)==="[1,0,0]"&&result.sourceNetworkId===model.reviewedSource!.networkId&&result.nodeId==="free"&&result.memberId==="m"&&result.method==="LINEAR_AXIAL_BAR_FE_NEWMARK_CANDIDATE"&&result.disposition==="BOUNDED_AXIAL_TRANSIENT_ONLY"&&JSON.stringify(result.settings)===JSON.stringify(input.settings);
 if(!identity||Math.abs(cap.areaM2-capArea)>1e-12||Math.abs(cap.dtS-dt)>1e-10||Math.abs(result.hydraulicDtS-dt)>1e-10||cap.history.length!==71||sourcePressure.result.history.length!==71||result.history.length!==71)throw Error("Exact source, mapping, runtime or time-grid mismatch");
 let pressureErrorPa=0,forceErrorN=0,squared=0,norm=0;
 for(let i=0;i<71;i++){
  const h=cap.history[i],p=sourcePressure.result.history[i],u=result.history[i],expected=ref.pressure[i],f=ref.forces[i];
  if(![h.timeS,p.timeS,u.timeS,h.deltaPressurePa,h.capGaugePa,p.nodePressuresPa[1],...h.forceN,u.forceN,u.tipAxialM,...u.tipDisplacementM].every(Number.isFinite)||[h.timeS,p.timeS,u.timeS].some(t=>Math.abs(t-i*dt)>1e-9))throw Error("Invalid synchronous history");
  pressureErrorPa=Math.max(pressureErrorPa,Math.abs(h.deltaPressurePa-expected),Math.abs(h.capGaugePa-1e6-expected),Math.abs(p.nodePressuresPa[1]-1e6-expected));
  forceErrorN=Math.max(forceErrorN,Math.abs(h.forceN[0]-f),Math.abs(h.forceN[1]),Math.abs(h.forceN[2]),Math.abs(u.forceN-f));
  squared+=(u.tipAxialM-ref.tip[i])**2;norm+=ref.tip[i]**2;
  if(Math.hypot(u.tipDisplacementM[0]-u.tipAxialM,u.tipDisplacementM[1],u.tipDisplacementM[2])>1e-10)throw Error("Signed displacement mapping mismatch");
 }
 const rmsPct=100*Math.sqrt(squared/norm),peak=Math.max(...ref.tip.map(Math.abs)),actualPeak=Math.max(...result.history.map(h=>Math.abs(h.tipAxialM))),peakPct=100*Math.abs(actualPeak-peak)/peak;
 const residual=result.maxRelativeResidual;
 return {step,mesh,pressureErrorPa,forceErrorN,rmsPct,peakPct,residual,passed:[rmsPct,peakPct,residual].every(Number.isFinite)&&pressureErrorPa<.001&&forceErrorN<.001&&rmsPct<5&&peakPct<5&&residual>=0&&residual<1e-8,reference:ref,model,input,receipt};
}
export async function runSurgeBenchmark(beam:PipeStressPort,step:number,mesh:number){
 if(!beam.solveCoherentSurgeCandidate)throw Error("Coherent surge runtime unavailable");
 const {model,input}=surgeSpec(step,mesh);
 return compareSurge(step,mesh,await beam.solveCoherentSurgeCandidate(model,input));
}
