import {WASP_ID,H02_ID,ELBOW_ID} from "./slugBenchmark";
import {MECHANICAL_ID,HAND_FATIGUE_ID} from "./mechanicalFatigueBenchmark";
import {APPENDAGE_ID,isAppendageSource} from "./appendageBenchmark";
import {SURGE_ID} from "./surgeBenchmark";
import {FIT_PSD_ID,FIP_CAP_ID,FIT_ROUND_ID} from "./fitFipBenchmarks";
import {CA_G05_ID} from "./caG05Benchmark";
import type { DirectCylinderHarmonicResult, DirectCylinderHarmonicSpec, EmpiricalBenchmarkCase, EmpiricalCalculatorPort, ShellPsdPort } from "@g3d/core-contracts";
import type { ShellSubmodelRenderData } from "@g3d/viewport-gpu";

export const AIV_CYLINDER_ID = "CA-EI04-CYLINDER-HARMONIC";
export const AIV_CYLINDER_MESHES = [24,48,96] as const;
const R=.25,L=.5,t=.005,E=200e9,nu=.3,rho=7850,eta=.02,p=100000;
const f0=Math.sqrt(E/(rho*(1-nu*nu)))/(2*Math.PI*R);
const referenceDisplacement=(1-nu*nu)*p*R*R/(E*t);
const q=.5;
export const cylinderReference = Object.freeze({
  realM:referenceDisplacement*(1-q*q)/((1-q*q)**2+eta**2),
  imagM:-referenceDisplacement*eta/((1-q*q)**2+eta**2),
  frequencyHz:f0*q, tolerancePct:5, residualLimit:1e-6,
  witness:"Independent plane-strain smooth-cylinder complex breathing formula; existing CA-EI04 control (scripts/ca-cylinder-harmonic-wasm.mjs).",
});
export interface BenchmarkEntry {
  id:string; label:string; mechanism:string; kind:"empirical"|"physical";
  source:string; limit:string; geometry:"source-only"|"pending"|"exact"|"partial";
  empirical?:EmpiricalBenchmarkCase;
}
export function benchmarkRegistry(engine?:EmpiricalCalculatorPort):BenchmarkEntry[]{
  const cases=(engine?.listBenchmarks()??[]).map(c=>({
    id:c.id,label:c.label,mechanism:c.methodId==="aiv_t27"?"AIV":c.methodId==="fip_t26"?"FIP":c.methodId==="thermowell_ei_t4"?"Thermowell":c.method,
    kind:"empirical" as const,source:[c.source,c.locator].filter(Boolean).join(" · "),
    geometry:(c.methodId==="aiv_t27"?"source-only":c.methodId==="fit"||c.methodId==="fip_t26"||c.id==="TRANS-01"||isAppendageSource(c.id)?"partial":c.methodId==="transient"?"source-only":"pending") as BenchmarkEntry["geometry"],empirical:c,
    limit:c.methodId==="aiv_t27"?"Source-power reference only; dimensions, CFD inlet/outlet geometry, pressure PSD and structural boundaries are absent. No presumed geometry or detailed result.":c.methodId==="fit"?"Source OD/wall/span only. Preview canonical straight span; physical routing, boundary/support laws and pressure-force histories absent.":c.methodId==="fip_t26"?"Branch bore and length only; main run dimensions, wall and actual connection/supports absent. No physical source excitation.":c.methodId==="transient"?"Scalar hydraulic reference. Only supplied reach and bore may be visualized; no wall/supports or equivalent structural response." :c.id==="SBC-01"?"10 N concentrated tip load, L/OD=10; existing uniform distributed-load FE requires ≥15. No equivalent FEA.":c.id==="TW-TT-001"?"Tapered stem; empirical mounting correction, missing actual host and mounting geometry. Uniform fixed-root FE not equivalent.":"Scalar reference; detailed physical adapter not yet qualified for this case.",
  }));
  return [...cases,{
    id:AIV_CYLINDER_ID,label:"Uniform smooth cylinder · complex harmonic pressure",mechanism:"AIV",kind:"physical",
    source:"CA-EI04 synthetic numerical control · reviewed harmonic pressure, no fluid solve",
    geometry:"exact",limit:"Exact structural control, 505 × 5 mm, L = 0.5 m. Prescribed spatially uniform harmonic pressure; CFD not applicable to this control. Not a valve source, junction or fatigue qualification.",
  },{id:CA_G05_ID,label:"Bubbly venturi · archived coherent pressure → transient shell",mechanism:"Cavitation / Flashing",kind:"physical",source:"CA-G05 exact numerical source, native reference and reviewed shell",geometry:"exact",limit:"Archived CFD replay only; fresh FEA on same verified source. No measured force or fatigue qualification."},
  {id:FIT_PSD_ID,label:"Coherent point-force PSD → nominal root stress",mechanism:"FIT",kind:"physical",source:"CA-EI02 exact synthetic 64-sample structural control",geometry:"exact",limit:"Prescribed force, not measured or CFD-derived turbulence."},
  {id:FIT_ROUND_ID,label:"Developed laminar round-pipe CFD",mechanism:"FIT",kind:"physical",source:"CA-EI02 archived actual OpenFOAM v2512 three meshes",geometry:"exact",limit:"Laminar numerical control only; no turbulent excitation or FEA."},
  {id:FIP_CAP_ID,label:"Coherent acoustic cap → axial harmonic FEA",mechanism:"FIP",kind:"physical",source:"CA-EI03 exact synthetic closed-cap acoustic/beam control",geometry:"exact",limit:"Prescribed acoustic source and bounded structure; not physical turbulent dead-leg excitation."},{id:SURGE_ID,label:"Signed reservoir step → hydraulic MOC → axial transient FEA",mechanism:"TRANS",kind:"physical",source:"CA-EI06 synthetic intact-liquid blind cap reflection",geometry:"exact",limit:"Rust/WASM one-dimensional MOC and fresh axial FE; not 3D CFD, FSI, real network or fatigue qualification."},{id:APPENDAGE_ID,label:"Uniform appendage · signed dry/wet beam reference",mechanism:"SBC / Thermowell",kind:"physical",source:"CA-EI08 independent synthetic uniform cantilever",geometry:"exact",limit:"Fresh TypeScript beam FE, not a tapered or concentrated-load empirical case."},{id:MECHANICAL_ID,label:"Coherent mechanical force → signed FEA → fatigue",mechanism:"Mechanical",kind:"physical",source:"CA-EI05 wet cantilever; phase-sensitive continuum reference",geometry:"exact",limit:"Prescribed force and fixed nominal fiber, synthetic one-event damage only."},{id:HAND_FATIGUE_ID,label:"Independent hand history · rainflow / Miner",mechanism:"Fatigue",kind:"physical",source:"CA-EI09 separate hand-entered nested and reversed events",geometry:"source-only",limit:"No physical geometry, CFD or FEA; independent history only."},{id:WASP_ID,label:"WASP natural stratified slug · actual archived CFD",mechanism:"Multiphase slugging",kind:"physical",source:"CA-G04 Lu 2015 · 37 m source vs 8 m diagnostic",geometry:"partial",limit:"Bore only; actual archived diagnostic. Physical slug generation and force HOLD."},{id:H02_ID,label:"Mohmmed 81D · actual archived CFD",mechanism:"Multiphase slugging",kind:"physical",source:"CA-H02 independent camera source and bounded diagnostic",geometry:"partial",limit:"Bore only; no physically equivalent force or FEA."},{id:ELBOW_ID,label:"Prescribed elbow plug · signed momentum only",mechanism:"Multiphase slugging",kind:"physical",source:"CA-EI07 synthetic no-slip prescribed plug",geometry:"partial",limit:"Momentum reaction only, not wall traction or total structural force."}];
}
export type BenchmarkCapability="READY"|"SOURCE_REQUIRED"|"NOT_APPLICABLE"|"ADAPTER_PENDING"|"ANALYTICAL_REFERENCE"|"VERIFIED_REPLAY"|"RUNNER_UNSUPPORTED";
export function benchmarkCapabilities(e:BenchmarkEntry):Record<"check"|"geometry"|"cfd"|"fea"|"coupled",BenchmarkCapability>{
  if(e.id===WASP_ID||e.id===H02_ID)return {check:"VERIFIED_REPLAY",geometry:"READY",cfd:"VERIFIED_REPLAY",fea:"SOURCE_REQUIRED",coupled:"SOURCE_REQUIRED"};
  if(e.id===ELBOW_ID)return {check:"ANALYTICAL_REFERENCE",geometry:"READY",cfd:"NOT_APPLICABLE",fea:"SOURCE_REQUIRED",coupled:"SOURCE_REQUIRED"};
  if(e.id===MECHANICAL_ID)return {check:"ANALYTICAL_REFERENCE",geometry:"READY",cfd:"NOT_APPLICABLE",fea:"READY",coupled:"NOT_APPLICABLE"};
  if(e.id===HAND_FATIGUE_ID)return {check:"ANALYTICAL_REFERENCE",geometry:"NOT_APPLICABLE",cfd:"NOT_APPLICABLE",fea:"NOT_APPLICABLE",coupled:"NOT_APPLICABLE"};
  if(e.id===APPENDAGE_ID)return {check:"ANALYTICAL_REFERENCE",geometry:"READY",cfd:"NOT_APPLICABLE",fea:"READY",coupled:"NOT_APPLICABLE"};
  if(isAppendageSource(e.id))return {check:"READY",geometry:"READY",cfd:"SOURCE_REQUIRED",fea:"NOT_APPLICABLE",coupled:"NOT_APPLICABLE"};
  if(e.id===SURGE_ID)return {check:"ANALYTICAL_REFERENCE",geometry:"READY",cfd:"NOT_APPLICABLE",fea:"READY",coupled:"READY"};
  if(e.id===CA_G05_ID)return {check:"VERIFIED_REPLAY",geometry:"READY",cfd:"RUNNER_UNSUPPORTED",fea:"READY",coupled:"VERIFIED_REPLAY"};
  if(e.id===FIT_ROUND_ID)return {check:"VERIFIED_REPLAY",geometry:"READY",cfd:"VERIFIED_REPLAY",fea:"NOT_APPLICABLE",coupled:"NOT_APPLICABLE"};
  if(e.id===FIT_PSD_ID||e.id===FIP_CAP_ID)return {check:"ANALYTICAL_REFERENCE",geometry:"READY",cfd:"SOURCE_REQUIRED",fea:"READY",coupled:e.id===FIP_CAP_ID?"READY":"SOURCE_REQUIRED"};
  if(e.geometry==="partial")return {check:"READY",geometry:"READY",cfd:"SOURCE_REQUIRED",fea:"SOURCE_REQUIRED",coupled:"SOURCE_REQUIRED"};
  const exact=e.geometry==="exact"&&e.id===AIV_CYLINDER_ID;
  return {
    check:e.kind==="empirical"?"READY":"ANALYTICAL_REFERENCE",
    geometry:exact?"READY":e.geometry==="source-only"?"SOURCE_REQUIRED":"ADAPTER_PENDING",
    cfd:exact?"NOT_APPLICABLE":e.geometry==="source-only"?"SOURCE_REQUIRED":"ADAPTER_PENDING",
    fea:exact?"READY":e.geometry==="source-only"?"SOURCE_REQUIRED":"ADAPTER_PENDING",
    coupled:exact?"NOT_APPLICABLE":e.geometry==="source-only"?"SOURCE_REQUIRED":"ADAPTER_PENDING"
  } as const;
}
export function checkEmpiricalBenchmark(engine:EmpiricalCalculatorPort,c:EmpiricalBenchmarkCase){
  const answer=engine.evaluate(c.methodId,structuredClone(c.inputs));
  const rows=Object.entries(c.expected).map(([key,expected])=>{
    const actual=answer.values[key];
    const numeric=typeof expected==="number"&&typeof actual==="number"&&Number.isFinite(actual);
    const deviation=numeric?actual-expected:null;
    const passed=numeric?Math.abs(deviation!)<=Math.max(c.tolerance?.absolute??1e-12,(c.tolerance?.relative??1e-6)*Math.abs(expected)):typeof expected!=="number"&&Object.is(actual,expected);
    return {metric:key,expected,actual:actual??null,published:c.published?.[key]??null,absoluteDeviation:deviation,relativeErrorPct:numeric&&Math.abs(expected)>1e-12?100*deviation!/Math.abs(expected):null,passed};
  });
  return {caseId:c.id,status:answer.domainStatus==="input_error"||!rows.length||rows.some(r=>!r.passed)?"FAIL":"PASS",inputs:structuredClone(c.inputs),source:c.source,locator:c.locator,published:c.published??{},domainStatus:answer.domainStatus,warnings:answer.warnings,rows};
}
export function cylinderSpec(mesh=48):DirectCylinderHarmonicSpec{
  if(!AIV_CYLINDER_MESHES.some(n=>n===mesh))throw Error("Unsupported benchmark mesh level.");
  return {sourceId:AIV_CYLINDER_ID,outerDiameterMm:505,wallThicknessMm:5,lengthM:L,youngsModulusPa:E,poissonsRatio:nu,densityKgM3:rho,
    frequencyHz:cylinderReference.frequencyHz,lossFactor:eta,pressureRealPa:p,pressureImagPa:0,circumferentialOrder:0,circumferenceCells:mesh,axialCells:4,reviewConfirmed:true};
}
/** UI preview only. Same physical midsurface geometry as the qualified solver mesh;
 * comparison independently checks that runtime solver geometry and the exact request agree. */
