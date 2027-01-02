import {describe,it,expect} from "vitest";
import {EmpiricalEngine} from "@g3d/ei-empirical";
import {DynamicsCheckEngine} from "@g3d/solver-fea";
import {appendageSourceTube,appendageSpec,runAppendage,compareAppendage,APPENDAGE_ID,APPENDAGE_MESHES,APPENDAGE_TIPS} from "../src/ui/piping/appendageBenchmark";
import {tubeOverlay} from "../src/ui/piping/fitFipBenchmarks";
import {benchmarkRegistry,benchmarkCapabilities,checkEmpiricalBenchmark} from "../src/ui/piping/benchmarkStudies";
const engine=new DynamicsCheckEngine(),emp=new EmpiricalEngine(),cases=benchmarkRegistry(emp);
describe("SBC and thermowell independent source geometry and uniform FE",()=>{
 it("retains concentrated force and tapered dimensions without fabricating FEA",()=>{
  for(const id of ["SBC-01","TW-TT-001"]){
   const e=cases.find(c=>c.id===id)!;expect(benchmarkCapabilities(e)).toMatchObject({geometry:"READY",fea:"NOT_APPLICABLE",coupled:"NOT_APPLICABLE"});expect(checkEmpiricalBenchmark(emp,e.empirical!).status).toBe("PASS");
   const t=appendageSourceTube(e.empirical!),m=tubeOverlay(t);const radial=(j:number)=>Math.hypot(m.nodeCoordsF32[3*j+1],m.nodeCoordsF32[3*j+2]);expect(radial(0)).toBeCloseTo(t.outerDiameterM/2,8);expect(radial(16*32)).toBeCloseTo((t.tipOuterDiameterM??t.outerDiameterM)/2,8);expect(m.nodeCoordsF32[16*32*3]).toBe(Math.fround(t.lengthM));
   if(id==="SBC-01"){expect(t.outerDiameterM/t.lengthM).toBeCloseTo(.1);expect(e.empirical!.inputs.tip_force_n).toBe(10);expect(()=>engine.solveLocalAppendageFe({...appendageSpec(0,100,16),lengthM:.2,odMm:20,boreMm:14})).toThrow(/slender/);}
   else{expect(t.tipOuterDiameterM).toBe(.018);expect(t.innerDiameterM).toBe(.008);expect(e.empirical!.published!.excitation_hz).toBe(100.8);expect(()=>appendageSourceTube({...e.empirical!,inputs:{...e.empirical!.inputs,shape:"straight"}})).toThrow();}
  }
  expect(benchmarkCapabilities(cases.find(c=>c.id===APPENDAGE_ID)!)).toMatchObject({fea:"READY",cfd:"NOT_APPLICABLE"});
 });
 it("all 12 actual beam runs preserve signed static response, stations and end-mass frequency",()=>{
  for(const tip of APPENDAGE_TIPS)for(const n of APPENDAGE_MESHES){const a=runAppendage(engine,tip,100,n),b=runAppendage(engine,tip,-100,n);expect(a.passed&&b.passed).toBe(true);expect(a.result.dryFrequencyHz).toBe(b.result.dryFrequencyHz);expect(a.result.wetFrequencyHz).toBe(b.result.wetFrequencyHz);expect(a.result.staticTipM).toBeCloseTo(-b.result.staticTipM,12);
   expect(a.ref.signedRootMomentNm).toBeCloseTo(18,10);expect(a.ref.dryFrequencyHz).toBeCloseTo(tip===0?60.359002:31.330722,5);
   expect(()=>compareAppendage(tip,-100,n,a.result)).toThrow(/source/);
   expect(compareAppendage(tip,100,n,{...a.result,signedRootStressPa:-a.result.signedRootStressPa}).passed).toBe(false);
   console.log(tip,n,Math.max(...a.checks.map(c=>c.errorPct)),a.maxStationErrorM);
  }
 });
});
