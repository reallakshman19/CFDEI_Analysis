import { describe, it, expect } from "vitest";
import { solveNonlinearPipeStressTs } from "@g3d/solver-fea";
import type { NonlinearPipeStressSpec, Vec3 } from "@g3d/core-contracts";

describe("W11 independent uniform-load section equilibrium", () => {
 const ro=.2191/2, ri=ro-.00818, area=Math.PI*(ro**2-ri**2);
 const z=Math.PI*(ro**4-ri**4)/(4*ro), w=7850*area*9.80665, L=8;
 function solve(end:Vec3, fixedBoth:boolean, allowable=1e6, mid=false){
  const nodes:Vec3[]=mid?[[0,0,0],end.map(x=>x/2) as Vec3,end]:[[0,0,0],end];
  const makeElement=(a:number,b:number)=>({id:`e${a}`,startNode:a,endNode:b,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight" as const,pressurePa:0,deltaTempC:0,fluidDensityKgM3:0});
  const spec:NonlinearPipeStressSpec={nodesM:nodes,elements:mid?[makeElement(0,1),makeElement(1,2)]:[makeElement(0,1)],supports:[{kind:"anchor",nodeIndex:0},...(fixedBoth?[{kind:"anchor" as const,nodeIndex:nodes.length-1}]:[])],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:allowable,allowableShPa:allowable,numModes:2};
  return solveNonlinearPipeStressTs(spec);
 }
 for(const [name,end] of [["x",[8,0,0]],["z",[0,0,8]],["diagonal",[Math.sqrt(32),0,Math.sqrt(32)]]] as [string,Vec3][]){
  for(const both of [false,true]) for(const split of [false,true]){
   it(`${name} ${both?"fixed-fixed":"cantilever"} ${split?"split":"one element"}`,()=>{
    const r=solve(end,both,1e6,split), expected=w*L**2/(both?12:2)/z/1e6;
    const actual=Math.max(...r.elementStresses.map(e=>e.susStressMpa));
    console.log(JSON.stringify({name,both,split,expected,actual,errorPct:(actual/expected-1)*100,passes:r.passesB313}));
    expect(r.susConverged&&r.opeConverged&&r.occConverged).toBe(true);
    expect(actual).toBeCloseTo(expected,6);expect(r.passesB313).toBe(false);
   });
  }
 }
});
