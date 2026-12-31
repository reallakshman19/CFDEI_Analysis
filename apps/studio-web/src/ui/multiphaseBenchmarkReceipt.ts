/** Read-only benchmark receipt presentation. Imported data are never a trusted qualification
 * or a structural load. Physical pass/fail is deliberately not inferred from numeric agreement. */
type JsonRecord=Record<string,unknown>;
export interface MultiphaseStation {x:number;computed:number;reference?:number;errorPct?:number;note:string}
export interface MultiphaseView {name:string;method:string;axisLabel:string;quantityLabel:string;status:string;rows:MultiphaseStation[];note:string;xMin?:number;yMax?:number;referenceLegend?:string}
const obj=(v:unknown):JsonRecord=>{if(!v||typeof v!=="object"||Array.isArray(v))throw Error("Expected structured benchmark record.");return v as JsonRecord};
const list=(v:unknown,max:number):unknown[]=>{if(!Array.isArray(v)||v.length===0||v.length>max)throw Error("Invalid or excessive benchmark row count.");return v};
const num=(v:unknown):number=>{if(typeof v!=="number"||!Number.isFinite(v))throw Error("Benchmark contains a nonfinite or missing quantity.");return v};
const text=(v:unknown,fallback:string)=>typeof v==="string"&&v.trim()&&v.length<=512?v:fallback;
function ordered(rows:MultiphaseStation[]){if(rows.some((r,i)=>r.x<0||(i>0&&r.x<=rows[i-1].x)))throw Error("Station locations must be strictly increasing.");return rows;}
function alphaNote(value:unknown):string{
 if(value==null)return "Linear alpha convergence not reported; review actual solver log.";
 const a=obj(value),status=text(a.status,"Alpha audit not available"),method=text(a.method,"Unknown method");
 if(method!=="RAW_L1_LIMITER8")return method+" · "+status;
 const cap=a.iterationCapHits==null?"not reported":String(num(a.iterationCapHits));
 const raw=a.rawL1MaxM3s==null?"not reported":num(a.rawL1MaxM3s).toExponential(3)+" m³/s";
 return method+" · "+status+" · reported caps "+cap+" · raw L1 "+raw+"; physical qualification remains held.";
}
function venturi(v:unknown):MultiphaseView{
 const c=obj(v),name=text(c.case,"Venturi"),status=text(c.status,"HOLD_IMPORTED_STATUS_UNKNOWN");
 if(!status.includes("HOLD")&&!status.includes("CONTROL"))throw Error("Unsupported cavitation benchmark status.");
 if(c.trajectoryCompletion===false){return {name,method:"3D finite-volume phase change",axisLabel:"x/L",quantityLabel:"Vapour area fraction",status:"HOLD_INCOMPLETE_ACTUAL_SOLVER",rows:[],note:text(c.reason,"No completed actual solver trajectory.")+" "+alphaNote(c.alphaAudit)};}
 const rows=ordered(list(c.records,100).map(raw=>{
  const r=obj(raw),x=num(r.xOverL),computed=num(r.computedAreaMeanVoid);
  if(x>1||computed<-.001||computed>1.001)throw Error("Invalid venturi station or area mean.");
  const measured=r.measuredAreaIntegralOverNominal==null?undefined:num(r.measuredAreaIntegralOverNominal);
  if(measured!==undefined&&(measured<=0||measured>1))throw Error("Invalid experimental area fraction.");
  const geometry=r.areaErrorPct==null?undefined:num(r.areaErrorPct);
  const integral=r.computedIntegralOverSourceNominal==null?undefined:num(r.computedIntegralOverSourceNominal);
  const comparable=measured!==undefined&&geometry!==undefined&&Math.abs(geometry)<=5&&integral!==undefined&&integral>=-.001&&integral<=1.06;
  const error=comparable?100*(integral!-measured!)/measured!:undefined;
  if(error!==undefined&&r.errorPct!=null&&Math.abs(num(r.errorPct)-error)>1e-7)throw Error("Receipt area discrepancy fails independent reconstruction.");
  return {x,computed:comparable?integral!:computed,reference:comparable?measured:undefined,errorPct:error,note:comparable?"Area-matched comparison":measured===undefined?"No measured target":"Geometry/basis not qualified"};
 }));
 return {name,method:"3D finite-volume phase change",axisLabel:"x/L",quantityLabel:"Vapour area fraction",status,rows,note:alphaNote(c.alphaAudit)};
}
function slug(v:unknown,name:string):MultiphaseView{
 const c=obj(v);if(c.numericalCompletion!==true)throw Error("No complete actual slug solver trajectory: "+text(c.reason,"held or missing results"));
 const rows=ordered(list(c.stationResults??c.stations,100).map(raw=>{
  const r=obj(raw),x=num(r.stationM),computed=num(r.weightedMeanHoldup);
  if(computed<-.001||computed>1.001)throw Error("Invalid liquid holdup.");
  const n=r.qualifiedFastFrontEvents==null?undefined:num(r.qualifiedFastFrontEvents);
  if(n!==undefined&&(!Number.isInteger(n)||n<0))throw Error("Invalid front count.");
  const hz=r.fastFrontFrequencyHz==null?undefined:num(r.fastFrontFrequencyHz);
  const published=r.publishedApproxHz==null?undefined:num(r.publishedApproxHz);
  return {x,computed,note:n===undefined?"Last station; no downstream discrimination":n===0?"No matched fast fronts":String(n)+" matched fast fronts"+(hz!==undefined?" / "+hz.toFixed(3)+" Hz":"")+(published!==undefined?"; published ≈"+published+" Hz (not equivalent)":"")};
 }));
 return {name,method:"3D finite-volume stratified VOF",axisLabel:"Station (m)",quantityLabel:"Liquid holdup",status:text(c.status,"HOLD_IMPORTED_STATUS_UNKNOWN"),rows,note:"Short-window front counts are not measured slug-frequency or bend-force qualification."};
}
function mohmmed(v:JsonRecord):MultiphaseView{
 const name="Mohmmed 81D natural slug";
 if(v.numericalCompletion!==true)return {name,method:"3D FVM stratified VOF",axisLabel:"Chord threshold",quantityLabel:"Frequency (Hz)",status:"HOLD_INCOMPLETE_ACTUAL_H02",rows:[],note:text(v.reason,"No complete actual trajectory.")};
 const m=obj(v.model),source=obj(v.source),obs=obj(list(source.observations,1)[0]);
 if(m.sourceCase!=="MOHMMED_81D_MIDDLE"||source.doi!=="10.1016/j.dib.2017.11.026"||
  Math.abs(num(m.lengthM)-8)>1e-9||Math.abs(num(m.diameterM)-.074)>1e-9||Math.abs(num(m.superficialGasMs)-2.094)>1e-9||Math.abs(num(m.superficialLiquidMs)-.86)>1e-9||Math.abs(num(obs.stationM)-5.994)>1e-9||Math.abs(num(obs.approxFrequencyHz)-.671841)>1e-9)throw Error("Reported source case and 81D reference do not agree.");
 const duration=num(v.observationSeconds);if(duration<30||duration>num(m.durationS))throw Error("No complete 30 s censored observation.");
 const table=obj(v.thresholdSensitivity),rows=[.8,.85,.9].map(x=>{
  const r=obj(table[String(x)]),count=num(r.speedQualifiedEvents),hz=num(r.frequencyHz);
  if(count<0||!Number.isInteger(count)||Math.abs(hz-count/duration)>1e-9)throw Error("Reported count and observed frequency disagree.");
  const error=100*(hz/.671841-1);
  if(Math.abs(num(r.signedFrequencyDeltaPct)-error)>1e-7)throw Error("Reported 81D diagnostic error disagrees.");
  const length=r.meanTransitLengthProxyOverD==null?"no matched length proxy":num(r.meanTransitLengthProxyOverD).toFixed(3)+"D proxy (not camera-equivalent)";
  return {x,computed:hz,reference:.671841,errorPct:error,note:count+" matched fronts; "+length};
 });
 return {name,method:"3D finite-volume stratified VOF",axisLabel:"Chord threshold",quantityLabel:"Matched frequency (Hz)",
  status:"HOLD_PHYSICAL_MOHMMED_81D",rows,note:"Source frequency is measured; numerical chord and transit-length proxy are not camera-equivalent. Translation source station unspecified; no physical force/fatigue claim.",xMin:.8,yMax:Math.max(.8,...rows.map(r=>r.computed*1.1)),referenceLegend:"Measured source (diagnostic only)"};
}
export function parseMultiphaseBenchmarkReceipt(raw:string):MultiphaseView[]{
 if(raw.length>4_000_000)throw Error("Receipt exceeds 4 MB review bound.");
 const v=obj(JSON.parse(raw));
 if((typeof v.status==="string"&&v.status.includes("H02"))||(v.model&&obj(v.model).sourceCase==="MOHMMED_81D_MIDDLE"))return [mohmmed(v)];
 if(v.cases!==undefined)return list(v.cases,20).map(venturi);
 if(v.runs!==undefined){
  const entries=Object.entries(obj(v.runs));
  for(const raw of Array.isArray(v.missingOrIncomplete)?v.missingOrIncomplete:[]){const missing=obj(raw);const tag=text(missing.tag,"");if(tag&&!entries.some(([k])=>k===tag))entries.push([tag,{numericalCompletion:false}]);}if(!entries.length||entries.length>20)throw Error("Unsupported matrix size.");
  return entries.map(([name,r])=>obj(r).numericalCompletion===true?slug(r,name):{name,method:"3D finite-volume stratified VOF",axisLabel:"Station (m)",quantityLabel:"Liquid holdup",status:"HOLD_MISSING_ACTUAL_COMPARISON",rows:[],note:"No complete solver trajectory; no numerical or physical result inferred."});
 }
 if(v.stationResults!==undefined)return [slug(v,"Stratified VOF case")];
 throw Error("Choose a venturi comparison, slug comparison, or slug matrix JSON.");
}
