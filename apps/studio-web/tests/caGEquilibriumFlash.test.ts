import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {it,expect} from "vitest";
import {FluidDynamicsEngine} from "@g3d/solver-fea";
import {TERESA_FLASH_CASES} from "../src/ui/teresaFlashCases";
import type {EquilibriumFlashSettings} from "@g3d/core-contracts";
const engine=new FluidDynamicsEngine();
const settings:EquilibriumFlashSettings={cells:32,dtS:.05,durationS:120,propertiesReviewed:true};
function analytic(s:typeof TERESA_FLASH_CASES[number]){
 const x=(s.upstreamEnthalpyJkg-s.satLiquidH_Jkg)/(s.satVapourH_Jkg-s.satLiquidH_Jkg);
 return {x,alpha:(x/s.satVapourDensityKgM3)/(x/s.satVapourDensityKgM3+(1-x)/s.satLiquidDensityKgM3)};
}
it("uses all 11 public TERESA source cases and both measured stations, not estimated quality as void",()=>{
 const receipts=TERESA_FLASH_CASES.map(s=>engine.solvePressureControlledFlash(s,settings));
 expect(receipts).toHaveLength(11);expect(receipts.flatMap(x=>x.stations)).toHaveLength(22);
 expect(receipts.reduce((a,r)=>a+r.source.measured.reduce((b,m)=>b+m.sampleCount,0),0)).toBe(2200000);
 for(const r of receipts){
  expect(r.method).toBe("PRESSURE_CONTROLLED_1D_FV_EQUILIBRIUM_ENTHALPY");
  expect(r.status).toBe("HOLD_3D_VALVE_FLASHING_AND_LOADS");
  expect(r.steadyReached).toBe(true);
  expect(r.relativeGlobalMassResidual).toBeLessThan(1e-10);
  expect(r.relativeGlobalEnthalpyResidual).toBeLessThan(1e-10);
  const a=analytic(r.source);
  expect(r.equilibriumMassQuality).toBeCloseTo(a.x,12);expect(r.equilibriumVoid).toBeCloseTo(a.alpha,12);
  expect(r.finalMassQualityMin).toBeCloseTo(a.x,5);expect(r.finalMassQualityMax).toBeCloseTo(a.x,5);
  expect(Math.min(...r.stations.map(x=>x.measuredMeanVoid))).toBeGreaterThan(.85);
 }
 // The model is intentionally not tuned to source observations. These physical
 // mismatches falsify universal homogeneous closure and cannot become PASS.
 expect(Math.max(...receipts.flatMap(x=>x.stations.map(s=>s.relativeErrorPct)))).toBeGreaterThan(15);
 const root=process.env.CA_G_FLASH_OUTPUT;
 if(root){
  mkdirSync(root,{recursive:true});writeFileSync(resolve(root,"fv-raw-receipts.json"),JSON.stringify(receipts,null,2));
  const independent=process.env.CA_G_FLASH_SOURCE;
  if(independent){
   const raw=JSON.parse(readFileSync(independent,"utf8"));
   for(const r of receipts){
    const src=raw.cases.find((s:{caseId:string})=>s.caseId===r.source.caseId);
    expect(src).toBeDefined();expect(r.equilibriumVoid).toBeCloseTo(src.independentHEMVoid,7);
    expect(r.equilibriumMassQuality).toBeCloseTo(src.independentFlashQuality,7);
    expect(r.source.measured.map(m=>m.meanVoid)).toEqual(src.measured.map((m:{meanVoid:number})=>m.meanVoid));
   }
  }
 }
});
it("refines genuine FV cell/time evolution and retains independent steady equilibrium control",()=>{
 const s=TERESA_FLASH_CASES[10],runs=[{cells:16,dtS:.1},{cells:32,dtS:.1},{cells:64,dtS:.1},{cells:64,dtS:.05},{cells:64,dtS:.025}].map(k=>engine.solvePressureControlledFlash(s,{...settings,...k}));
 const time=2,base=runs[0].equilibriumVoid;
 for(const r of runs){
  expect(r.steadyReached).toBe(true);
  expect(r.equilibriumVoid).toBeCloseTo(base,13);
  expect(r.relativeGlobalMassResidual).toBeLessThan(1e-10);
 }
 // Startup is numerical-only. Check calculated near-station trajectory converges;
 // sampled at common time across the simulations (rounded exported history stride).
 const near=runs.map(r=>r.syntheticStartupHistory.find(v=>Math.abs(v.timeS-time)<1e-12)!);
 expect(near.every(Boolean)).toBe(true);
 const delta=(a:number,b:number)=>100*Math.abs(a-b)/Math.max(Math.abs(b),1e-10);
 const meshRefinementPct=near.slice(1,3).map((v,i)=>v.stationVoid.map((x,j)=>delta(near[i].stationVoid[j],x)));
 const timeRefinementPct=near.slice(3).map((v,i)=>v.stationVoid.map((x,j)=>delta(near[i+2].stationVoid[j],x)));
 expect(Math.max(...meshRefinementPct[1])).toBeLessThan(5);
 expect(Math.max(...timeRefinementPct[1])).toBeLessThan(5);
 const root=process.env.CA_G_FLASH_OUTPUT;
 if(root){mkdirSync(root,{recursive:true});writeFileSync(resolve(root,"fv-refinement.json"),JSON.stringify({caseId:s.caseId,runs:runs.map((r,i)=>({cells:r.settings.cells,dtS:r.settings.dtS,steadyDeviationPctPoints:r.steadyDeviationPctPoints,stationVoid:r.stations.map(v=>v.calculatedVoid),relativeGlobalMassResidual:r.relativeGlobalMassResidual,relativeGlobalEnthalpyResidual:r.relativeGlobalEnthalpyResidual,startupObservation:near[i]})),meshRefinementPct,timeRefinementPct,purpose:"NUMERICAL_CONTROL_ONLY_NO_MEASURED_STARTUP"},null,2));}
});
it("rejects inconsistent EOS and source station, unreviewed or missing thermodynamic phase, and treats saturated-liquid boundary as nonflashing",()=>{
 const s=TERESA_FLASH_CASES[10];
 expect(()=>engine.solvePressureControlledFlash(s,{...settings,propertiesReviewed:false})).toThrow();
 expect(()=>engine.solvePressureControlledFlash({...s,feedPressureAbsPa:s.upstreamPressureAbsPa},settings)).toThrow();
 expect(()=>engine.solvePressureControlledFlash({...s,satVapourH_Jkg:s.satLiquidH_Jkg},settings)).toThrow();
 expect(()=>engine.solvePressureControlledFlash({...s,upstreamTemperatureK:s.upstreamSaturationTemperatureK},settings)).toThrow();
 expect(()=>engine.solvePressureControlledFlash({...s,measured:s.measured.map((m,i)=>i?m:{...m,stationM:.51})},settings)).toThrow();
 const zero=engine.solvePressureControlledFlash({...s,upstreamEnthalpyJkg:s.satLiquidH_Jkg},settings);
 expect(zero.equilibriumMassQuality).toBe(0);expect(zero.equilibriumVoid).toBe(0);
 expect(zero.stations.every(v=>v.calculatedVoid===0)).toBe(true);
 // Changing measured observations and source-estimated quality must not alter physics.
 const r=engine.solvePressureControlledFlash(s,settings);
 const changed=engine.solvePressureControlledFlash({...s,sourceEstimatedQuality:.1,measured:s.measured.map(v=>({...v,meanVoid:.5}))},settings);
 expect(r.syntheticStartupHistory).toEqual(changed.syntheticStartupHistory);
 expect(r.equilibriumMassQuality).toBe(changed.equilibriumMassQuality);
});
