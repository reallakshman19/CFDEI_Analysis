import {mkdirSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {it,expect} from "vitest";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
it("isolates numerical advection from identical physical inputs and documents method",()=>{
 const root=process.env.CA_G_ALPHA_OUTPUT;
 for(const [name,regime,sec,rad,ax,dt] of [["liquid_control","liquid",4,2,96,2.5e-5],["reentrant_coarse","reentrant",4,2,96,2.5e-5],["reentrant_fine","reentrant",8,4,192,1.25e-5],["bubbly_fine","bubbly",8,4,192,1.25e-5]] as const){
 const spec:OpenFoamCaseSpec={caseName:name,domainMode:"cavitation_venturi",solver:"interPhaseChangeFoam",turbulence:"kOmegaSST",fluidDensityKgM3:997,kinematicViscosityM2s:1.004e-6,inletVelocityMs:[(regime==="reentrant"?13.5:13.7)*(.01667/.05)**2,0,0],cavitationVenturi:{regime,sectionCells:sec,radialCells:rad,axialCells:ax,durationS:.06,maxDtS:dt,vapourPressurePa:2339,alphaAdvection:"EXPLICIT_MULES"}};
 const b=generateOpenFoamCaseBundle(spec),original=generateOpenFoamCaseBundle({...spec,cavitationVenturi:{...spec.cavitationVenturi!,alphaAdvection:"IMPLICIT_CORRECTED"}});
 expect(b.files.find(x=>x.path==="system/fvSolution")!.content).toContain("MULESCorr no");
 expect(original.files.find(x=>x.path==="system/fvSolution")!.content).toContain("MULESCorr yes");
 for(const file of b.files.filter(x=>!["system/fvSolution","venturiBenchmark.json"].includes(x.path)))expect(file.content).toEqual(original.files.find(x=>x.path===file.path)!.content);
 if(root)for(const item of b.files){const p=resolve(root,name,item.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,item.content);}
 }
});