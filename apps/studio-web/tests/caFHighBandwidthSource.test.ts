import {it,expect} from "vitest";
import {mkdirSync,writeFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
it("creates two independently integrated source histories, identical physical time and mesh",()=>{
 const root=process.env.CA_F_OUTPUT;
 for(const [tag,dt,steps,stride] of [["coarse",.000125,128,1],["fine",.0000625,256,1],["finer",.00003125,512,2]] as const){
  const spec:OpenFoamCaseSpec={caseName:"transient_bodyfit_rans",domainMode:"internal_pipe_bend",internalMeshMethod:"body_fitted_elbow",pipeIdMm:40,bendRadiusRatio:1.5,solver:"pimpleFoam",turbulence:"kOmegaSST",inletVelocityMs:[.3,0,0],kinematicViscosityM2s:1e-6,fluidDensityKgM3:1000,baseCellCountX:54,bodyFitSectionCells:8,bodyFitRadialCells:4,boundaryLayerCount:0,maxIterations:steps,recordPhysicalBoundaryForces:true,forceTimeStepS:dt,forceFieldWriteIntervalSteps:stride};
  expect(steps*dt).toBe(.016);const bundle=generateOpenFoamCaseBundle(spec);
  expect(bundle.files.find(f=>f.path==="system/controlDict")?.content).toContain("writeFields true");
  if(!root)continue;
  const dir=resolve(root,tag,spec.caseName);for(const f of bundle.files){const p=resolve(dir,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}
  writeFileSync(resolve(dir,"case-input.json"),JSON.stringify(spec));
 }
});
