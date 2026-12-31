import {mkdirSync,writeFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {it,expect} from "vitest";
import {generateOpenFoamCaseBundle,buildConformalInternalFlowSurface} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
it("exports exact bounded laminar controls for independent v2512 replay",()=>{
 const out=process.env.CA_FVM_OUTPUT;
 for(const kind of ["couette","poiseuille"] as const) for(const ny of [16,32,48]){
  const caseName=`plane_${kind}_${ny}`;
  const spec:OpenFoamCaseSpec={caseName,domainMode:"laminar_channel",channelKind:kind,channelLengthM:2,channelGapM:.1,channelNx:40,channelNy:ny,solver:"simpleFoam",turbulence:"laminar",inletVelocityMs:[.1,0,0],kinematicViscosityM2s:.001,fluidDensityKgM3:1000,maxIterations:2000};
  const bundle=generateOpenFoamCaseBundle(spec);expect(bundle.cellEstimate).toBe(40*ny);
  if(out) for(const f of bundle.files){const p=resolve(out,caseName,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}
 }
 for(const nr of [16,32,48]){
  const spec:OpenFoamCaseSpec={caseName:"round_pipe_"+nr,domainMode:"laminar_round_pipe",pipeIdMm:40,channelLengthM:2,channelNx:40,channelNy:nr,solver:"simpleFoam",turbulence:"laminar",inletVelocityMs:[.05,0,0],kinematicViscosityM2s:1e-5,fluidDensityKgM3:1000,maxIterations:2000};
  const bundle=generateOpenFoamCaseBundle(spec);expect(bundle.cellEstimate).toBe(40*nr);
  expect(bundle.files.find(f=>f.path==="0/p")!.content).toContain("0.02");
  if(out)for(const f of bundle.files){const p=resolve(out,spec.caseName,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}
 }
 for(const [ny,steps] of [[16,256],[32,512],[48,1024]]){
  const spec:OpenFoamCaseSpec={caseName:"startup_couette_"+ny,domainMode:"laminar_channel",channelKind:"couette_startup",
   channelLengthM:2,channelGapM:.1,channelNx:12,channelNy:ny,channelTimeStepS:6.4/steps,solver:"pimpleFoam",turbulence:"laminar",
   inletVelocityMs:[.1,0,0],kinematicViscosityM2s:.001,fluidDensityKgM3:1000,maxIterations:steps};
  const bundle=generateOpenFoamCaseBundle(spec);expect(bundle.cellEstimate).toBe(12*ny);
  expect(bundle.files.find(f=>f.path==="system/controlDict")!.content).toContain("lowerWallForce");
  expect(bundle.files.find(f=>f.path==="0/U")!.content).toContain("internalField uniform (0 0 0)");
  if(out)for(const f of bundle.files){const p=resolve(out,spec.caseName,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}
 }
 if(out) {
  const radius=.2027/2,base={diameterM:.2027,secondaryDiameterM:.13,upstreamM:.8108,downstreamM:1.6216,bendRadiusM:.30405,branchTopM:radius+.52,nCirc:64};
  mkdirSync(resolve(out,"surfaces"),{recursive:true});
  for(const kind of ["straight","orifice","restriction","elbow","tee","deadleg"] as const){
   const m=buildConformalInternalFlowSurface({...base,kind});writeFileSync(resolve(out,"surfaces",kind+".stl"),m.stlText);
  }
  writeFileSync(resolve(out,"surfaces","equaltee.stl"),buildConformalInternalFlowSurface({...base,kind:"tee",secondaryDiameterM:base.diameterM,branchTopM:radius+.65}).stlText);
 }
});
