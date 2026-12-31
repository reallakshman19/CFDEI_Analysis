import {mkdirSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {it,expect} from "vitest";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
it("exports exact 3D VOF prescribed advection and grid qualification",()=>{
 const root=process.env.CA_VOF_OUTPUT;
 for(const [nx,steps] of [[40,40],[80,80],[160,160]]){
  const spec:OpenFoamCaseSpec={caseName:"vof_plug_"+nx,domainMode:"vof_plug_control",solver:"interFoam",turbulence:"laminar",
   inletVelocityMs:[.1,0,0],kinematicViscosityM2s:1e-6,fluidDensityKgM3:1000,maxIterations:steps,
   vofPlugControl:{lengthM:.4,widthM:.04,nx,crossCells:4,startM:.1,endM:.2,dtS:.8/steps,gasDensityKgM3:1.2,gasNuM2s:1.5e-5}};
  const b=generateOpenFoamCaseBundle(spec);expect(b.cellEstimate).toBe(nx*16);expect(b.files.find(x=>x.path==="system/setFieldsDict")!.content).toContain("boxToCell");expect(b.files.find(x=>x.path==="vofPlugReference.json")).toBeDefined();expect(b.files.find(x=>x.path==="system/controlDict")!.content).toContain("maxAlphaCo 0.25;");expect(b.files.find(x=>x.path==="system/fvSchemes")!.content).toContain("div(((rho*nuEff)*dev2(T(grad(U)))))");
  expect(()=>generateOpenFoamCaseBundle({...spec,vofPlugControl:{...spec.vofPlugControl!,dtS:1}})).toThrow();
  if(root)for(const f of b.files){const p=resolve(root,b.caseName,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}
 }
});
