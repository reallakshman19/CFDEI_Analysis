import {mkdirSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {it,expect} from "vitest";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
it("exports actual 3D internal bend production deck for independent v2512 mesh/flow gate",()=>{
 const root=process.env.CA_CAD_FVM_OUTPUT;
 for(const [nx,refine] of [[32,1],[48,1],[48,2],[64,2]] as const){
  const spec:OpenFoamCaseSpec={caseName:`cad_elbow_${nx}_r${refine}`,domainMode:"internal_pipe_bend",pipeIdMm:40,bendRadiusRatio:1.5,solver:"simpleFoam",turbulence:"laminar",inletVelocityMs:[.05,0,0],kinematicViscosityM2s:1e-5,fluidDensityKgM3:1000,baseCellCountX:nx,snappyRefinementLevel:refine,boundaryLayerCount:0,maxIterations:1200,enableWakeRefinement:false};
  const bundle=generateOpenFoamCaseBundle(spec);
  for(const name of ["system/blockMeshDict","system/snappyHexMeshDict","system/controlDict","0/U","0/p","constant/triSurface/pipeInterior.stl"])expect(bundle.files.some(f=>f.path===name)).toBe(true);
  const U=bundle.files.find(f=>f.path==="0/U")!.content;expect(U).toContain("pipeInterior_inlet");expect(U).toContain("pipeInterior_outlet");expect(U).toContain("pipeInterior_pipeWall");
  if(root){for(const f of bundle.files){const p=resolve(root,spec.caseName,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}writeFileSync(resolve(root,spec.caseName,"case-input.json"),JSON.stringify(spec,null,2));}
 }
 for(const [section,radial,axial] of [[6,3,38],[8,4,54],[12,6,76],[16,8,100]]){
  const spec:OpenFoamCaseSpec={caseName:`bodyfit_elbow_${section}`,domainMode:"internal_pipe_bend",internalMeshMethod:"body_fitted_elbow",pipeIdMm:40,bendRadiusRatio:1.5,solver:"simpleFoam",turbulence:"laminar",inletVelocityMs:[.05,0,0],kinematicViscosityM2s:1e-5,fluidDensityKgM3:1000,baseCellCountX:axial,bodyFitSectionCells:section,bodyFitRadialCells:radial,boundaryLayerCount:0,maxIterations:1600,recordPhysicalBoundaryForces:true};
  const bundle=generateOpenFoamCaseBundle(spec);expect(bundle.files.some(f=>f.path==="system/snappyHexMeshDict")).toBe(false);expect(bundle.files.find(f=>f.path==="system/blockMeshDict")!.content).toContain("arc ");expect(bundle.files.find(f=>f.path==="bodyFitReceipt.json")).toBeDefined();
  if(root){for(const f of bundle.files){const p=resolve(root,spec.caseName,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}writeFileSync(resolve(root,spec.caseName,"case-input.json"),JSON.stringify(spec,null,2));}
 }
 for(const [name,turbulence,U,nu,steps,dt] of [
  ["transient_bodyfit_laminar","laminar",.05,1e-5,128,.002],
  ["transient_bodyfit_rans","kOmegaSST",.3,1e-6,128,.0005]] as const){
  const spec:OpenFoamCaseSpec={caseName:name,domainMode:"internal_pipe_bend",internalMeshMethod:"body_fitted_elbow",pipeIdMm:40,bendRadiusRatio:1.5,solver:"pimpleFoam",turbulence,inletVelocityMs:[U,0,0],kinematicViscosityM2s:nu,fluidDensityKgM3:1000,baseCellCountX:54,bodyFitSectionCells:8,bodyFitRadialCells:4,boundaryLayerCount:0,maxIterations:steps,recordPhysicalBoundaryForces:true,forceTimeStepS:dt,...(name==="transient_bodyfit_rans"?{forceFieldWriteIntervalSteps:16}:{})};
  const bundle=generateOpenFoamCaseBundle(spec);expect(bundle.files.find(f=>f.path==="system/controlDict")!.content).toContain("fluidMomentumIntegral");
  expect(bundle.files.find(f=>f.path==="physicalBoundaryForceSource.json")).toBeDefined();
  if(name==="transient_bodyfit_rans"){
    expect(bundle.files.find(f=>f.path==="system/controlDict")!.content).toMatch(/writeInterval\s+16;/);
    expect(()=>generateOpenFoamCaseBundle({...spec,forceFieldWriteIntervalSteps:15})).toThrow(/stride/);
  }

  if(root){for(const f of bundle.files){const p=resolve(root,name,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}writeFileSync(resolve(root,name,"case-input.json"),JSON.stringify(spec,null,2));}
 }
});
