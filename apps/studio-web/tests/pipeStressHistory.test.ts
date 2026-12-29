import { describe,it,expect } from "vitest";
import type { PipeStressHistoryStep, NonlinearPipeStressSpec } from "@g3d/core-contracts";
import { frictionReturn, advancePipePath } from "../../../packages/solver-fea/src/pipeStressContactHistory";
import { solveNonlinearPipeStressTs } from "@g3d/solver-fea";

describe("accepted-state Coulomb and adaptive staging",()=>{
  it("has signed reversal memory and resets tangent reference on lift-off",()=>{
    const a=frictionReturn([.1,0],[0,0],1000,100,.3);
    expect(a.reaction[0]).toBeCloseTo(-30,10);expect(a.slip[0]).toBeCloseTo(.07,10);
    const b=frictionReturn([.09,0],a.slip,1000,100,.3);
    expect(b.reaction[0]).toBeCloseTo(-20,10);expect(b.slip[0]).toBeCloseTo(.07,10);
    const c=frictionReturn([.02,0],b.slip,1000,100,.3);
    expect(c.reaction[0]).toBeCloseTo(30,10);expect(c.slip[0]).toBeCloseTo(.05,10);
    const open=frictionReturn([.23,.04],c.slip,1000,0,.3);
    expect(open.reaction).toEqual([0,0]);expect(open.slip).toEqual([.23,.04]);
    const closed=frictionReturn([.23,.04],open.slip,1000,100,.3);
    expect(Math.hypot(...closed.reaction)).toBe(0);
  });
  it("cuts back a rejected increment and never commits rejected state",()=>{
    const receipts:PipeStressHistoryStep[]=[];
    const init={converged:true,residual:0,iterations:0,value:0};
    const out=advancePipePath("TEST",Float64Array.of(0),Float64Array.of(1),init,false,(f,s)=>{
      const a=s?.value??0;return {converged:f[0]-a<=.25,residual:f[0]-a<=.25?0:1,iterations:1,value:f[0]};
    },receipts);
    expect(out.value).toBe(1);expect(receipts[0].accepted).toBe(false);
    expect(receipts.filter(r=>r.accepted).map(r=>r.fraction)).toEqual([.25,.5,.75,1]);
    expect(receipts.filter(r=>!r.accepted).every(r=>r.reason)).toBe(true);
  });
  it("uses accepted SUS history for two independent branches and preserves bounded residuals",()=>{
    const spec:NonlinearPipeStressSpec={nodesM:[[0,0,0],[8,0,0]],elements:[{id:"run",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:200,fluidDensityKgM3:1000,insulationMassKgM:0}],supports:[{kind:"anchor",nodeIndex:0},{kind:"rest_y",nodeIndex:1,gapM:0,frictionMu:.3,stiffnessNm:1e9}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,numModes:2};
    const r=solveNonlinearPipeStressTs(spec);
    expect(r.supportReactions[1].opeStatus).toBe("SLIDING");
    for(const name of ["SUS","OPE","OCC"]){
      const steps=r.caseHistory!.filter(s=>s.caseId===name&&s.accepted);
      expect(steps.length).toBeGreaterThanOrEqual(8);expect(steps.at(-1)?.fraction).toBe(1);
      expect(steps.every(s=>s.residual!==null&&s.residual<=1e-6)).toBe(true);
      const result=r.caseResults!.find(c=>c.caseId===name)!;
      expect(result.nodeDofs).toHaveLength(2);expect(result.nodeDofs[1]).toHaveLength(6);
      expect(result.memberEndForces[0].localEndForces).toHaveLength(12);
      expect(result.equilibrium.forceRelative).toBeLessThanOrEqual(1e-6);
      expect(result.equilibrium.momentRelative).toBeLessThanOrEqual(1e-6);
    }
  });
});
