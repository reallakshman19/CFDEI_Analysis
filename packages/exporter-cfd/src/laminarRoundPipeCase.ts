import type {OpenFoamCaseBundle,OpenFoamCaseSpec,OpenFoamCaseFile} from "@g3d/core-contracts";
import {foamHeader} from "./openFoamSystemDicts";
/** Explicit axisymmetric wedge FVM benchmark. Specified mean velocity sets the pressure gradient,
 * not an undeveloped uniform inlet; actual mean and shear must be recovered independently. */
export function laminarRoundPipeCase(s:OpenFoamCaseSpec):OpenFoamCaseBundle {
 const D=(s.pipeIdMm??NaN)/1000,L=s.channelLengthM??NaN,nx=s.channelNx??NaN,nr=s.channelNy??NaN;
 const nu=s.kinematicViscosityM2s,U=s.inletVelocityMs[0],rho=s.fluidDensityKgM3,it=s.maxIterations??NaN;
 if(![D,L,nu,U,rho].every(v=>Number.isFinite(v)&&v>0)||L<10*D||U*D/nu>1000||s.solver!=="simpleFoam"||s.turbulence!=="laminar"||s.inletVelocityMs.slice(1).some(v=>v!==0)||!Number.isInteger(nx)||nx<16||nx>200||!Number.isInteger(nr)||nr<8||nr>100||!Number.isInteger(it)||it<10||it>5000)throw Error("Round-pipe benchmark requires explicit developed laminar Re<=1000, positive bore and length, bounded grid, simpleFoam.");
 if(!/^[A-Za-z0-9_-]{1,48}$/.test(s.caseName))throw Error("Invalid benchmark case name.");
 const R=D/2,theta=2.5*Math.PI/180,y=R*Math.cos(theta),z=R*Math.sin(theta),gradKin=32*nu*U/D**2,deltaP=gradKin*L,files:OpenFoamCaseFile[]=[];
 const file=(path:string,body:string,cls="dictionary")=>{const p=path.lastIndexOf("/");files.push({path,content:foamHeader(cls,path.slice(0,p),path.slice(p+1))+body+"\n"});};
 file("system/blockMeshDict",`
 scale 1;
 vertices ((0 0 0) (${L} 0 0) (${L} ${y} ${-z}) (0 ${y} ${-z}) (${L} ${y} ${z}) (0 ${y} ${z}));
 blocks (hex (0 1 2 3 0 1 4 5) (${nx} ${nr} 1) simpleGrading (1 1 1));
 edges ();
 boundary (
 inlet {type patch; faces ((0 0 5 3));}
 outlet {type patch; faces ((1 2 4 1));}
 pipeWall {type wall; faces ((3 5 4 2));}
 wedgeMinus {type wedge; faces ((0 3 2 1));}
 wedgePlus {type wedge; faces ((0 1 4 5));}
 axis {type empty; faces ((0 1 1 0));}
 );
 mergePatchPairs ();`);
 const wedge="wedgeMinus {type wedge;} wedgePlus {type wedge;} axis {type empty;}";
 file("0/U",`dimensions [0 1 -1 0 0 0 0]; internalField uniform (${U} 0 0);
 boundaryField {inlet {type pressureInletOutletVelocity; value uniform (${U} 0 0);} outlet {type pressureInletOutletVelocity; value uniform (${U} 0 0);} pipeWall {type fixedValue; value uniform (0 0 0);} ${wedge}}`,"volVectorField");
 file("0/p",`dimensions [0 2 -2 0 0 0 0]; internalField uniform ${deltaP/2};
 boundaryField {inlet {type fixedValue; value uniform ${deltaP};} outlet {type fixedValue; value uniform 0;} pipeWall {type zeroGradient;} ${wedge}}`,"volScalarField");
 file("constant/transportProperties",`transportModel Newtonian; nu [0 2 -1 0 0 0 0] ${nu};`);
 file("constant/turbulenceProperties","simulationType laminar;");
 file("constant/momentumTransport","simulationType laminar;");
 file("system/controlDict",`application simpleFoam; startFrom startTime; startTime 0; stopAt endTime; endTime ${it}; deltaT 1; writeControl timeStep; writeInterval ${it}; purgeWrite 0; writeFormat ascii; writePrecision 12; writeCompression off; timeFormat general; timePrecision 8; runTimeModifiable false;`);
 file("system/fvSchemes","ddtSchemes {default steadyState;} gradSchemes {default Gauss linear;} divSchemes {default none; div(phi,U) bounded Gauss linearUpwind grad(U); div((nuEff*dev2(T(grad(U))))) Gauss linear; div((nu*dev2(T(grad(U))))) Gauss linear;} laplacianSchemes {default Gauss linear corrected;} interpolationSchemes {default linear;} snGradSchemes {default corrected;} wallDist {method meshWave;}");
 file("system/fvSolution","solvers {p {solver GAMG; tolerance 1e-10; relTol 0.01; smoother GaussSeidel;} U {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-10; relTol 0.01;}} SIMPLE {nNonOrthogonalCorrectors 0;} relaxationFactors {fields {p 0.3;} equations {U 0.7;}}");
 files.push({path:"round_pipe_reference.json",content:JSON.stringify({diameterM:D,lengthM:L,nx,nr,nu,densityKgM3:rho,referenceMeanMs:U,wedgeHalfAngleDeg:2.5,method:"Hagen-Poiseuille; pressure is kinematic in solver."},null,2)});
 return {caseName:s.caseName,stlFilename:"",reynoldsNumber:U*D/nu,cellEstimate:nx*nr,domainMin:[0,0,-z],domainMax:[L,R,z],files};
}
