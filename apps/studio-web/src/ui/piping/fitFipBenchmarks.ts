import type {EmpiricalBenchmarkCase,EmpiricalCalculatorPort,NonlinearPipeStressSpec,PipeStressPort,ReviewedPointForcePsdInput,CoherentHarmonicInput,Vec3} from "@g3d/core-contracts";
import type {ShellSubmodelRenderData} from "@g3d/viewport-gpu";
export const FIT_PSD_ID="CA-EI02-COHERENT-POINT-FORCE-PSD",FIP_CAP_ID="CA-EI03-COHERENT-CAP-HARMONIC",FIT_ROUND_ID="CA-EI02-LAMINAR-ROUND-PIPE";
export const FIT_FIP_PHYSICAL=[FIT_PSD_ID,FIP_CAP_ID,FIT_ROUND_ID] as const;
export const FIT_FIP_MESHES=[4,8,16] as const;
export type SourceTube={lengthM:number;outerDiameterM:number;tipOuterDiameterM?:number;innerDiameterM:number;kind:"SPAN"|"BORE_ONLY";description:string;reportedFlowBoreM?:number;mainBoreM?:number};
const positive=(n:unknown):number=>{if(typeof n!=="number"||!Number.isFinite(n)||n<=0)throw Error("Missing/invalid source dimension");return n;};
export function empiricalTube(c:EmpiricalBenchmarkCase,engine:EmpiricalCalculatorPort):SourceTube{
 if(c.methodId==="fit"){
  const v=engine.convertFitUnits(c.inputs,"SI"),od=positive(v.od_m),t=positive(v.wall_m),l=positive(v.span_m),id=od-2*t;
  if(id<=0||v.id_m!==undefined&&Math.abs(positive(v.id_m)-id)>.001*id)throw Error("Source OD/wall/bore conflict");
  return {lengthM:l,outerDiameterM:od,innerDiameterM:id,reportedFlowBoreM:v.id_m===undefined?undefined:positive(v.id_m),kind:"SPAN",description:"Source OD, wall and span only; canonical straight span, not actual routing or supports. Empirical support class is not a restraint law."};
 }
 if(c.methodId==="fip_t26"){
  const id=positive(c.inputs.diameter_m),l=positive(c.inputs.length_m);
  return {lengthM:l,outerDiameterM:id,innerDiameterM:id,mainBoreM:positive(c.inputs.main_id_m),kind:"BORE_ONLY",description:"Source branch bore and length only; main bore is known but main run length, connection, wall and support geometry are missing. No structural tube or cap invented."};
 }
 if(c.methodId==="transient"&&c.inputs.reach_m!==undefined){const id=positive(c.inputs.pipe_id_m);return {lengthM:positive(c.inputs.reach_m),outerDiameterM:id,innerDiameterM:id,kind:"BORE_ONLY",description:"Source hydraulic bore and reach only. No structural wall, supports or cap invented."};}
 throw Error("No complete source geometry");
}
/** Canonical display, not a solved shell mesh. The two surfaces/end rings represent exact wall thickness when supplied. */
export function tubeOverlay(t:SourceTube):ShellSubmodelRenderData{
 const n=32,nx=16,coords:number[]=[],q:number[]=[],regions:number[]=[];
 const add=(radius:number,region:number,tip=radius)=>{
  const base=coords.length/3;for(let j=0;j<=nx;j++)for(let i=0;i<n;i++)coords.push(j*t.lengthM/nx,(radius+(tip-radius)*j/nx)*Math.cos(2*Math.PI*i/n),(radius+(tip-radius)*j/nx)*Math.sin(2*Math.PI*i/n));
  for(let j=0;j<nx;j++)for(let i=0;i<n;i++){const a=base+j*n+i,b=base+j*n+(i+1)%n;q.push(a,b,b+n,a+n);regions.push(region);}
  return base;
 };
 const a=add(t.outerDiameterM/2,0,(t.tipOuterDiameterM??t.outerDiameterM)/2);
 if(t.kind==="SPAN"){const b=add(t.innerDiameterM/2,2);for(const j of [0,nx])for(let i=0;i<n;i++){const k=j*n+i,h=j*n+(i+1)%n;q.push(a+k,b+k,b+h,a+h);regions.push(2);}}
 return {nodeCoordsF32:Float32Array.from(coords),quadConnU32:Uint32Array.from(q),elemRegion:Uint8Array.from(regions),weldToeRing:new Uint32Array()};
}
export function frozenBeam():NonlinearPipeStressSpec{
 return {nodesM:[[0,0,0],[8,0,0]],elements:[{id:"m",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight",pressurePa:0,deltaTempC:0,fluidDensityKgM3:1000,insulationMassKgM:0,corrosionAllowanceMm:0}],supports:[{kind:"anchor",nodeIndex:0}],reviewedSource:{networkId:"network",nodeIds:["fixed","free"],supportRecordIds:["anchor"]},youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:0,allowableScPa:138e6,allowableShPa:138e6};
}
export function physicalTube(id:string):SourceTube{
 if(id===FIT_ROUND_ID)return {lengthM:2,outerDiameterM:.04,innerDiameterM:.04,kind:"BORE_ONLY",description:"Full-bore visualization of the exact 5° axisymmetric CFD wedge; not a structural model."};
 if(id!==FIT_PSD_ID&&id!==FIP_CAP_ID)throw Error("Unknown physical control");
 return {lengthM:8,outerDiameterM:.2191,innerDiameterM:.20274,kind:"SPAN",description:"Exact synthetic 8 m one-anchor straight pipe; prescribed source, not an industrial network."};
}
const settings=(mesh:number)=>({meshElements:mesh,lossFactor:0,massModel:"AXIAL_METAL_ONLY_TRANSVERSE_ENTRAINED_CONTENTS" as const});
export function frozenPsd(mesh:number):ReviewedPointForcePsdInput{
 return {history:{sourceId:"synthetic phase",frameId:"GLOBAL_MODEL_XYZ",pointOrPatchId:"free",antiAliasAndFullRecordReviewed:true,segmentSamples:64,overlapSamples:0,samples:Array.from({length:64},(_,i)=>({timeS:i/8,forceN:[1000*Math.cos(2*Math.PI*i/8),200*Math.cos(2*Math.PI*i/8),100*Math.sin(2*Math.PI*i/8)] as Vec3}))},binding:{networkId:"network",nodeId:"free",sourcePositionM:[8,0,0],radialDirection:[0,1,0],pointForceWithoutMomentReviewed:true,evidenceRef:"exact synthetic point"},settings:settings(mesh)};
}
export function frozenCap(mesh:number):CoherentHarmonicInput{
 const f=42.5;return {kind:"closed_cap",source:{fluidDensityKgM3:1000,speedOfSoundMs:1400,kinematicViscosityM2s:0,linePressurePa:4e6,nodes:[{id:"fixed",positionM:[0,0,0],bcKind:"internal"},{id:"free",positionM:[8,0,0],bcKind:"closed"}],pipes:[{id:"m",startNode:0,endNode:1,innerDiameterMm:219.1-2*8.18,dampingFactor:.005}],sources:[{nodeIndex:0,qReM3s:.001,qImM3s:0}],freqMinHz:f,freqMaxHz:f,numFreqSteps:20},frequencyHz:f,binding:{nodeId:"free",memberId:"m",evidenceRef:"Authored synthetic terminal blind-cap control; mean pressure omitted from structural incremental response",physicalClosedCap:true},settings:settings(mesh)};
}
const L=8,r=.2191/2,ri=r-.00818,E=200e9,rho=7850,A=Math.PI*(r*r-ri*ri),I=Math.PI*(r**4-ri**4)/4,mu=rho*A+1000*Math.PI*ri**2;
const psdGain=(f:number)=>{const k=((2*Math.PI*f)**2*mu/(E*I))**.25,z=k*L,C=Math.cosh(z),S=Math.sinh(z),c=Math.cos(z),s=Math.sin(z);return [1/(A*Math.cos(2*Math.PI*f*Math.sqrt(rho/E)*L)),2*r/(I*k*((S-s)-(C+c)**2/(S+s)))];};
// Periodic Hann window on the exact integer-bin sinusoid: analytic sidebands at 0.875 and 1.125 Hz, energy weights 1/6, 2/3, 1/6. Retain the signed in-phase cross term.
export const fitReferenceMpa=Math.sqrt([.875,1,1.125].reduce((s,f,i)=>{const [ha,hb]=psdGain(f);return s+[1/6,2/3,1/6][i]*(1000*ha+200*hb)**2/2;},0))/1e6;
export function capReference(){
 const f=42.5,b=2*Math.PI*f*L/1400,a=.005*b,re=Math.sinh(a)*Math.cos(b),im=Math.cosh(a)*Math.sin(b),den=re*re+im*im,force=[.001*1000*1400*re/den,-.001*1000*1400*im/den],ka=2*Math.PI*f*Math.sqrt(rho/E),gain=Math.tan(ka*L)/(E*A*ka);
 return {force,tip:force.map(x=>x*gain),pressure:force.map(x=>x/(Math.PI*ri**2)),rootStress:force.map(x=>x/(A*Math.cos(ka*L)))};
}
const cmp=(name:string,actual:number,expected:number,tolerancePct=.5)=>{if(!Number.isFinite(actual)||!Number.isFinite(expected))throw Error("Nonfinite response");const errorPct=100*Math.abs(actual-expected)/Math.max(Math.abs(expected),1e-30);return {name,actual,expected,errorPct,passed:errorPct<=tolerancePct};};
export function solveFitPsd(beam:PipeStressPort,mesh:number){
 if(!beam.solveReviewedPointForcePsd)throw Error("Point-force PSD runtime unavailable");
 const model=frozenBeam(),input=frozenPsd(mesh),result=beam.solveReviewedPointForcePsd(model,input);
 if(JSON.stringify(input)!==JSON.stringify(result.input)||result.method!=="STRAIGHT_BEAM_COMPLEX_FORCE_CSD_TO_NOMINAL_ROOT_STRESS"||result.status!=="HOLD_WELD_AND_FATIGUE_QUALIFICATION"||!Number.isFinite(result.maximumEquationResidual)||result.maximumEquationResidual<0)throw Error("PSD source or runtime receipt mismatch");
 const checks=[cmp("Nominal root stress RMS (MPa)",result.rootStressRmsMpa,fitReferenceMpa)];
 return {mesh,model,input,result,checks,passed:checks.every(x=>x.passed)&&result.maximumEquationResidual<1e-9};
}
export function solveFipCap(beam:PipeStressPort,mesh:number){
 if(!beam.solveCoherentHarmonicCandidate)throw Error("Closed-cap harmonic runtime unavailable");
 const model=frozenBeam(),input=frozenCap(mesh),result=beam.solveCoherentHarmonicCandidate(model,input),ref=capReference();
 if(input.kind!=="closed_cap"||JSON.stringify(result.source)!==JSON.stringify(input.source)||result.sourcePressure?.sourceKey!==JSON.stringify(input.source)||result.cap?.loads.length!==1||result.result.meshElements!==mesh||result.result.disposition!=="BOUNDED_STRUCTURAL_RESPONSE_ONLY"||result.result.sourceNetworkId!==model.reviewedSource!.networkId||!Number.isFinite(result.result.equationResidual)||result.result.equationResidual<0)throw Error("Cap source or structural identity mismatch");
 const p=result.sourcePressure.nodes.find(n=>n.nodeId==="free");if(!p)throw Error("Missing exact cap pressure");
 const checks=[cmp("Cap pressure real (Pa)",p.peakPressureRealPa,ref.pressure[0],1e-6),cmp("Cap pressure imag (Pa)",p.peakPressureImagPa,ref.pressure[1],1e-6),cmp("Cap force real (N)",result.load.peakForceRealN[0],ref.force[0],1e-6),cmp("Cap force imag (N)",result.load.peakForceImagN[0],ref.force[1],1e-6),cmp("Tip displacement real (m)",result.result.tipRealM[0],ref.tip[0]),cmp("Tip displacement imag (m)",result.result.tipImagM[0],ref.tip[1]),cmp("Root axial stress real (Pa)",result.result.rootAxialStressPa.re,ref.rootStress[0]),cmp("Root axial stress imag (Pa)",result.result.rootAxialStressPa.im,ref.rootStress[1])];
 return {mesh,model,input,result,checks,passed:checks.every(x=>x.passed)&&result.result.equationResidual<1e-9};
}