export function cylinderPreview(spec=cylinderSpec()):ShellSubmodelRenderData{
  const nc=spec.circumferenceCells,nz=spec.axialCells,r=(spec.outerDiameterMm-spec.wallThicknessMm)/2000;
  const pts:number[]=[],conn:number[]=[];
  for(let j=0;j<=nz;j++)for(let i=0;i<nc;i++){
    const a=2*Math.PI*i/nc,id=j*nc+i;pts.push(r*Math.cos(a),r*Math.sin(a),spec.lengthM*j/nz);
    if(j<nz){const b=j*nc+(i+1)%nc;conn.push(id,b,b+nc,id+nc);}
  }
  return {nodeCoordsF32:Float32Array.from(pts),quadConnU32:Uint32Array.from(conn),elemRegion:new Uint8Array(conn.length/4),weldToeRing:new Uint32Array()};
}
export function compareCylinderResult(spec:DirectCylinderHarmonicSpec,result:DirectCylinderHarmonicResult){
  const frozen=cylinderSpec(spec.circumferenceCells);
  if(!Object.keys(frozen).every(k=>Object.is(frozen[k as keyof DirectCylinderHarmonicSpec],spec[k as keyof DirectCylinderHarmonicSpec])))throw Error("Benchmark request changed from frozen source.");
  const preview=cylinderPreview(spec);
  const identical=Object.keys(spec).every(k=>Object.is(result.source[k as keyof DirectCylinderHarmonicSpec],spec[k as keyof DirectCylinderHarmonicSpec]));
  const geom=result.nodeCoordsM.length===preview.nodeCoordsF32.length&&result.quads.length===preview.quadConnU32.length&&
    result.nodeCoordsM.every((v,i)=>Number.isFinite(v)&&Math.abs(v-preview.nodeCoordsF32[i])<1e-7)&&result.quads.every((v,i)=>v===preview.quadConnU32[i]);
  if(!identical||!geom||result.runtime!=="ISOLATED_RUST_WASM"||result.method!=="DIRECT_COMPLEX_MITC4_FACE_PRESSURE"||result.status!=="HOLD_JUNCTION_FATIGUE_QUALIFICATION")throw Error("FEA runtime, source or mapped geometry does not match the frozen benchmark.");
  const errorPct=100*Math.hypot(result.radialRealM-cylinderReference.realM,result.radialImagM-cylinderReference.imagM)/Math.hypot(cylinderReference.realM,cylinderReference.imagM);
  const residual=result.relativeEquationResidual;
  if(!Number.isFinite(errorPct)||!Number.isFinite(residual)||residual<0)throw Error("Nonfinite or invalid benchmark result.");
  return {mesh:spec.circumferenceCells,frequencyHz:spec.frequencyHz,radialRealM:result.radialRealM,radialImagM:result.radialImagM,errorPct,residual,
    status:errorPct<=cylinderReference.tolerancePct&&residual<=cylinderReference.residualLimit?"PASS":"FAIL",engineeringStatus:result.status,runtime:result.runtime};
}
export async function runCylinderBenchmark(engine:ShellPsdPort,onLevel:(r:ReturnType<typeof compareCylinderResult>,data:DirectCylinderHarmonicResult)=>void,isCurrent:()=>boolean){
  if(!engine.solveDirectCylinderHarmonic)throw Error("Direct Rust/WASM shell solver unavailable.");
  for(const mesh of AIV_CYLINDER_MESHES){
    if(!isCurrent())return;
    const spec=cylinderSpec(mesh),result=await engine.solveDirectCylinderHarmonic(spec);
    if(!isCurrent())return;
    onLevel(compareCylinderResult(spec,result),result);
  }
}
export function cylinderResultOverlay(result:DirectCylinderHarmonicResult):ShellSubmodelRenderData{
  // Signed phase-zero displacement and stress, not a peak envelope or a fatigue result.
  const n=result.nodeCoordsM.length/3,vm=(s:[number,number,number])=>Math.sqrt(s[0]**2-s[0]*s[1]+s[1]**2+3*s[2]**2);
  return {nodeCoordsF32:Float32Array.from(result.nodeCoordsM),quadConnU32:Uint32Array.from(result.quads),elemRegion:new Uint8Array(result.quads.length/4),weldToeRing:new Uint32Array(),
    nodalDispF32:Float32Array.from({length:n*3},(_,i)=>result.realU[6*Math.floor(i/3)+i%3]),
    nodalVonMisesF32:Float32Array.from({length:n},(_,i)=>Math.max(vm(result.realTop[i]),vm(result.realBottom[i]))),deformScale:100};
}
