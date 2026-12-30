import type {OpenFoamCaseBundle,OpenFoamCaseSpec,OpenFoamCaseFile} from "@g3d/core-contracts";
import {foamHeader} from "./openFoamSystemDicts";
import {MOHMMED_SLUG_SOURCE,MOHMMED_PROBE_STATIONS,mohmmedChordLayout,mohmmedChordFunction} from "./mohmmedSlugSource";

/** Full circular 3D stratified co-current inlet, not an initialized slug or imposed plug.
 * Published WASP chapter 3 conditions; finite length/time and inlet plate omission remain holds.
 */
export interface StratifiedSlugSettings {
 sourceCase?:"MOHMMED_81D_MIDDLE";
 lengthM:number; diameterM:number; axialCells:number; sectionCells:number; radialCells:number;
 superficialLiquidMs:number; superficialGasMs:number; gasDensityKgM3:number; gasNuM2s:number;
 surfaceTensionNm:number; durationS:number; maxDtS:number; perturbationMs:number;
}
export const WASP_SLUG_CONTROL:StratifiedSlugSettings={
 lengthM:8,diameterM:.078,axialCells:160,sectionCells:6,radialCells:4,
 superficialLiquidMs:.611,superficialGasMs:4.64,gasDensityKgM3:1.18,gasNuM2s:1.83e-5/1.18,
 surfaceTensionNm:.037,durationS:8,maxDtS:.002,perturbationMs:0,
};
const stations=[.76,1.46,2.86,3.56,5.01,5.695,6.995,13.319,14.392,20.574,26.62,27.22,34.548,35.105];
const sourceRef={
 doi:"10.25560/25748",source:"Lu, 2015, WASP benchmark §3.2 / §3.3.1.2 / Table 3.1 / Table 3.4",
 diameterM:.078,lengthM:37,superficialLiquidMs:.611,superficialGasMs:4.64,initialHoldup:.5,
 liquidDensityKgM3:997.1,liquidDynamicViscosityPaS:.00098,gasDensityKgM3:1.18,gasDynamicViscosityPaS:1.83e-5,
 surfaceTensionNm:.037,measurementSamplingHz:500,measurementDurationS:300,
 observedFirstSlugsM:2.86,observedFrequencyPeakApproxM:5,developedAfterApproxM:20,
 observations:[{stationM:2.86,approxFrequencyHz:.4},{stationM:3.56,approxFrequencyHz:.55}],
 thresholdForPriorFvmComparison:.7,velocityDiscrimination:"front faster than jL+jG",
};
const safe=(x:number)=>Math.abs(x)<1e-14?"0":x.toPrecision(13);

function mesh(g:StratifiedSlugSettings){
 const {lengthM:L,diameterM:D,sectionCells:n,radialCells:m,axialCells:nx}=g,r=D/2,a=.45*r/Math.sqrt(2),dx=L/nx;
 const observed=(g.sourceCase==="MOHMMED_81D_MIDDLE"?MOHMMED_PROBE_STATIONS:stations).filter(x=>x>dx/2&&x<L-dx/2);
 const rings=[0,...observed.flatMap(x=>[x-dx/2,x+dx/2]),L];
 if(rings.some((x,i)=>i>0&&x<=rings[i-1]))throw Error("Axial resolution too coarse for distinct source stations.");
 const angles=[0,Math.PI/4,3*Math.PI/4,Math.PI,5*Math.PI/4,7*Math.PI/4];
 const inner=[[a,0],[a,a],[-a,a],[-a,0],[-a,-a],[a,-a]];
 const cross=[...inner,...angles.map(t=>[r*Math.cos(t),r*Math.sin(t)])];
 // Coordinate y is vertical, z lateral. These six sectors share an exact split y=0.
 // Rotate the cross-section coordinates so ring vertex order is outward in +x.
 const p=(x:number,q:number[])=>"("+[x,q[1],-q[0]].map(safe).join(" ")+")";
 const verts=rings.flatMap(x=>cross.map(q=>p(x,q)));
 const regions=[[0,1,2,3],[3,4,5,0],...angles.map((_,i)=>[i,6+i,6+(i+1)%6,(i+1)%6])];
 const id=(s:number,j:number)=>s*cross.length+j;
 const f=(x:number[])=>"("+x.join(" ")+")";
 const air:string[]=[],water:string[]=[],outlet:string[]=[],wall:string[]=[],edges:string[]=[],blocks:string[]=[];
 for(let s=0;s<rings.length;s++)for(let i=0;i<6;i++){
  const b=i===5?2*Math.PI:angles[i+1],t=.5*(angles[i]+b);
  edges.push("arc "+id(s,6+i)+" "+id(s,6+(i+1)%6)+" "+p(rings[s],[r*Math.cos(t),r*Math.sin(t)]));
 }
 let cells=0;
 for(let s=0;s<rings.length-1;s++){
  const probe=s%2===1&&s<rings.length-2?(s-1)/2:undefined;
  const nz=probe===undefined?Math.max(1,Math.round((rings[s+1]-rings[s])/dx)):1;
  regions.forEach((q,i)=>{
   const lo=q.map(j=>id(s,j)),hi=q.map(j=>id(s+1,j));
   const ni=i<2?n/2:m,nj=i<2?n:(i===3||i===6?n:n/2);
   cells+=ni*nj*nz;
   blocks.push("hex "+f([...lo,...hi])+(probe===undefined?"":" slugStation"+probe)+" ("+[ni,nj,nz].join(" ")+") simpleGrading (1 1 1)");
   const isAir=i===0||(i>=2&&i<=4);
   if(s===0)(isAir?air:water).push(f([lo[0],lo[3],lo[2],lo[1]]));
   if(s===rings.length-2)outlet.push(f(hi));
   if(i>=2)wall.push(f([lo[1],lo[2],hi[2],hi[1]]));
  });
 }
 return {cells,observed,probeWidthM:dx,content:`scale 1;
vertices (\n${verts.join("\n")}\n);
blocks (\n${blocks.join("\n")}\n);
edges (\n${edges.join("\n")}\n);
boundary (
 inletAir {type patch; faces (${air.join(" ")});}
 inletWater {type patch; faces (${water.join(" ")});}
 outlet {type patch; faces (${outlet.join(" ")});}
 walls {type wall; faces (${wall.join(" ")});}
);
mergePatchPairs ();`};
}

