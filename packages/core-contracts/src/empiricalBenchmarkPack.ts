import type { EmpiricalCalculatorPort, EmpiricalFieldMap, EmpiricalMethodId, EmpiricalResult } from "./empiricalContracts";

export const EMPIRICAL_PACK_SCHEMA = "cfdei-empirical-benchmark-pack/1";
const METHODS = new Set(["fit","aiv_t27","fip_t26","cavitation","transient","sbc","thermowell_ei_t4","thermowell_ptc193","bs7608_fatigue","b313_elbow"]);
const forbidden = new Set(["__proto__","prototype","constructor"]);
export type ExternalBenchmarkBasis = "reference" | "diagnostic" | "held";
export type ExternalBenchmarkStatus = "PASS" | "FAIL" | "HELD" | "NOT_RUN";
export interface ExternalBenchmarkMetric {
  key:string; expected:number|string|null; absoluteTolerance:number; relativeTolerance:number;
}
export interface ExternalBenchmarkCase {
  id:string; label:string; methodId:Exclude<EmpiricalMethodId,"benchmarks">;
  source:string; locator:string; sourceSha256?:string; basis:ExternalBenchmarkBasis; basisNote:string;
  inputs:EmpiricalFieldMap; metrics:ExternalBenchmarkMetric[];
}
export interface ExternalBenchmarkPack {
  schema:typeof EMPIRICAL_PACK_SCHEMA; title:string; cases:ExternalBenchmarkCase[];
}
export interface ExternalMetricReceipt extends ExternalBenchmarkMetric {
  actual:number|string|null; absoluteError:number|null; relativeErrorPct:number|null; matched:boolean; present:boolean;
}
export interface ExternalBenchmarkReceipt {
  caseId:string; methodId:ExternalBenchmarkCase["methodId"]; basis:ExternalBenchmarkBasis;
  status:ExternalBenchmarkStatus; domainStatus:EmpiricalResult["domainStatus"]|"not_run"; metrics:ExternalMetricReceipt[];
  reason:string; warnings:string[];
}
export interface ExternalBenchmarkReport {
  ranAtIso:string; packTitle:string; packSha256:string; total:number; passedReference:number; passedDiagnostic:number; failed:number; held:number; notRun:number; cases:ExternalBenchmarkReceipt[];
}
function object(v:unknown,label:string):Record<string,unknown>{
  if(!v||typeof v!=="object"||Array.isArray(v))throw new Error(`Invalid ${label}.`);
  return v as Record<string,unknown>;
}
function text(v:unknown,label:string):string{
  if(typeof v!=="string"||!v.trim()||v.length>2000)throw new Error(`Invalid ${label}.`);
  return v;
}
function nonnegative(v:unknown,label:string):number{
  if(typeof v!=="number"||!Number.isFinite(v)||v<0)throw new Error(`Invalid ${label}.`);
  return v;
}
function primitive(v:unknown):v is string|number|boolean {
  return typeof v==="string"&&v.length<=2000||typeof v==="number"&&Number.isFinite(v)||typeof v==="boolean";
}
/** External packs contain only scalar method inputs, expected quantities,
 * source identifiers and numerical tolerances. Never execute file content. */
