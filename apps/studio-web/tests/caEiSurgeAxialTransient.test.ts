import {describe,it,expect} from "vitest";
import type {NonlinearPipeStressSpec,SurgeNetworkSpec,Vec3} from "@g3d/core-contracts";
import {solveSurgePressureHistoryTs,deriveClosedCapSurgeHistory,solveSurgeAxialTransientCandidate} from "@g3d/solver-fea";
const L=8,E=200e9,rho=7850,ro=.2191/2,ri=ro-.00818,A=Math.PI*(ro**2-ri**2);
function model(pressureStep:number,axis:Vec3=[1,0,0]){
 const end=axis.map(x=>x*L) as Vec3;
 const spec:NonlinearPipeStressSpec={nodesM:[[0,0,0],end],elements:[{id:"tube",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:0,fluidDensityKgM3:1000,insulationMassKgM:0}],supports:[{kind:"anchor",nodeIndex:0}],reviewedSource:{networkId:"source",nodeIds:["start","cap"],supportRecordIds:["anchor"]},youngsModulusPa:E,poissonsRatio:.3,metalDensityKgM3:rho,thermalAlphaPerK:0,allowableScPa:138e6,allowableShPa:138e6};
 const source:SurgeNetworkSpec={fluidDensityKgM3:1000,fluidBulkModulusPa:2.15e9,pipeYoungsModulusPa:E,vaporPressurePa:2339,initialRefPressurePa:1e6,simulationTimeS:.028,minReachesShortestPipe:20,enableDvcm:false,nodes:[{id:"start",positionM:[0,0,0],kind:"reservoir",reservoirPressurePa:1e6,reservoirStepPressurePa:pressureStep},{id:"cap",positionM:end,kind:"dead_end"}],pipes:[{id:"tube",startNode:0,endNode:1,innerDiameterMm:202.74,wallThicknessMm:8.18,initialFlowM3s:0,darcyFriction:0,waveSpeedOverrideMs:1000}]};
 const receipt=solveSurgePressureHistoryTs(source),cap=deriveClosedCapSurgeHistory(source,receipt,spec,{nodeId:"cap",memberId:"tube",physicalClosedCap:true,evidenceRef:"authored terminal"});return {spec,cap};
}
/** Independent continuous rod modal series, analytically exact piecewise-linear forcing per mode. */
function reference(force:number[],dt:number){const out=new Float64Array(force.length),modalMass=rho*A*L/2;for(let mode=0;mode<512;mode++){
 const w=(mode+.5)*Math.PI/L*Math.sqrt(E/rho),c=Math.cos(w*dt),s=Math.sin(w*dt);let q=0,v=0;
 for(let j=1;j<force.length;j++){const f=force[j-1]/modalMass,slope=(force[j]-force[j-1])/(dt*modalMass);const next=q*c+v*s/w+f*(1-c)/w**2+slope*(dt-s/w)/w**2;v=-q*w*s+v*c+f*s/w+slope*(1-c)/w**2;q=next;out[j]+=q;}
 }return out;}
describe("CA-EI06 cap MOC to bounded axial structural transient",()=>{
 it("compares actual pressure-time FE response to independent exact modal ramp series and signed reversal",()=>{
  const rows=[];for(const step of [100000,-100000]){const {spec,cap}=model(step),force=cap.history.map(s=>s.forceN[0]),ref=reference(force,cap.dtS),norm=Math.sqrt(ref.reduce((s,x)=>s+x*x,0)),peak=Math.max(...ref.map(Math.abs));
   for(const n of [16,32,64]){const r=solveSurgeAxialTransientCandidate(spec,cap,{meshElements:n,substepsPerHydraulicStep:20,massModel:"AXIAL_METAL_ONLY_NO_FSI"});const rms=Math.sqrt(r.history.reduce((s,h,i)=>s+(h.tipAxialM-ref[i])**2,0))/norm*100;const peakSample=Math.max(...r.history.map(h=>Math.abs(h.tipAxialM)));
    expect(r.maxRelativeResidual).toBeLessThan(1e-8);expect(rms).toBeLessThan(5);expect(Math.abs(peakSample-peak)/peak).toBeLessThan(.05);rows.push({step,n,rms,peakSample,refPeak:peak,dt:r.dtS,residual:r.maxRelativeResidual});}
  }console.info("CA-EI06 axial transient",JSON.stringify(rows));
 });
 it("refuses a changed reviewed model instead of applying the source forces to nearest node",()=>{const {spec,cap}=model(1e5);const changed=structuredClone(spec);changed.reviewedSource!.nodeIds[1]="other";expect(()=>solveSurgeAxialTransientCandidate(changed,cap,{meshElements:16,substepsPerHydraulicStep:10,massModel:"AXIAL_METAL_ONLY_NO_FSI"})).toThrow(/mapping/);});
});
