import type {OpenFoamCaseBundle,OpenFoamCaseSpec,OpenFoamCaseFile} from "@g3d/core-contracts";
import {foamHeader} from "./openFoamSystemDicts";
/** 3D periodic-box VOF transport control: imposed uniform axial flow, slip walls,
 * zero gravity and capillary forces; advected sharp density plug. Not plant slug formation. */
export function vofPlugControlCase(s:OpenFoamCaseSpec):OpenFoamCaseBundle{
 const v=s.vofPlugControl;if(!v)throw Error("Explicit VOF plug control geometry required.");
 const {lengthM:L,widthM:W,nx,crossCells:n,startM:a,endM:b,dtS:dt,gasDensityKgM3:rg,gasNuM2s:nug}=v;
 const U=s.inletVelocityMs[0],rho=s.fluidDensityKgM3,nu=s.kinematicViscosityM2s,it=s.maxIterations;
 if(s.solver!=="interFoam"||s.turbulence!=="laminar"||s.inletVelocityMs[1]!==0||s.inletVelocityMs[2]!==0||
 ![L,W,nx,n,a,b,dt,rg,nug,U,rho,nu,it].every(v=>typeof v==="number"&&Number.isFinite(v))||L<=0||W<=0||L<4*W||!Number.isInteger(nx)||nx<20||nx>200||
 !Number.isInteger(n)||n<2||n>10||a<=0||b<=a||b>=L||dt<=0||U<=0||rg<=0||rho<=rg||nu<=0||nug<=0||!Number.isInteger(it)||it!<10||it!>2000||
 U*dt/(L/nx)>.25||b+U*dt*it!>=L||Math.abs(a/L*nx-Math.round(a/L*nx))>1e-8||Math.abs(b/L*nx-Math.round(b/L*nx))>1e-8||
 !/^[A-Za-z0-9_-]{1,48}$/.test(s.caseName))throw Error("VOF control requires a non-wrapping grid-aligned plug, bounded explicit 3D grid, phase properties and Courant ≤0.25.");
 const files:OpenFoamCaseFile[]=[];
 const file=(path:string,content:string,cls="dictionary")=>{const i=path.lastIndexOf("/");files.push({path,content:foamHeader(cls,path.slice(0,i),path.slice(i+1))+content+"\n"});};
 file("system/blockMeshDict",`
scale 1;
vertices ((0 0 0) (${L} 0 0) (${L} ${W} 0) (0 ${W} 0) (0 0 ${W}) (${L} 0 ${W}) (${L} ${W} ${W}) (0 ${W} ${W}));
blocks (hex (0 1 2 3 4 5 6 7) (${nx} ${n} ${n}) simpleGrading (1 1 1));
edges ();
boundary (
 inlet {type cyclic; neighbourPatch outlet; faces ((0 4 7 3));}
 outlet {type cyclic; neighbourPatch inlet; faces ((1 2 6 5));}
 walls {type wall; faces ((0 1 5 4)(3 7 6 2)(0 3 2 1)(4 5 6 7));}
);
mergePatchPairs (); `);
 const cyclic="inlet {type cyclic;} outlet {type cyclic;}";
 file("0/U",`dimensions [0 1 -1 0 0 0 0]; internalField uniform (${U} 0 0); boundaryField {${cyclic} walls {type slip;}}`,"volVectorField");
 file("0/p_rgh",`dimensions [1 -1 -2 0 0 0 0]; internalField uniform 0; boundaryField {${cyclic} walls {type zeroGradient;}}`,"volScalarField");
 file("0/alpha.water",`dimensions [0 0 0 0 0 0 0]; internalField uniform 0; boundaryField {${cyclic} walls {type zeroGradient;}}`,"volScalarField");
 file("constant/g","dimensions [0 1 -2 0 0 0 0]; value (0 0 0);","uniformDimensionedVectorField");
 file("constant/transportProperties",`phases (water air); water {transportModel Newtonian; nu [0 2 -1 0 0 0 0] ${nu}; rho [1 -3 0 0 0 0 0] ${rho};} air {transportModel Newtonian; nu [0 2 -1 0 0 0 0] ${nug}; rho [1 -3 0 0 0 0 0] ${rg};} sigma [1 0 -2 0 0 0 0] 0;`);
 file("constant/turbulenceProperties","simulationType laminar;");
 file("constant/momentumTransport","simulationType laminar;");
 file("system/setFieldsDict",`defaultFieldValues (volScalarFieldValue alpha.water 0); regions (boxToCell {box (${a} 0 0) (${b} ${W} ${W}); fieldValues (volScalarFieldValue alpha.water 1);});`);
 file("system/controlDict",`application interFoam; startFrom startTime; startTime 0; stopAt endTime; endTime ${dt*it!}; deltaT ${dt}; adjustTimeStep no; maxCo 0.25; maxAlphaCo 0.25; writeControl timeStep; writeInterval ${it}; purgeWrite 0; writeFormat ascii; writePrecision 14; writeCompression off; timeFormat general; timePrecision 12; runTimeModifiable false;`);
 file("system/fvSchemes","ddtSchemes {default Euler;} gradSchemes {default Gauss linear;} divSchemes {default none; div(rhoPhi,U) Gauss linearUpwind grad(U); div(phi,alpha) Gauss vanLeer; div(phirb,alpha) Gauss linear; div(((rho*nuEff)*dev2(T(grad(U))))) Gauss linear;} laplacianSchemes {default Gauss linear corrected;} interpolationSchemes {default linear;} snGradSchemes {default corrected;} wallDist {method meshWave;}");
 file("system/fvSolution",`solvers {"alpha.water.*" {nAlphaCorr 2; nAlphaSubCycles 1; cAlpha 1; MULESCorr yes; nLimiterIter 3; solver smoothSolver; smoother symGaussSeidel; tolerance 1e-10; relTol 0;}
 "p_rgh|pcorr" {solver GAMG; tolerance 1e-10; relTol 0; smoother GaussSeidel;} "p_rghFinal|pcorrFinal" {solver GAMG; tolerance 1e-10; relTol 0; smoother GaussSeidel;}
 U {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-10; relTol 0;} UFinal {$U; relTol 0;}}
 PIMPLE {nOuterCorrectors 1; nCorrectors 2; nNonOrthogonalCorrectors 0; pRefCell 0; pRefValue 0;}`);
 files.push({path:"vofPlugReference.json",content:JSON.stringify({method:"VOF_PERIODIC_3D_PLUG_ADVECTION_CONTROL",status:"HOLD_REAL_SLUG_AND_PHASE_CHANGE",geometry:v,velocityMs:U,liquidDensityKgM3:rho,liquidNuM2s:nu,steps:it,durationS:dt*it!,initialVolumeM3:(b-a)*W*W,expectedCentroidM:(a+b)/2+U*dt*it!,gravityM2s:0,surfaceTensionNm:0,limitations:"Slip walls and imposed uniform velocity, no physical slug formation, pressure impulses, phase-change or fatigue"},null,2)});
 files.push({path:"Allrun",content:"#!/bin/sh\nset -e\nblockMesh\ncheckMesh -allTopology -allGeometry\nsetFields\ninterFoam\n"});
 return {caseName:s.caseName,stlFilename:"",reynoldsNumber:U*W/nu,cellEstimate:nx*n*n,domainMin:[0,0,0],domainMax:[L,W,W],files};
}
