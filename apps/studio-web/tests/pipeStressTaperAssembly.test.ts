import {readFileSync} from "node:fs";
import {beforeAll,describe,it,expect} from "vitest";
import type {NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs,PipeStressClient} from "@g3d/solver-fea";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const L=2;
const spec:NonlinearPipeStressSpec={nodesM:[[0,0,0],[L,0,0]],elements:[{id:"T1",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"reducer",physicalTaper:{endOuterDiameterMm:168.3,endWallThicknessMm:7.11,concentric:true,sifInPlane:1,sifOutOfPlane:1},pressurePa:0,deltaTempC:100,fluidDensityKgM3:1000,insulationMassKgM:5}],supports:[{kind:"anchor",nodeIndex:0}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,numModes:2};
describe("concentric reducer in full assembly at zero pressure",()=>{
 it("matches analytical polynomial gravity resultant and section moment, uniform thermal expansion and paired full vectors",async()=>{
   const d0=.2191,t0=.00818,dd=.1683-d0,dt=.00711-t0,ri0=d0/2-t0,ri1=dd/2-dt;
   const q0=9.80665*(Math.PI*(7850*((d0/2)**2-ri0**2)+1000*ri0**2)+5),
   q1=9.80665*Math.PI*(7850*(d0*dd/2-2*ri0*ri1)+2000*ri0*ri1),
   q2=9.80665*Math.PI*(7850*((dd/2)**2-ri1**2)+1000*ri1**2);
   const F=L*(q0+q1/2+q2/3),M=L*L*(q0/2+q1/3+q2/4);
   const S=Math.max(...Array.from({length:129},(_,i)=>{
     const x=i/128,d=d0+dd*x,t=t0+dt*x,z=Math.PI/64*(d**4-(d-2*t)**4)/(d/2);
     const m=L*L*(q0*(1-x)**2/2+q1*(1/3-x/2+x**3/6)+q2*(1/4-x/3+x**4/12));
     return m/z/1e6;
   }));
   const a=solveNonlinearPipeStressTs(spec),b=await new PipeStressClient().solvePipeStressWasm(spec);
   for(const r of [a,b]){
     const s=r.caseResults!.find(c=>c.caseId==="SUS")!,o=r.caseResults!.find(c=>c.caseId==="OPE")!;
     expect(s.supportReactions[0].forceN[1]).toBeCloseTo(F,6);expect(s.supportReactions[0].momentNm[2]).toBeCloseTo(M,6);
     expect(o.nodeDofs[1][0]-s.nodeDofs[1][0]).toBeCloseTo(.0024,10);
     expect(r.elementStresses[0].susStressMpa).toBeCloseTo(S,6);
     expect(r.elementStresses[0].physicalLengthM).toBeCloseTo(L,10);
     expect(r.elementStresses[0].stressRecoveryBasis).toContain("PHYSICAL_TAPER_129_STATION");
     expect(r.modalStatus).toContain("HOLD");
   }
   for(let k=0;k<3;k++)a.caseResults![k].nodeDofs.flat().forEach((v,i)=>expect(b.caseResults![k].nodeDofs.flat()[i]).toBeCloseTo(v,9));
 });
 it("fails closed on pressure thrust or missing taper geometry",async()=>{
   for(const [element,message] of [[{...spec.elements[0],pressurePa:1e6},/pressure thrust ownership/],[{...spec.elements[0],physicalTaper:undefined},/requires explicit physical taper/]] as const){
     const invalid={...spec,elements:[element]};
     expect(()=>solveNonlinearPipeStressTs(invalid)).toThrow(message);
     await expect(new PipeStressClient().solvePipeStressWasm(invalid)).rejects.toThrow(message);
   }
 });
});
