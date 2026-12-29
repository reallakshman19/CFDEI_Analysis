import {mkdirSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {it,expect} from "vitest";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
it("exports actual 3D internal bend production deck for independent v2512 mesh/flow gate",()=>{
 const root=process.env.CA_CAD_FVM_OUTPUT;
 for(const nx of [32,48]){
  const spec:OpenFoamCaseSpec={caseName:`cad_elbow_${nx}`,domainMode:"internal_pipe_bend",pipeIdMm:40,bendRadiusRatio:1.5,solver:"simpleFoam",turbulence:"laminar",inletVelocityMs:[.05,0,0],kinematicViscosityM2s:1e-5,fluidDensityKgM3:1000,baseCellCountX:nx,snappyRefinementLevel:1,boundaryLayerCount:0,maxIterations:1200,enableWakeRefinement:false};
  const bundle=generateOpenFoamCaseBundle(spec);
  for(const name of ["system/blockMeshDict","system/snappyHexMeshDict","system/controlDict","0/U","0/p","constant/triSurface/pipeInterior.stl"])expect(bundle.files.some(f=>f.path===name)).toBe(true);
  if(root){for(const f of bundle.files){const p=resolve(root,spec.caseName,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}writeFileSync(resolve(root,spec.caseName,"case-input.json"),JSON.stringify(spec,null,2));}
 }
});