export function stratifiedSlugCase(s:OpenFoamCaseSpec,g:StratifiedSlugSettings):OpenFoamCaseBundle {
 const {lengthM:L,diameterM:D,axialCells:nx,sectionCells:n,radialCells:m,superficialLiquidMs:jl,superficialGasMs:jg,
  gasDensityKgM3:rg,gasNuM2s:nug,surfaceTensionNm:sigma,durationS:T,maxDtS:dt,perturbationMs:seed}=g;
 const rl=s.fluidDensityKgM3,nul=s.kinematicViscosityM2s,Um=jl+jg;
 const {sourceCase,...numeric}=g;
 if((sourceCase!==undefined&&sourceCase!=="MOHMMED_81D_MIDDLE")||!Object.values(numeric).every(Number.isFinite)||![rl,nul].every(Number.isFinite)||s.solver!=="interFoam"||
   s.turbulence!=="kOmegaSST"||L<4||L>37||D<.02||D>.3||!Number.isInteger(nx)||nx<80||nx>800||
   !Number.isInteger(n)||n<4||n>24||n%2!==0||!Number.isInteger(m)||m<2||m>12||jl<=0||jg<=0||
   rg<=0||rl<=rg||nug<=0||nul<=0||sigma<=0||T<1||T>300||dt<=0||dt>.005||
   seed<0||seed>Math.min(.05,.01*Um)||2*Math.max(jl,jg)*dt/(L/nx)>.5||
   !/^[A-Za-z0-9_-]{1,48}$/.test(s.caseName))throw Error("Bounded 3D round-pipe stratified RANS/VOF controls, positive fluid properties and explicit time controls required.");
 const meshResult=mesh(g);
 const mohmmed=sourceCase==="MOHMMED_81D_MIDDLE";
 if(mohmmed&&!MOHMMED_PROBE_STATIONS.slice(2,5).every(x=>meshResult.observed.includes(x)))throw Error("Source station and both flanking monitors must remain inside the pipe.");
 const chord=mohmmed?mohmmedChordLayout(D,meshResult.observed):null;
 if(meshResult.cells>2500000)throw Error("Slug case exceeds 2.5 million cells.");
 const files:OpenFoamCaseFile[]=[];
 const put=(path:string,body:string,cls="dictionary")=>{const i=path.lastIndexOf("/");files.push({path,content:foamHeader(cls,path.slice(0,i),path.slice(i+1))+body+"\n"});};
 put("system/blockMeshDict",meshResult.content);
 const fields=(dim:string,init:string,air:string,water:string,outlet:string,wall:string)=>
 `dimensions ${dim}; internalField uniform ${init}; boundaryField {inletAir {${air}} inletWater {${water}} outlet {${outlet}} walls {${wall}}}`;
 put("0/U",fields("[0 1 -1 0 0 0 0]",`(${2*jg} 0 0)`,`type fixedValue; value uniform (${2*jg} 0 0);`,
  `type fixedValue; value uniform (${2*jl} 0 0);`,"type pressureInletOutletVelocity; value uniform (0 0 0);","type noSlip;"),"volVectorField");
 put("0/alpha.water",fields("[0 0 0 0 0 0 0]","0","type fixedValue; value uniform 0;","type fixedValue; value uniform 1;",
  "type inletOutlet; inletValue uniform 0; value uniform 0;","type zeroGradient;"),"volScalarField");
 put("0/p_rgh",fields("[1 -1 -2 0 0 0 0]","0","type fixedFluxPressure; value uniform 0;","type fixedFluxPressure; value uniform 0;",
  "type fixedValue; value uniform 0;","type fixedFluxPressure; value uniform 0;"),"volScalarField");
 const k=(u:number)=>1.5*(.05*u)**2,w=(u:number)=>Math.sqrt(k(u))/(.09**.25*.07*D);
 const tField=(name:string,dim:string,get:(v:number)=>number,wall:string)=>{
  put("0/"+name,fields(dim,safe(get(2*jg)),`type fixedValue; value uniform ${safe(get(2*jg))};`,`type fixedValue; value uniform ${safe(get(2*jl))};`,`type inletOutlet; inletValue uniform ${safe(get(2*jg))}; value uniform ${safe(get(2*jg))};`,wall),"volScalarField");};
 tField("k","[0 2 -2 0 0 0 0]",k,"type kqRWallFunction; value uniform 1e-8;");
 tField("omega","[0 0 -1 0 0 0 0]",w,"type omegaWallFunction; value uniform 1;");
 put("0/nut",fields("[0 2 -1 0 0 0 0]","0","type calculated; value uniform 0;","type calculated; value uniform 0;",
  "type calculated; value uniform 0;","type nutkWallFunction; value uniform 0;"),"volScalarField");
 // Homogeneous lower/upper layers only. Optional bounded transverse velocity seed is not a slug.
 const lower=`boxToCell {box (0 ${-D} ${-D}) (${L} 0 ${D}); fieldValues (volScalarFieldValue alpha.water 1 volVectorFieldValue U (${2*jl} 0 0) volScalarFieldValue k ${safe(k(2*jl))} volScalarFieldValue omega ${safe(w(2*jl))});}`;
 const seedBox=seed===0?"":`boxToCell {box (${D} ${-D/8} ${-D}) (${2*D} 0 ${D}); fieldValues (volVectorFieldValue U (${2*jl} ${seed} 0));}`;
 put("system/setFieldsDict",`defaultFieldValues (volScalarFieldValue alpha.water 0 volVectorFieldValue U (${2*jg} 0 0)); regions (${lower} ${seedBox});`);
 put("constant/g","dimensions [0 1 -2 0 0 0 0]; value (0 -9.81 0);","uniformDimensionedVectorField");
 put("constant/transportProperties",`phases (water air); water {transportModel Newtonian; nu [0 2 -1 0 0 0 0] ${nul}; rho [1 -3 0 0 0 0 0] ${rl};} air {transportModel Newtonian; nu [0 2 -1 0 0 0 0] ${nug}; rho [1 -3 0 0 0 0 0] ${rg};} sigma [1 0 -2 0 0 0 0] ${sigma};`);
 const ras="simulationType RAS; RAS {RASModel kOmegaSST; model kOmegaSST; turbulence on; printCoeffs on;}";
 put("constant/momentumTransport",ras);put("constant/turbulenceProperties",ras);
 const monitors=meshResult.observed.map((_,i)=>`station${i} {type volFieldValue; libs (fieldFunctionObjects); regionType cellZone; name slugStation${i}; operation volAverage; fields (alpha.water); writeFields false; executeControl timeStep; executeInterval 1; writeControl timeStep; writeInterval 1;}`).join("\n");
 const flux=["inletAir","inletWater","outlet"].map(name=>`${name}Flux {type surfaceFieldValue; libs (fieldFunctionObjects); regionType patch; name ${name}; operation sum; fields (phi); writeFields false; executeControl timeStep; writeControl timeStep; writeInterval 1;}`).join("\n");
 put("system/controlDict",`application interFoam; startFrom startTime; startTime 0; stopAt endTime; endTime ${T}; deltaT ${dt}; adjustTimeStep yes; maxCo 0.4; maxAlphaCo 0.3; maxDeltaT ${dt}; writeControl adjustableRunTime; writeInterval ${T/4}; purgeWrite 0; writeFormat ascii; writePrecision 12; writeCompression off; timeFormat general; timePrecision 12; runTimeModifiable false;
 functions { ${monitors} \n ${flux}${chord?"\n"+mohmmedChordFunction(chord):""} }`);
 put("system/fvSchemes","ddtSchemes {default Euler;} gradSchemes {default Gauss linear;} divSchemes {default none; div(rhoPhi,U) Gauss limitedLinearV 1; div(phi,alpha) Gauss vanLeer; div(phirb,alpha) Gauss linear; div(((rho*nuEff)*dev2(T(grad(U))))) Gauss linear; div(rhoPhi,k) Gauss upwind; div(rhoPhi,omega) Gauss upwind; div(phi,k) Gauss upwind; div(phi,omega) Gauss upwind;} laplacianSchemes {default Gauss linear corrected;} interpolationSchemes {default linear;} snGradSchemes {default corrected;} wallDist {method meshWave;}");
 put("system/fvSolution",`solvers {"alpha.water.*" {nAlphaCorr 2; nAlphaSubCycles 1; cAlpha 1; MULESCorr yes; nLimiterIter 3; solver smoothSolver; smoother symGaussSeidel; tolerance 1e-9; relTol 0;}
 "p_rgh|pcorr" {solver GAMG; tolerance 1e-8; relTol 0.02; smoother GaussSeidel;} "p_rghFinal|pcorrFinal" {solver GAMG; tolerance 1e-8; relTol 0; smoother GaussSeidel;}
 "U|k|omega" {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-8; relTol 0.02;} "UFinal|kFinal|omegaFinal" {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-8; relTol 0;}}
 PIMPLE {nOuterCorrectors 1; nCorrectors 2; nNonOrthogonalCorrectors 1; pRefCell 0; pRefValue 0;}`);
 files.push({path:"Allrun",content:'#!/bin/sh\nset -e\nblockMesh\ncheckMesh -allTopology -allGeometry > log.checkMesh 2>&1\ngrep -F "Mesh OK" log.checkMesh\nsetFields\ninterFoam\n'});
 const sourceMatched=([
  [D,sourceRef.diameterM],[jl,sourceRef.superficialLiquidMs],[jg,sourceRef.superficialGasMs],
  [rl,sourceRef.liquidDensityKgM3],[rl*nul,sourceRef.liquidDynamicViscosityPaS],
  [rg,sourceRef.gasDensityKgM3],[rg*nug,sourceRef.gasDynamicViscosityPaS],[sigma,sourceRef.surfaceTensionNm]
 ]).every(([a,b])=>Math.abs(a-b)<=1e-9*Math.abs(b));
 const reference={sourceMatchedPrimitiveInputs:mohmmed?false:sourceMatched,method:"INTERFOAM_FULL_CIRCULAR_3D_RANS_VOF_STRATIFIED_GENERATION_CANDIDATE",status:"HOLD_PHYSICAL_SLUG_AND_FORCE_QUALIFICATION",
  geometry:g,source:mohmmed?MOHMMED_SLUG_SOURCE:sourceRef,stationsM:meshResult.observed,probeWidthM:meshResult.probeWidthM,cells:meshResult.cells,
  liquidDensityKgM3:rl,liquidNuM2s:nul,initialHoldup:.5,gravityM2s:[0,-9.81,0],inletAreaM2:Math.PI*D*D/8,
  inletLiquidVelocityMs:2*jl,inletGasVelocityMs:2*jg,initialization:"FLAT_LAYER_NO_PLUG",outlet:"fixed zero p_rgh (gauge)",
  ...(mohmmed?{sourceMatchedReportedInputs:Math.abs(D-.074)<1e-12&&Math.abs(L-8)<1e-12&&Math.abs(jl-.86)<1e-12&&Math.abs(jg-2.094)<1e-12,virtualProbeLayout:chord}:{}),
  limitations:["No upstream stratification plate / injector, simplified uniform velocity profiles, nominal turbulence intensity.",
   "Bounded computational length and time; volume-slab holdup is not an identical twin-wire measurement.",
   "Incompressible RANS VOF; no compressible gas closure, slug impact force or fatigue validation.",
   "Threshold crossings alone are waves unless a downstream front is matched faster than mixture superficial velocity.",...(mohmmed?["Source camera segmentation and acquisition duration not available; alpha chord is a diagnostic surrogate. Fluid properties are nominal, not measured; 54D/58D contradiction excluded."]:[])]};
 files.push({path:"slugGenerationReference.json",content:JSON.stringify(reference,null,2)});
 return {caseName:s.caseName,stlFilename:"",reynoldsNumber:Um*D/nul,cellEstimate:meshResult.cells,domainMin:[0,-D/2,-D/2],domainMax:[L,D/2,D/2],files};
}