export function parseExternalEmpiricalPack(raw:string):ExternalBenchmarkPack{
  if(new TextEncoder().encode(raw).byteLength>1024*1024)throw new Error("Benchmark pack exceeds 1 MiB.");
  const v:unknown=JSON.parse(raw,(key,value)=>{if(forbidden.has(key))throw new Error("Unsafe benchmark key.");return value;});
  const p=object(v,"benchmark pack");
  if(p.schema!==EMPIRICAL_PACK_SCHEMA)throw new Error("Unsupported empirical benchmark pack schema.");
  if(!Array.isArray(p.cases)||p.cases.length<1||p.cases.length>200)throw new Error("Pack must contain 1–200 cases.");
  const ids=new Set<string>();
  const cases=p.cases.map((rawCase,index)=>{
    const c=object(rawCase,`case ${index+1}`),id=text(c.id,"case ID"),method=text(c.methodId,"method ID");
    if(ids.has(id))throw new Error(`Duplicate benchmark case ${id}.`);ids.add(id);
    if(!METHODS.has(method))throw new Error(`Unsupported method ${method}.`);
    if(!["reference","diagnostic","held"].includes(String(c.basis)))throw new Error("Missing benchmark qualification basis.");
    const inputs=object(c.inputs,"case inputs");
    if(Object.keys(inputs).length>100||Object.entries(inputs).some(([k,v])=>forbidden.has(k)||!primitive(v)))throw new Error("Benchmark inputs must be finite scalars.");
    if(!Array.isArray(c.metrics)||c.metrics.length<1||c.metrics.length>40)throw new Error("Case must declare 1–40 expected metrics.");
    const keys=new Set<string>();
    const metrics=c.metrics.map(rawMetric=>{
      const m=object(rawMetric,"metric"),key=text(m.key,"metric key"),expected=m.expected;
      if(keys.has(key)||forbidden.has(key))throw new Error(`Invalid duplicate metric ${key}.`);keys.add(key);
      if(expected!==null&&typeof expected!=="string"&&(typeof expected!=="number"||!Number.isFinite(expected)))throw new Error("Expected metric must be a number, string or null.");
      return {key,expected:expected as number|string|null,absoluteTolerance:nonnegative(m.absoluteTolerance,"absolute tolerance"),relativeTolerance:nonnegative(m.relativeTolerance,"relative tolerance")};
    });
    const sourceSha256=c.sourceSha256===undefined?undefined:text(c.sourceSha256,"source SHA256");
    if(sourceSha256&&!/^[a-f0-9]{64}$/i.test(sourceSha256))throw new Error("Invalid source SHA256.");
    return {id,label:text(c.label,"case label"),methodId:method as ExternalBenchmarkCase["methodId"],source:text(c.source,"source"),locator:text(c.locator,"source locator"),sourceSha256,basis:c.basis as ExternalBenchmarkBasis,basisNote:text(c.basisNote,"basis note"),inputs:inputs as EmpiricalFieldMap,metrics};
  });
  return {schema:EMPIRICAL_PACK_SCHEMA,title:text(p.title,"title"),cases};
}
function metricReceipt(m:ExternalBenchmarkMetric,r:EmpiricalResult):ExternalMetricReceipt{
  const special:Record<string,number|string|null>={lof:r.lof,domainStatus:r.domainStatus,band:r.band};
  const present=Object.prototype.hasOwnProperty.call(special,m.key)||Object.prototype.hasOwnProperty.call(r.values,m.key);
  const raw=Object.prototype.hasOwnProperty.call(special,m.key)?special[m.key]:r.values[m.key];
  const actual=typeof raw==="number"&&Number.isFinite(raw)||typeof raw==="string"?raw:null;
  if(!present)return {...m,actual:null,absoluteError:null,relativeErrorPct:null,matched:false,present:false};
  if(typeof m.expected==="number"&&typeof actual==="number"){
    const delta=actual-m.expected;
    return {...m,actual,absoluteError:Math.abs(delta),relativeErrorPct:Math.abs(m.expected)>1e-12?100*delta/Math.abs(m.expected):null,matched:Math.abs(delta)<=Math.max(m.absoluteTolerance,m.relativeTolerance*Math.abs(m.expected)),present:true};
  }
  return {...m,actual,absoluteError:null,relativeErrorPct:null,matched:actual===m.expected,present:true};
}
export function runExternalEmpiricalPack(pack:ExternalBenchmarkPack,sha256:string,engine:Pick<EmpiricalCalculatorPort,"evaluate">|undefined):ExternalBenchmarkReport{
  const cases:ExternalBenchmarkReceipt[]=pack.cases.map(c=>{
    if(!engine)return {caseId:c.id,methodId:c.methodId,basis:c.basis,status:"NOT_RUN",domainStatus:"not_run",metrics:[],reason:"No calculation engine.",warnings:[]};
    try{
      const r=engine.evaluate(c.methodId,c.inputs);
      if(r.methodId!==c.methodId)throw new Error("Returned method identity differs from request.");
      const metrics=c.metrics.map(m=>metricReceipt(m,r));
      const unqualified=c.basis==="held" || c.basis==="reference"&&r.domainStatus!=="in_domain";
      const status:ExternalBenchmarkStatus=unqualified?"HELD":metrics.every(m=>m.matched)?"PASS":"FAIL";
      return {caseId:c.id,methodId:c.methodId,basis:c.basis,status,domainStatus:r.domainStatus,metrics,reason:unqualified?c.basisNote:status==="PASS"?"Declared metric controls matched; engineering authority remains limited to the selected basis.":"At least one declared metric did not match.",warnings:r.warnings};
    }catch(e){return {caseId:c.id,methodId:c.methodId,basis:c.basis,status:"FAIL",domainStatus:"input_error",metrics:[],reason:e instanceof Error?e.message:String(e),warnings:[]};}
  });
  return {ranAtIso:new Date().toISOString(),packTitle:pack.title,packSha256:sha256,total:cases.length,passedReference:cases.filter(c=>c.status==="PASS"&&c.basis==="reference").length,passedDiagnostic:cases.filter(c=>c.status==="PASS"&&c.basis==="diagnostic").length,failed:cases.filter(c=>c.status==="FAIL").length,held:cases.filter(c=>c.status==="HELD").length,notRun:cases.filter(c=>c.status==="NOT_RUN").length,cases};
}
