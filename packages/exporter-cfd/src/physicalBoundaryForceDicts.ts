import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
export function physicalBoundaryForceFunctions(spec:OpenFoamCaseSpec,patches:{inlet:string;outlet:string;wall:string}):string{
 if(!spec.recordPhysicalBoundaryForces)return "";
 if(spec.domainMode!=="internal_pipe_bend"||spec.internalMeshMethod!=="body_fitted_elbow"||
    !["simpleFoam","pimpleFoam"].includes(spec.solver)||!Number.isFinite(spec.fluidDensityKgM3)||spec.fluidDensityKgM3<=0||
    spec.solver==="pimpleFoam"&&(!Number.isFinite(spec.forceTimeStepS)||spec.forceTimeStepS!<=0||spec.forceTimeStepS!>0.005))throw Error("Physical boundary force source requires incompressible body-fit elbow and explicit transient step.");
 const blocks=[["physicalWallForce",patches.wall],["physicalInletForce",patches.inlet],["physicalOutletForce",patches.outlet]].map(([name,patch])=>
  name+" { type forces; libs (\"libforces.so\"); patches ("+patch+"); rho rhoInf; rhoInf "+spec.fluidDensityKgM3+"; p p; U U; CofR (0 0 0); writeControl timeStep; writeInterval 1; log true; }");
 blocks.push("physicalWallFaceFields { type forces; libs (\"libforces.so\"); patches ("+patches.wall+"); rho rhoInf; rhoInf "+spec.fluidDensityKgM3+"; p p; U U; CofR (0 0 0); writeFields true; writeControl writeTime; log false; }");
 if(spec.solver==="pimpleFoam")blocks.push("fluidMomentumIntegral { type volFieldValue; libs (\"libfieldFunctionObjects.so\"); regionType all; operation volIntegrate; fields (U); writeFields false; writeControl timeStep; writeInterval 1; }");
 return blocks.join("\n");
}
