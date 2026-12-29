import {readFileSync} from "node:fs";
import {beforeAll,describe,it,expect} from "vitest";
import {reviewNetworkForPipeStress,type PipingNetworkSpec,type PipeStressReviewInput,type NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs,PipeStressClient} from "@g3d/solver-fea";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const sec={outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight" as const,pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0};
const build=(stiffness=1e9):NonlinearPipeStressSpec=>({supportStabilityProfile:"ACTIVE_RIGID_MODE_RANK",nodesM:[[0,0,0],[2,0,0],[2,0,2]],elements:[{...sec,id:"E1",startNode:0,endNode:1},{...sec,id:"E2",startNode:1,endNode:2},{...sec,id:"E3",startNode:2,endNode:0}],supports:[...Array.from({length:3},(_,nodeIndex)=>({kind:"rest_y" as const,nodeIndex,gapM:0,frictionMu:.3,stiffnessNm:stiffness})),{kind:"guide_gap",nodeIndex:0,direction:[1,0,0],gapM:0,stiffnessNm:stiffness},{kind:"guide_gap",nodeIndex:0,direction:[0,0,1],gapM:0,stiffnessNm:stiffness},{kind:"limit_stop",nodeIndex:1,direction:[0,0,1],posGapM:0,negGapM:0,stiffnessNm:stiffness}],occasionalForces:[{nodeIndex:1,forceN:[100,0,0]}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,numModes:2});
describe("explicit unanchored active restraint stability",()=>{
 it("solves a stable closed three-dimensional restraint pattern without an artificial anchor",async()=>{
  const s=build(),a=solveNonlinearPipeStressTs(s),b=await new PipeStressClient().solvePipeStressWasm(s);
  const w=7850*Math.PI/4*(.2191**2-(.2191-2*.00818)**2)*9.80665*(4+Math.sqrt(8));
  for(const r of [a,b]){
    expect(r.caseResults?.length).toBe(3);expect(r.caseResults![0].supportReactions.every(x=>x.status!=="ANCHORED")).toBe(true);
    expect(r.caseResults![0].supportReactions.reduce((z,x)=>z+x.forceN[1],0)).toBeCloseTo(w,5);
    expect(r.caseResults![0].supportReactions.slice(0,3).every(x=>x.forceN[1]>0)).toBe(true);
    expect(r.caseResults!.every(c=>c.equilibrium.forceRelative<1e-6&&c.equilibrium.momentRelative<1e-6)).toBe(true);
    expect(r.modalStatus).toContain("HOLD");
  }
  a.caseResults!.forEach((c,i)=>c.nodeDofs.flat().forEach((v,j)=>expect(b.caseResults![i].nodeDofs.flat()[j]).toBeCloseTo(v,8)));
 });
 it("rejects the default unanchored model and explicit profile with missing rank",async()=>{
  const s=build(),legacy={...s,supportStabilityProfile:undefined},mechanism={...s,supports:s.supports.slice(0,-1)};
  expect(()=>solveNonlinearPipeStressTs(legacy)).toThrow(/unanchored/);
  expect(()=>solveNonlinearPipeStressTs(mechanism)).toThrow(/5\/6 rigid modes/);
  await expect(new PipeStressClient().solvePipeStressWasm(mechanism)).rejects.toThrow(/5\/6 rigid modes/);
 });
 it("retains exact high source stiffness with diagonal equilibration and original signed balance",async()=>{
  const s=build(1.75127e14),a=solveNonlinearPipeStressTs(s),b=await new PipeStressClient().solvePipeStressWasm(s);
  for(const r of [a,b])expect(r.caseResults!.every(c=>c.equilibrium.forceRelative<1e-6&&c.equilibrium.momentRelative<1e-6)).toBe(true);
  a.caseResults!.forEach((c,i)=>c.supportReactions.forEach((v,j)=>v.forceN.forEach((x,k)=>expect(b.caseResults![i].supportReactions[j].forceN[k]).toBeCloseTo(x,3))));
 });
});

it("refuses accepted state when the component loses physically closed restraint directions",async()=>{
 const s={...build(),occasionalForces:[{nodeIndex:0,forceN:[0,10000,0] as [number,number,number]}]};
 expect(()=>solveNonlinearPipeStressTs(s)).toThrow(/rigid modes|no accepted final state/);
 await expect(new PipeStressClient().solvePipeStressWasm(s)).rejects.toThrow(/rigid modes|no accepted final state/);
});

it("explicit source stability review removes only the documented graphical anchor hint",()=>{
 const s=build();
 const net:PipingNetworkSpec={id:"no-anchor-review",name:"no-anchor-review",uxmlMeta:{diagnostics:[{severity:"warning",code:"STRUCTURAL_GRAPHIC_ANCHOR",message:"Graphic fallback anchor is not a source restraint."}]} as PipingNetworkSpec["uxmlMeta"],nodes:s.nodesM.map((positionM,i)=>({id:"N"+i,label:"N"+i,positionM,kind:i===0?"anchor":"free",supports:s.supports.flatMap((q,j)=>q.nodeIndex!==i?[]:[{id:"S"+j,family:q.kind==="rest_y"?"REST":q.kind==="guide_gap"?"GUIDE":"LINESTOP",sourceAttrs:{unilateral:q.kind==="rest_y",frictionCoefficient:q.kind==="rest_y"?q.frictionMu:0}}])})),segments:s.elements.map(e=>({id:e.id,label:e.id,startNodeId:"N"+e.startNode,endNodeId:"N"+e.endNode,npsLabel:"8",schedule:"40",outerDiameterMm:e.outerDiameterMm,wallThicknessMm:e.wallThicknessMm,fluidPhase:"gas",fluidDensityKgM3:0,fluidVelocityMs:0,speedOfSoundMs:420,operatingPressurePa:0,supportClass:"medium"}))};
 const op={pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
 const review:PipeStressReviewInput={material:{...s,cyclicFactorF:1,useLiberalAllowable:false},operatingBySegment:Object.fromEntries(s.elements.map(e=>[e.id,op])),supportsByRecord:Object.fromEntries(s.supports.map((q,i)=>["S"+i,q]))};
 const initial=reviewNetworkForPipeStress(net,review);expect(initial.spec).toBeNull();expect(initial.issues.some(x=>x.code==="SOURCE_TOPOLOGY")).toBe(true);
 const before=JSON.stringify(net),r=reviewNetworkForPipeStress(net,{...review,supportStabilityProfile:"ACTIVE_RIGID_MODE_RANK"});
 expect(r.issues).toEqual([]);expect(r.spec?.reviewedSource?.excludedGraphicAnchorId).toBe("N0");expect(r.spec?.supports.some(s=>s.kind==="anchor")).toBe(false);expect(JSON.stringify(net)).toBe(before);expect(solveNonlinearPipeStressTs(r.spec!).susConverged).toBe(true);
});
