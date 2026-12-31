import {it,expect} from "vitest";
import {mkdirSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
const setting={lengthM:8,diameterM:.078,axialCells:120,sectionCells:4,radialCells:3,
 superficialLiquidMs:.611,superficialGasMs:4.64,gasDensityKgM3:1.18,gasNuM2s:1.83e-5/1.18,
 surfaceTensionNm:.037,durationS:8,maxDtS:.002,perturbationMs:0};
it("emits full circular 3D distinct water and gas inlet and measured probe zones; no inserted plug",()=>{
 const root=process.env.CA_G_SLUG_OUTPUT;
 for(const [tag,axial,section,radial,dt,seed] of [
 ["coarse",120,4,3,.002,0],["fine",160,6,4,.002,0],["fine_time",160,6,4,.001,0],
 ["fine_seed",160,6,4,.002,.02]] as const){
  const g={...setting,axialCells:axial,sectionCells:section,radialCells:radial,maxDtS:dt,perturbationMs:seed};
  const spec:OpenFoamCaseSpec={caseName:"slug_"+tag,domainMode:"stratified_slug_control",solver:"interFoam",turbulence:"kOmegaSST",
   inletVelocityMs:[g.superficialLiquidMs+g.superficialGasMs,0,0],fluidDensityKgM3:997.1,kinematicViscosityM2s:.00098/997.1,stratifiedSlugControl:g};
  const b=generateOpenFoamCaseBundle(spec);const f=(p:string)=>b.files.find(x=>x.path===p)!.content;
  expect(b.cellEstimate).toBeGreaterThan(7000);
  expect(f("system/blockMeshDict")).toContain("inletAir");
  expect(f("system/blockMeshDict")).toContain("inletWater");
  expect(f("system/blockMeshDict")).toContain("slugStation6");
  expect(f("system/blockMeshDict")).not.toContain("empty;");
  expect(f("0/alpha.water")).toContain("inletAir {type fixedValue; value uniform 0;}");
  expect(f("0/alpha.water")).toContain("inletWater {type fixedValue; value uniform 1;}");
  expect(f("system/setFieldsDict")).toContain("(8 0 0.078)");
  expect(f("system/setFieldsDict")).not.toContain("(8 0.078 0.078); fieldValues");
  expect(f("constant/g")).toContain("(0 -9.81 0)");
  const r=JSON.parse(f("slugGenerationReference.json"));
  expect(r.initialization).toBe("FLAT_LAYER_NO_PLUG");
  expect(r.status).toContain("HOLD");
  expect(r.stationsM).toEqual([.76,1.46,2.86,3.56,5.01,5.695,6.995]);
  expect(r.source.observations).toEqual([{stationM:2.86,approxFrequencyHz:.4},{stationM:3.56,approxFrequencyHz:.55}]);
  expect(r.inletLiquidVelocityMs*r.inletAreaM2).toBeCloseTo(.611*Math.PI*.078**2/4);
  expect(r.inletGasVelocityMs*r.inletAreaM2).toBeCloseTo(4.64*Math.PI*.078**2/4);
  expect(()=>generateOpenFoamCaseBundle({...spec,stratifiedSlugControl:{...g,perturbationMs:1}})).toThrow();
  expect(()=>generateOpenFoamCaseBundle({...spec,stratifiedSlugControl:{...g,sectionCells:5}})).toThrow();
  expect(()=>generateOpenFoamCaseBundle({...spec,stratifiedSlugControl:{...g,durationS:0}})).toThrow();
  if(root)for(const file of b.files){const path=resolve(root,b.caseName,file.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,file.content);}
 }
});
