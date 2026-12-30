import type {OpenFoamCaseSpec,OpenFoamCaseBundle,OpenFoamCaseFile,Vec3} from "@g3d/core-contracts";
import {foamHeader} from "./openFoamSystemDicts";

/** Full 360-degree structured O-grid, independent liquid/vapour phase change.
 * Source: Jahangir et al. 2019 DOI 10.1016/j.ijmultiphaseflow.2019.103085.
 * Pressure and U are the published rounded values. Temperature/nucleation and
 * upstream profile are explicit modelling assumptions, not measured. */
export const VENTURI_CAVITATION_REFS={
 bubbly:{throatVelocityMs:13.7,outletAbsPa:40000,xOverL:[.0864,.1675,.248,.3287,.409,.4902,.5719,.6532,.7348,.8165,.8977],meanVoid:[.1676,.1686,.21,.1919,.1955,.1615,.1607,.1519,.1523,.1315,.1226],nominalAreaMm2:[279.3464,346.3846,417.9854,501.5906,587.1222,685.6113,788.1762,898.0208,1015.1654,1143.868,1275.6738],vapourAreaMm2:[58.2985,78.2924,97.4515,114.8777,119.6258,120.4424,128.3063,134.7247,133.237,132.9918,129.1091]},
 reentrant:{throatVelocityMs:13.5,outletAbsPa:90000,xOverL:[.0675,.1055,.1432,.1814,.2187,.2562,.2939,.3319,.3697,.4078,.4454],meanVoid:[.0722,.0737,.0639,.0722,.0712,.077,.0814,.0734,.0488,.0483,.0323],nominalAreaMm2:[265.01,294.6764,323.2477,358.3485,392.6382,428.3879,465.6787,501.5906,545.2486,587.1222,630.7397],vapourAreaMm2:[22.4249,26.7231,27.1736,29.5552,31.1315,33.7531,36.0438,33.7009,26.3251,22.2245,17.8225]},
 liquid:{throatVelocityMs:13.7,outletAbsPa:300000,xOverL:[.0864,.1675,.248,.3287,.409,.4902,.5719,.6532,.7348,.8165,.8977],meanVoid:[],nominalAreaMm2:[],vapourAreaMm2:[]}
} as const;
export function venturiCavitationMesh(section:number,radial:number,axial:number){
 const r=.05/2,rt=.01667/2,converge=(r-rt)/Math.tan(18*Math.PI/180),diverge=(r-rt)/Math.tan(8*Math.PI/180);
 // At x=0 the diverging section begins; measured stations are x/L for L=.093 m.
 // Inlet/outlet straight extensions are a bounded explicit modelling assumption.
 const stations=[[-.15-converge,r],[-converge,r],[0,rt],[diverge,r],[diverge+.2,r]];
 const regions=[[0,1,2,3],...Array.from({length:4},(_,i)=>[i,4+i,4+(i+1)%4,(i+1)%4])];
 const fmt=(v:Vec3)=>"("+v.map(x=>Math.abs(x)<1e-14?"0":x.toPrecision(14)).join(" ")+")";
 const point=(s:number,j:number,half=false):Vec3=>{
  const [x,R]=stations[s],phi=Math.PI/4+(j%4)*Math.PI/2+(half?Math.PI/4:0),rr=j<4?.45*R:R;
  return [x,rr*Math.cos(phi),rr*Math.sin(phi)];
 };
 const vertex=(s:number,j:number)=>s*8+j,face=(q:number[])=>"("+q.join(" ")+")";
 const vertices=stations.flatMap((_,s)=>Array.from({length:8},(_,j)=>fmt(point(s,j))));
 const edges:string[]=[],blocks:string[]=[],inlet:string[]=[],outlet:string[]=[],walls:string[]=[];let cells=0;
 for(let s=0;s<stations.length;s++)for(let j=0;j<4;j++)edges.push(`arc ${vertex(s,4+j)} ${vertex(s,4+(j+1)%4)} ${fmt(point(s,4+j,true))}`);
 for(let s=0;s<stations.length-1;s++){
  // Equal axial spacing in every section, minimum two cells.
  const nz=Math.max(2,Math.round(axial*(stations[s+1][0]-stations[s][0])/(stations.at(-1)![0]-stations[0][0])));
  for(const [i,q] of regions.entries()){
   const lo=q.map(j=>vertex(s,j)),hi=q.map(j=>vertex(s+1,j)),nx=i?radial:section;
   blocks.push(`hex ${face([...lo,...hi])} (${nx} ${section} ${nz}) simpleGrading (1 1 1)`);cells+=nx*section*nz;
   if(s===0)inlet.push(face([lo[0],lo[3],lo[2],lo[1]]));
   if(s===stations.length-2)outlet.push(face(hi));
   if(i)walls.push(face([lo[1],lo[2],hi[2],hi[1]]));
  }
 }
 return {cells,min:[stations[0][0],-r,-r] as Vec3,max:[stations.at(-1)![0],r,r] as Vec3,content:`scale 1; vertices (${vertices.join("\n")}); blocks (${blocks.join("\n")}); edges (${edges.join("\n")}); boundary ( inlet {type patch; faces (${inlet.join(" ")});} outlet {type patch; faces (${outlet.join(" ")});} walls {type wall; faces (${walls.join(" ")});} ); mergePatchPairs ();`};
}
export function venturiCavitationCase(s:OpenFoamCaseSpec):OpenFoamCaseBundle{
 const v=s.cavitationVenturi;if(!v||!Object.hasOwn(VENTURI_CAVITATION_REFS,v.regime))throw Error("Explicit reviewed venturi regime required.");
 const {regime,sectionCells,radialCells,axialCells,durationS,maxDtS,vapourPressurePa,pressureHistoryIntervalS}=v;
 const ref=VENTURI_CAVITATION_REFS[regime],rho=s.fluidDensityKgM3,nu=s.kinematicViscosityM2s;
 const alphaMode=v.alphaNumericalMode??"SCALED_DEFAULT";if(alphaMode!=="SCALED_DEFAULT"&&alphaMode!=="RAW_L1_LIMITER8")throw Error("Unknown venturi alpha numerical method.");
 const rawAlpha=alphaMode==="RAW_L1_LIMITER8";
 if(s.solver!=="interPhaseChangeFoam"||s.turbulence!=="kOmegaSST"||
 ![rho,nu,vapourPressurePa,durationS,maxDtS].every(Number.isFinite)||rho<950||rho>1050||nu<=0||vapourPressurePa<=0||vapourPressurePa>=ref.outletAbsPa||
 durationS<.02||durationS>2||maxDtS<=0||maxDtS>1e-4||!Number.isInteger(sectionCells)||sectionCells<4||sectionCells>32||!Number.isInteger(radialCells)||radialCells<2||radialCells>24||
 !Number.isInteger(axialCells)||axialCells<64||axialCells>800||!/^[-_a-zA-Z0-9]{1,48}$/.test(s.caseName))throw Error("Bounded 3D venturi mesh, explicit absolute vapour pressure, time and SST phase-change solver required.");
 const U=ref.throatVelocityMs*(.01667/.05)**2;
 if(Math.abs(s.inletVelocityMs[0]-U)>1e-8||s.inletVelocityMs[1]!==0||s.inletVelocityMs[2]!==0)throw Error("Inlet velocity must match the selected published venturi case.");
 const k=1.5*(.05*U)**2,omega=Math.sqrt(k)/(.09**.25*.07*.05);
 const m=venturiCavitationMesh(sectionCells,radialCells,axialCells),files:OpenFoamCaseFile[]=[];
 if(pressureHistoryIntervalS!==undefined&&(!Number.isFinite(pressureHistoryIntervalS)||pressureHistoryIntervalS<maxDtS||durationS/pressureHistoryIntervalS<2||durationS/pressureHistoryIntervalS>129||Math.abs(durationS/pressureHistoryIntervalS-Math.round(durationS/pressureHistoryIntervalS))>1e-8))throw Error("Pressure history requires 2–129 exact output intervals, integral duration/interval and interval ≥ maximum solver step.");
 const wallPressureReference=pressureHistoryIntervalS===undefined?"":`physicalWallForce {type forces; libs ("libforces.so"); patches (walls); p p; U U; rho rho; pRef ${ref.outletAbsPa}; CofR (0 0 0); executeControl timeStep; writeControl writeTime; log true;}`;
 const file=(path:string,content:string,cls="dictionary")=>{const i=path.lastIndexOf("/");files.push({path,content:foamHeader(cls,path.slice(0,i),path.slice(i+1))+content+"\n"});};
 file("system/blockMeshDict",m.content);
 const field=(name:string,dim:string,val:string,bc:string,cls="volScalarField")=>file("0/"+name,`dimensions ${dim}; internalField uniform ${val}; boundaryField {${bc}}`,cls);
 field("U","[0 1 -1 0 0 0 0]",`(${U} 0 0)`,`inlet {type fixedValue; value uniform (${U} 0 0);} outlet {type inletOutlet; inletValue uniform (0 0 0); value uniform (${U} 0 0);} walls {type noSlip;}`,"volVectorField");
 field("p_rgh","[1 -1 -2 0 0 0 0]",String(ref.outletAbsPa),`inlet {type fixedFluxPressure; value uniform ${ref.outletAbsPa};} outlet {type fixedValue; value uniform ${ref.outletAbsPa};} walls {type fixedFluxPressure; value uniform ${ref.outletAbsPa};}`);
 field("alpha.water","[0 0 0 0 0 0 0]","1","inlet {type fixedValue; value uniform 1;} outlet {type inletOutlet; inletValue uniform 1; value uniform 1;} walls {type zeroGradient;}");
 for(const [name,dim,val,wall] of [["k","[0 2 -2 0 0 0 0]",k,"kqRWallFunction"],["omega","[0 0 -1 0 0 0 0]",omega,"omegaWallFunction"]] as const)
  field(name,dim,String(val),`inlet {type fixedValue; value uniform ${val};} outlet {type zeroGradient;} walls {type ${wall}; value uniform ${val};}`);
 field("nut","[0 2 -1 0 0 0 0]","0","inlet {type calculated; value uniform 0;} outlet {type calculated; value uniform 0;} walls {type nutkWallFunction; value uniform 0;}");
 file("constant/g","dimensions [0 1 -2 0 0 0 0]; value (0 0 0);","uniformDimensionedVectorField");
 file("constant/transportProperties",`phases (water vapour); phaseChangeTwoPhaseMixture SchnerrSauer; pSat [1 -1 -2 0 0 0 0] ${vapourPressurePa}; sigma [1 0 -2 0 0 0 0] 0.072;
 water {transportModel Newtonian; nu [0 2 -1 0 0 0 0] ${nu}; rho [1 -3 0 0 0 0 0] ${rho};}
 vapour {transportModel Newtonian; nu [0 2 -1 0 0 0 0] 0.00052; rho [1 -3 0 0 0 0 0] 0.0173;}
 SchnerrSauerCoeffs {n 1.6e13; dNuc 2e-6; Cc 1; Cv 1;}`);
 for(const name of ["turbulenceProperties","momentumTransport"])file("constant/"+name,"simulationType RAS; RAS {RASModel kOmegaSST; model kOmegaSST; turbulence on; printCoeffs on;}");
 file("system/fvSchemes","ddtSchemes {default Euler;} gradSchemes {default Gauss linear;} divSchemes {default none; div(rhoPhi,U) Gauss linearUpwind grad(U); div(phi,alpha) Gauss vanLeer; div(phirb,alpha) Gauss linear; div(phi,k) Gauss upwind; div(phi,omega) Gauss upwind; div(rhoPhi,k) Gauss upwind; div(rhoPhi,omega) Gauss upwind; div(((rho*nuEff)*dev2(T(grad(U))))) Gauss linear;} laplacianSchemes {default Gauss linear corrected;} interpolationSchemes {default linear;} snGradSchemes {default corrected;} wallDist {method meshWave;}");
 file("system/fvSolution",`solvers {"alpha.water.*" {nAlphaCorr 2; nAlphaSubCycles 1; cAlpha 1; MULESCorr yes; nLimiterIter ${rawAlpha?8:3}; solver smoothSolver; smoother symGaussSeidel; ${rawAlpha?"norm none; log 2; tolerance 1e-10;":"tolerance 1e-8;"} relTol 0;}
 "p_rgh|pcorr" {solver GAMG; smoother GaussSeidel; tolerance 1e-7; relTol 0.01;} "p_rghFinal|pcorrFinal" {solver GAMG; smoother GaussSeidel; tolerance 1e-8; relTol 0;}
 "(U|k|omega)" {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-8; relTol 0.1;} "(U|k|omega)Final" {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-8; relTol 0;}}
 PIMPLE {nOuterCorrectors 2; nCorrectors 2; nNonOrthogonalCorrectors 1; pRefCell 0; pRefValue ${ref.outletAbsPa};}`);
 const planes=ref.xOverL.map((x,i)=>`station_${i} {type surfaceFieldValue; libs ("libfieldFunctionObjects.so"); writeControl timeStep; writeInterval 10; log false; regionType sampledSurface; name plane_${i}; operation areaAverage; fields (alpha.water); writeFields false; sampledSurfaceDict {type cuttingPlane; planeType pointAndNormal; pointAndNormalDict {point (${x*.093} 0 0); normal (1 0 0);} interpolate true;}}`).join("\n");
 file("system/controlDict",`application interPhaseChangeFoam; startFrom startTime; startTime 0; stopAt endTime; endTime ${durationS}; deltaT ${maxDtS*.1}; adjustTimeStep yes; maxDeltaT ${maxDtS}; maxCo 0.3; maxAlphaCo 0.3; writeControl adjustableRunTime; writeInterval ${pressureHistoryIntervalS??durationS/4}; purgeWrite 0; writeFormat ascii; writePrecision 12; writeCompression off; timeFormat general; timePrecision 12; runTimeModifiable false; functions {${planes} ${wallPressureReference}}`);
 files.push({path:"venturiBenchmark.json",content:JSON.stringify({method:"3D_FVM_ISOTHERMAL_SCHNERR_SAUER",status:"HOLD_EXPERIMENTAL_PHASE_AVERAGE_AND_ACOUSTIC_COLLAPSE",referenceDoi:"10.4121/uuid:1c4fdb71-94ed-4e24-a80e-2fec718c78c1",paperDoi:"10.1016/j.ijmultiphaseflow.2019.103085",regime,reference:ref,quantityBasis:"Area-weighted integral of void fraction divided by measured nominal area (distinct from the dataset meanVoid).",sourceMeasuredLengthM:.093,computedSigma:(ref.outletAbsPa-vapourPressurePa)/(.5*rho*ref.throatVelocityMs**2),mesh:{sectionCells,radialCells,axialCells,cells:m.cells},durationS,maxDtS,vapourPressurePa,...(rawAlpha?{alphaNumericalMode:alphaMode,alphaNumericalControls:{norm:"none",rawL1ToleranceM3s:1e-10,limiterIterations:8,localStorageRatioLimit:1e-6,qualification:"CANDIDATE_NUMERICAL_CONTROL_PHYSICAL_HOLD"}}:{}),pressureHistory:pressureHistoryIntervalS===undefined?null:{intervalS:pressureHistoryIntervalS,pressureBasis:"Absolute p minus explicit outlet reference; not external operating differential",pressureReferencePa:ref.outletAbsPa,gravityZero:true,patch:"walls"},modelAssumptions:"Assumed 20 C water, uniform velocity/turbulence inlet instead of measured developed profile, explicit upstream/downstream extensions, default Schnerr-Sauer nucleation, no compressibility or thermal flashing; onset not independently bracketed."},null,2)});
 files.push({path:"Allrun",content:"#!/bin/sh\nset -e\nblockMesh\ncheckMesh -allTopology -allGeometry\ninterPhaseChangeFoam\n"});
 return {caseName:s.caseName,stlFilename:"",reynoldsNumber:ref.throatVelocityMs*.01667/nu,cellEstimate:m.cells,domainMin:m.min,domainMax:m.max,files};
}
