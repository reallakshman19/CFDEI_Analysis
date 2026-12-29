import {readFileSync} from "node:fs";
import {beforeAll,it,expect} from "vitest";
import type {NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {buildPriorChordReference,PipeStressClient,solveNonlinearPipeStressTs} from "@g3d/solver-fea";
import {nominalUniformBeamPeak} from "../../../packages/solver-fea/src/pipeStressNominalReference";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))}));
const spec:NonlinearPipeStressSpec={name:"source control",referenceCase:{id:"W",formula:"W",authority:"OWNER_BENCHMARK_REFERENCE",evidenceRef:"Analytical source beam control",verified:true,beamTheory:"EULER_BERNOULLI_SOURCE_REFERENCE"},supportStabilityProfile:"EXACT_NORMAL_REFERENCE",nodesM:[[0,0,0],[8,0,0]],elements:[{id:"P",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0}],supports:[{kind:"anchor",nodeIndex:0}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6};
const A=Math.PI/4*(.2191**2-(.2191-2*.00818)**2),I=Math.PI/64*(.2191**4-(.2191-2*.00818)**4),q=A*7850*9.80665,Z=I/(.2191/2);
const both=async(s:NonlinearPipeStressSpec)=>[solveNonlinearPipeStressTs(s),await new PipeStressClient().solvePipeStressWasm(s)];
it("explicit Euler-Bernoulli reference removes shear, preserves default and returns nominal stress only",async()=>{
 for(const o of await both(spec)){expect(o.referenceCase?.beamTheory).toBe("EULER_BERNOULLI_SOURCE_REFERENCE");expect(o.caseResults![0].nodeDofs[1][1]).toBeCloseTo(-q*8**4/(8*200e9*I),10);expect(o.elementStresses[0].susStressMpa).toBeCloseTo(q*8**2/(2*Z)/1e6,6);expect(o.elementStresses[0].stressRecoveryBasis).toBe("SOURCE_NOMINAL_EXTREME_FIBER_NOT_CODE_CHECK");expect(o.passesB313).toBeNull();}
 const old=solveNonlinearPipeStressTs({...spec,referenceCase:{...spec.referenceCase!,beamTheory:undefined}});expect(old.caseResults![0].nodeDofs[1][1]).toBeLessThan(-q*8**4/(8*200e9*I));
});
it("recreates 5-degree quarter arc chord identities and preserves developed mass without changing elastic lengths",async()=>{
 const arc=buildPriorChordReference({id:"E",startNodeId:"A",endNodeId:"B",startM:[1,0,0],endM:[0,1,0],centerM:[0,0,0],normal:[0,0,1],sweepRad:Math.PI/2,maxAngleDeg:5});
 expect(arc.members).toHaveLength(18);expect(arc.nodes).toHaveLength(19);expect(arc.members[0].id).toBe("E::arc:1");expect(arc.members.reduce((s,m)=>s+m.physicalLengthM,0)).toBeCloseTo(Math.PI/2,12);
 const s={...spec,nodesM:arc.nodes.map(n=>n.positionM),elements:arc.members.map((m,i)=>({...spec.elements[0],id:m.id,startNode:i,endNode:i+1,sourceChord:{sourceMemberId:m.sourceMemberId,startStationM:m.startStationM,endStationM:m.endStationM,physicalLengthM:m.physicalLengthM}}))};
 const exactMoment=arc.members.reduce((sum,m,i)=>sum+q*m.physicalLengthM*(1-(arc.nodes[i].positionM[0]+arc.nodes[i+1].positionM[0])/2),0);
 for(const o of await both(s)){expect(o.caseResults![0].supportReactions[0].forceN[1]).toBeCloseTo(q*Math.PI/2,6);expect(o.caseResults![0].supportReactions[0].momentNm[2]).toBeCloseTo(-exactMoment,6);expect(o.elementStresses.reduce((x,e)=>x+e.physicalLengthM!,0)).toBeCloseTo(Math.PI/2,12);}
 expect(()=>solveNonlinearPipeStressTs({...s,referenceCase:{...s.referenceCase!,beamTheory:undefined}})).toThrow(/source chord/);
});
it("reports interior maximum nominal bending and sqrt(3) torsion independently",()=>{
 const f=Array(12).fill(0);f[1]=50;const governing=nominalUniformBeamPeak(f,10,[0,-10,0],.01,.001);expect(governing.stationM).toBeCloseTo(5,12);expect(governing.stressMPa).toBe(.125);
 f[1]=0;f[3]=100;expect(nominalUniformBeamPeak(f,10,[0,0,0],.01,.001).stressMPa).toBeCloseTo(Math.sqrt(3)*.05,12);
});
it("variable taper with independently calculated Simpson gravity and first moment",async()=>{
 const L=2,od=.2191,end=.1683,wall=.00818,endWall=.00711;const mass=(t:number)=>{const d=od+(end-od)*t,w=wall+(endWall-wall)*t;return 7850*Math.PI/4*(d*d-(d-2*w)**2)+1000*Math.PI/4*(d-2*w)**2+4+2*t;};
 const a=mass(0),b=mass(.5),c=mass(1),total=L*(a+4*b+c)/6,moment=L*L*(2*b+c)/6;
 const t={...spec,nodesM:[[0,0,0],[L,0,0]] as NonlinearPipeStressSpec["nodesM"],elements:[{...spec.elements[0],fittingKind:"reducer" as const,fluidDensityKgM3:1000,insulationMassKgM:4,physicalTaper:{endOuterDiameterMm:168.3,endWallThicknessMm:7.11,concentric:true as const,sifInPlane:1,sifOutOfPlane:1,endInsulationMassKgM:6}}]};
 for(const o of await both(t)){expect(o.caseResults![0].supportReactions[0].forceN[1]).toBeCloseTo(total*9.80665,6);expect(o.caseResults![0].supportReactions[0].momentNm[2]).toBeCloseTo(moment*9.80665,6);expect(o.elementStresses[0].susStressMpa).toBeCloseTo(moment*9.80665/Z/1e6,5);}
});
