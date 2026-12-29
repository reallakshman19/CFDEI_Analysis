import type {OpenFoamCaseBundle,OpenFoamCaseSpec,OpenFoamCaseFile} from "@g3d/core-contracts";
import {foamHeader} from "./openFoamSystemDicts";
/** Explicit laminar plate-flow benchmark. No STL/snappy approximation: the authored
 * length, gap and grid enter the volume directly. Couette uses periodic X;
 * Poiseuille uses prescribed parabolic inlet and fixed pressure outlet. */
export function channelCase(s:OpenFoamCaseSpec):OpenFoamCaseBundle{
 const {channelKind:kind,channelLengthM:L,channelGapM:H,channelNx:nx,channelNy:ny}=s;
 const startup=kind==="couette_startup",dt=s.channelTimeStepS;
 const nu=s.kinematicViscosityM2s,U=s.inletVelocityMs[0],rho=s.fluidDensityKgM3,it=s.maxIterations;
 if(!["couette","poiseuille","couette_startup"].includes(kind??"")||![L,H,nu,U,rho].every(v=>Number.isFinite(v)&&v!>0)||L!<4*H!||!Number.isInteger(nx)||nx!<4||nx!>200||!Number.isInteger(ny)||ny!<8||ny!>100||!Number.isInteger(it)||it!<10||it!>5000||s.solver!==(startup?"pimpleFoam":"simpleFoam")||(startup&&(!Number.isFinite(dt)||dt!<=0||dt!>H!**2/nu/10))||s.turbulence!=="laminar"||s.inletVelocityMs[1]!==0||s.inletVelocityMs[2]!==0)throw Error("Channel benchmark requires explicit positive laminar X-flow, L >= 4 gap, simpleFoam for steady or pimpleFoam with explicit bounded time step for startup, and bounded grid/iterations.");
 const name=s.caseName;if(!/^[A-Za-z0-9_-]{1,48}$/.test(name))throw Error("Channel case name must contain 1–48 safe characters.");
 const depth=H!/10,cyclic=kind==="couette"||startup,files:OpenFoamCaseFile[]=[];
 const file=(path:string,body:string,cls="dictionary")=>{const pos=path.lastIndexOf("/");files.push({path,content:foamHeader(cls,path.slice(0,pos),path.slice(pos+1))+body+"\n"});};
 const topo=(neighbor:string)=>cyclic?"type cyclic; neighbourPatch "+neighbor+";":"type patch;";
 file("system/blockMeshDict",`
scale 1;
vertices ((0 0 0) (${L} 0 0) (${L} ${H} 0) (0 ${H} 0) (0 0 ${depth}) (${L} 0 ${depth}) (${L} ${H} ${depth}) (0 ${H} ${depth}));
blocks (hex (0 1 2 3 4 5 6 7) (${nx} ${ny} 1) simpleGrading (1 1 1));
edges ();
boundary (
 inlet {${topo("outlet")} faces ((0 4 7 3));}
 outlet {${topo("inlet")} faces ((1 2 6 5));}
 lower {type wall; faces ((0 1 5 4));}
 upper {type wall; faces ((3 7 6 2));}
 sides {type empty; faces ((0 3 2 1)(4 5 6 7));}
);
mergePatchPairs ();`);
 const profile=Array.from({length:ny!},(_,i)=>{const y=(i+.5)/ny!;return `(${(6*U*y*(1-y)).toPrecision(14)} 0 0)`;}).join(" ");
 file("0/U",`dimensions [0 1 -1 0 0 0 0]; internalField uniform (${startup?0:U} 0 0);
boundaryField {inlet {${cyclic?"type cyclic;":`type fixedValue; value nonuniform List<vector> ${ny} (${profile});`}} outlet {${cyclic?"type cyclic;":"type zeroGradient;"}} lower {type fixedValue; value uniform (0 0 0);} upper {type fixedValue; value uniform (${cyclic?U:0} 0 0);} sides {type empty;}}`,"volVectorField");
 file("0/p",`dimensions [0 2 -2 0 0 0 0]; internalField uniform 0;
boundaryField {inlet {type ${cyclic?"cyclic":"zeroGradient"};} outlet {${cyclic?"type cyclic;":"type fixedValue; value uniform 0;"}} lower {type zeroGradient;} upper {type zeroGradient;} sides {type empty;}}`,"volScalarField");
 file("constant/transportProperties",`transportModel Newtonian; nu [0 2 -1 0 0 0 0] ${nu};`);
 file("constant/turbulenceProperties","simulationType laminar;");
 file("constant/momentumTransport","simulationType laminar;");
 file("system/controlDict",`application ${s.solver}; startFrom startTime; startTime 0; stopAt endTime; endTime ${startup?it!*dt!:it}; deltaT ${startup?dt:1}; writeControl timeStep; writeInterval ${it}; purgeWrite 0; writeFormat ascii; writePrecision 14; writeCompression off; timeFormat general; timePrecision 12; runTimeModifiable false;${startup?`
functions { lowerWallForce { type forces; libs ("libforces.so"); patches (lower); rho rhoInf; rhoInf ${rho}; CofR (0 0 0); p p; U U; writeControl timeStep; writeInterval 1; log true; } }`:""}`);
 file("system/fvSchemes",`ddtSchemes {default ${startup?"Euler":"steadyState"};} gradSchemes {default Gauss linear;} divSchemes {default none; div(phi,U) bounded Gauss linearUpwind grad(U); div((nuEff*dev2(T(grad(U))))) Gauss linear; div((nu*dev2(T(grad(U))))) Gauss linear;} laplacianSchemes {default Gauss linear corrected;} interpolationSchemes {default linear;} snGradSchemes {default corrected;} wallDist {method meshWave;}`);
 file("system/fvSolution",startup?
 `solvers {p {solver GAMG; tolerance 1e-12; relTol 0; smoother GaussSeidel;} pFinal {$p; relTol 0;} U {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-12; relTol 0;} UFinal {$U; relTol 0;}} PIMPLE {nOuterCorrectors 1; nCorrectors 2; nNonOrthogonalCorrectors 0; pRefCell 0; pRefValue 0;}`:
 "solvers {p {solver GAMG; tolerance 1e-10; relTol 0.01; smoother GaussSeidel;} U {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-10; relTol 0.01;}} SIMPLE {nNonOrthogonalCorrectors 0; pRefCell 0; pRefValue 0;} relaxationFactors {fields {p 0.3;} equations {U 0.7;}}");
 const expected={kind,lengthM:L,gapM:H,nx,ny,nu,densityKgM3:rho,UrefMs:U,expectedMeanVelocityMs:cyclic?U/2:U,expectedPressureGradientPaM:cyclic?0:12*rho*nu*U/H!**2,expectedWallShearPa:rho*nu*U/H!*(cyclic?1:6),method:"Analytical plane laminar flow; FVM result must be independently checked."};
 files.push({path:"channel_reference.json",content:JSON.stringify(startup?{...expected,method:"Laminar Couette startup; transient signed lower wall force requires independent verification.",timeStepS:dt,steps:it,lowerWallAreaM2:L!*depth,expectedSteadyForceN:rho*nu*U/H!*L!*depth}:expected,null,2)});
 return {caseName:name,stlFilename:"",reynoldsNumber:U*H!/nu,cellEstimate:nx!*ny!,domainMin:[0,0,0],domainMax:[L!,H!,depth],files};
}
