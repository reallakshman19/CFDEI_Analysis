import type {DynamicsCheckPort,EmpiricalBenchmarkCase,LocalAppendageFeResult,LocalAppendageFeSpec} from "@g3d/core-contracts";
import type {SourceTube} from "./fitFipBenchmarks";
export const APPENDAGE_ID="CA-EI08-UNIFORM-APPENDAGE";
export const APPENDAGE_MESHES=[4,8,16] as const,APPENDAGE_TIPS=[0,2] as const,APPENDAGE_LOADS=[100,-100] as const;
export const isAppendageSource=(id:string)=>id==="SBC-01"||id==="TW-TT-001";
const positive=(x:unknown)=>{if(typeof x!=="number"||!Number.isFinite(x)||x<=0)throw Error("Missing or invalid source dimension");return x;};
export function appendageSourceTube(c:EmpiricalBenchmarkCase):SourceTube{
 if(c.id==="SBC-01"){const od=positive(c.inputs.od_m),di=positive(c.inputs.id_m),l=positive(c.inputs.length_m);if(di>=od)throw Error("Invalid SBC section");
  return {kind:"SPAN",lengthM:l,outerDiameterM:od,innerDiameterM:di,description:"0.2 m tubular cantilever source; 1 kg tip mass, 10 N concentrated tip force. No host pipe or mounting geometry supplied. Existing uniform distributed-load FE requires L/OD ≥15; this case is 10."};}
 if(c.id==="TW-TT-001"){const root=positive(c.inputs.root_od_m),tip=positive(c.inputs.tip_od_m),di=positive(c.inputs.bore_m),l=positive(c.inputs.length_m);if(c.inputs.shape!=="tapered"||di>=Math.min(root,tip)||tip>=root)throw Error("Invalid tapered source");
  return {kind:"SPAN",lengthM:l,outerDiameterM:root,tipOuterDiameterM:tip,innerDiameterM:di,description:"Source tapered insertion only; mounting, tip closure and junction detail not specified. Empirical mounting correction is not a uniform fixed-root FE boundary."};}
 throw Error("No source-qualified appendage geometry");
}
export const appendageTube:SourceTube={kind:"SPAN",lengthM:.6,outerDiameterM:.03,innerDiameterM:.01,description:"Separate synthetic uniform slender cantilever; not either empirical source case."};
export function appendageSpec(tip:number,load:number,mesh:number):LocalAppendageFeSpec{
 if(!APPENDAGE_TIPS.some(x=>x===tip)||!APPENDAGE_LOADS.some(x=>x===load)||!APPENDAGE_MESHES.some(x=>x===mesh))throw Error("Unregistered appendage control");
 return {sourceId:APPENDAGE_ID,lengthM:.6,odMm:30,boreMm:10,modulusPa:193e9,metalDensityKgM3:8000,containedDensityKgM3:1000,externalDensityKgM3:1000,externalAddedMassCoefficient:1,tipMassKg:tip,lineForceNPerM:load,elements:mesh};
}
const L=.6,E=193e9,I=Math.PI*(.03**4-.01**4)/64,A=Math.PI*(.03**2-.01**2)/4,metal=A*8000,contained=Math.PI*.01**2/4*1000,added=Math.PI*.03**2/4*1000;
function beamMode(m:number,tip:number){
 const f=(b:number)=>1+Math.cosh(b)*Math.cos(b)+tip/(m*L)*b*(Math.cos(b)*Math.sinh(b)-Math.sin(b)*Math.cosh(b));
 let a=.001,b=2;for(let i=0;i<90;i++){const c=(a+b)/2;if(f(c)>0)a=c;else b=c;}
 return ((a+b)/2)**2/(2*Math.PI*L*L)*Math.sqrt(E*I/m);
}
export function appendageReference(tip:number,w:number){
 return {dryFrequencyHz:beamMode(metal,tip),wetFrequencyHz:beamMode(metal+contained+added,tip),staticTipM:w*L**4/(8*E*I),signedRootMomentNm:w*L**2/2,signedRootStressPa:w*L**2/2*.015/I,metalKgM:metal,containedKgM:contained,externalAddedKgM:added};
}
export function compareAppendage(tip:number,load:number,mesh:number,result:LocalAppendageFeResult){
 const spec=appendageSpec(tip,load,mesh),ref=appendageReference(tip,load);
 if(JSON.stringify(spec)!==JSON.stringify(result.source)||result.method!=="STRAIGHT_UNIFORM_CANTILEVER_BEAM_FE"||result.status!=="COMPUTED_NOT_QUALIFIED"||result.stations.length!==mesh+1)throw Error("Appendage source or mesh mismatch");
 const checks=(Object.keys(ref) as (keyof typeof ref)[]).map(metric=>{
  const actual=result[metric],expected=ref[metric];if(!Number.isFinite(actual))throw Error("Nonfinite appendage response");
  const errorPct=100*Math.abs(actual-expected)/Math.abs(expected);return {metric,actual,expected,errorPct,passed:errorPct<.1};
 });
 const stationErrors=result.stations.map((s,i)=>{const x=i*L/mesh,expected=load*x*x*(6*L*L-4*L*x+x*x)/(24*E*I);if(![s.stationM,s.staticDeflectionM,s.wetModeShape].every(Number.isFinite)||Math.abs(x-s.stationM)>1e-10)throw Error("Appendage station mismatch");return Math.abs(s.staticDeflectionM-expected);});
 const maxStationErrorM=Math.max(...stationErrors),residual=result.wetEigenResidual,passed=checks.every(x=>x.passed)&&maxStationErrorM<1e-9&&Number.isFinite(residual)&&residual>=0&&residual<1e-6&&Math.abs(result.stations[0].wetModeShape)<1e-12&&Math.abs(result.stations.at(-1)!.wetModeShape-1)<1e-12;
 return {tip,load,mesh,spec,ref,result,checks,maxStationErrorM,residual,passed,runtime:"TYPESCRIPT_BEAM_FE"};
}
export function runAppendage(engine:DynamicsCheckPort,tip:number,load:number,mesh:number){
 if(!engine.solveLocalAppendageFe)throw Error("Local appendage FE port unavailable");
 return compareAppendage(tip,load,mesh,engine.solveLocalAppendageFe(appendageSpec(tip,load,mesh)));
}
