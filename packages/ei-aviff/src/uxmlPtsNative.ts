import type { PipeSourceOperatingEvidence, PipingComponentGraphicSpec, PipingNodeSpec, PipingSegmentSpec, PipingSupportRecordSpec, UxmlParseResult, Vec3 } from "@g3d/core-contracts";
import { supportSpanClass } from "@g3d/core-contracts";
import { extractUxmlComponentGraphic } from "./uxmlExtractors";
import { extractDiagnostics, numOrNull, rec, strVal, type ParsedUxmlDocument, type RawRecord } from "./uxmlModel";
import { preserveStructuralSource } from "./uxmlStructuralSource";
import { ptsProcessProjection } from "./uxmlPtsProcess";

const NATIVE = "pipetools-iso3d-sketch/v1";
const fail = (message: string): never => { throw new Error("PipingTools native UXML: "+message); };
const number = (v: unknown) => numOrNull(v) ?? undefined;
const nonnegative = (v: unknown) => { const n=number(v); return n!==undefined && n>=0 ? n : undefined; };
const tempC = (v: unknown) => {const n=number(v);return n===undefined?undefined:(n-32)*5/9;};
const pressurePa = (v: unknown) => {const n=nonnegative(v);return n===undefined?undefined:n*1e6;};
export function isPtsNativeUxml(doc: ParsedUxmlDocument): boolean {
  if (doc.header.source===NATIVE || doc.adapter.kind==="ISO3D_ROUNDTRIP_ADAPTER") {
    if(doc.header.source!==NATIVE || doc.adapter.kind!=="ISO3D_ROUNDTRIP_ADAPTER" ||
      rec(doc.adapter.isoDocState).schema!==NATIVE) fail("inconsistent native dialect identifiers.");
    return true;
  }
  return false;
}
const unique = (rows:RawRecord[], kind:string) => {
  const result=new Map<string,RawRecord>();
  for(const row of rows){const id=strVal(row.id);if(!id||result.has(id))fail(`missing or duplicate ${kind} ID ${id}.`);result.set(id,row);}
  return result;
};
function exactPoint(row:RawRecord): Vec3 {
  const p=row.point;
  if (!Array.isArray(p)||p.length!==3||!p.every(v=>typeof v==="number"&&Number.isFinite(v)))fail(`invalid point at ${row.id}.`);
  const [x,y,z]=p as number[];return [x/1000,z/1000,-y/1000];
}
const mappedAxis=(axis:string)=>axis==="Y"?"Z":axis==="Z"?"Y":"X";
function supportsFor(row:RawRecord, anchor:RawRecord, diagnostic:(code:string,id:string,message:string)=>void):PipingSupportRecordSpec[] {
  const id=strVal(row.id), family=strVal(row.supportKind).toUpperCase();
  if(!family) fail(`missing support kind at ${id}.`);
  if(anchor.restraint!==undefined&&row.restraint!==undefined&&anchor.restraint!==row.restraint)fail(`conflicting restraint at ${id}.`);
  if(anchor.contacts!==undefined&&JSON.stringify(anchor.contacts)!==JSON.stringify(row.contacts))fail(`conflicting native contact rows at ${id}.`);
  const meta=rec(anchor.meta),attrs={...row,sourceSupportAnchorId:strVal(row.supportAnchorId)};
  const review=(message:string)=>{diagnostic("PIPETOOLS_SUPPORT_REVIEW",id,message);return [{id,family,sourceAttrs:{...attrs,nativeLawUnresolved:true,nativeLawReviewMessage:message}}];};
  // Native source duplicates are witnesses, not alternative authority.
  if(meta.contacts!==undefined&&JSON.stringify(meta.contacts)!==JSON.stringify(row.contacts))return review("Conflicting native contact witnesses; original laws retained, direction unresolved.");
  if(meta.springs!==undefined&&JSON.stringify(meta.springs)!==JSON.stringify(row.springs))return review("Conflicting native spring witnesses; original rates retained, direction unresolved.");
  const contacts=Array.isArray(row.contacts)?row.contacts:[];
  const held=Object.entries(rec(rec(meta.sketcherSupport).restraint)).filter(([axis,v])=>["x","y","z"].includes(axis)&&v===true);
  const clearances=rec(rec(row.meta).isoSupport).clearances;
  if(Array.isArray(clearances)&&held.some(([axis])=>!clearances.some(v=>{const c=rec(v);return strVal(c.axis).toLowerCase()===axis&&c.neg===0&&c.pos===0;})))return review("Conflicting ideal-axis clearance; original support retained, direction unresolved.");
  if(contacts.some(v=>held.some(([axis])=>axis===strVal(rec(v).axis).toLowerCase())))return review("Contact and ideal restraint on same axis; original claims retained, direction unresolved.");
  if(!contacts.length){
    if(family==="SPRING"&&row.springs!==undefined){
      const rates=Object.entries(rec(row.springs));
      if(!rates.length||rates.some(([axis,k])=>!["x","y","z"].includes(axis)||typeof k!=="number"||!Number.isFinite(k)||k<=0))return review("Invalid or unknown native spring rate; original law retained.");
      return rates.map(([axis,k],i)=>({id:i?id+"#"+(i+1):id,family,axis:mappedAxis(axis.toUpperCase()),sign:"±",springResolved:true,sourceAttrs:{...attrs,nativeSpringRateNPerMm:k}}));
    }
    if(["GUIDE","STOP","GUIDE_STOP"].includes(family)&&held.length)return held.map(([axis],i)=>({id:i?id+"#"+(i+1):id,family,axis:mappedAxis(axis.toUpperCase()),sign:"±",gapMm:0,sourceAttrs:{...attrs,nativeIdealAxis:true}}));
    if(family!=="ANCHOR") return review(`${family} source law retained; explicit directional mechanics not supplied.`);
    return [{id,family,sourceAttrs:attrs}];
  }
  if(contacts.some(value=>{const c=rec(value);return c.bilateral!==undefined&&typeof c.bilateral!=="boolean"||c.bilateral===true&&c.gapMm!==0;}))return review("Uncertain bilateral contact declaration; original laws retained, direction unresolved.");
  return contacts.map((value,i)=>{
    const c=rec(value),axis=strVal(c.axis).toUpperCase(),sgn=number(c.sign);
    if(strVal(c.nodeId)!==strVal(row.supportAnchorId))fail(`contact host mismatch at ${id}.`);
    if(!["X","Y","Z"].includes(axis)||(sgn!==1&&sgn!==-1))fail(`invalid signed contact at ${id}.`);
    const sign=c.bilateral===true?"±":(axis==="Y"?-sgn!:sgn!)>0?"+":"-";
    const gap=nonnegative(c.gapMm);
    if(c.gapMm!==undefined&&gap===undefined)fail(`invalid gap at ${id}.`);
    if(c.frictionCoefficient!==undefined&&nonnegative(c.frictionCoefficient)===undefined)fail(`invalid friction at ${id}.`);
    for(const k of ["normalStiffnessNPerMm","tangentialStiffnessNPerMm"])if(c[k]!==undefined&&nonnegative(c[k])===undefined)fail(`invalid ${k} at ${id}.`);
    // Source values, including contact ID and both stiffnesses, travel with the displayed law.
    return {id:i? id+"#"+(i+1):id,family,axis:mappedAxis(axis),sign,gapMm:gap,sourceAttrs:{...attrs,...c,nativeReactionDirection:true}};
  });
}
function exactMemberSection(c:RawRecord,s:RawRecord) {
  const od=number(s.diameter),wall=number(s.thickness),m=rec(s.meta);
  if(od===undefined||wall===undefined||od<=0||wall<=0||2*wall>=od)fail(`invalid explicit pipe section at ${s.id}.`);
  const dims=rec(rec(c.derived).dimensions),pipe=rec(m.pipe);
  for(const v of [c.diameter,dims.odMm,m.od_mm,pipe.od_mm])if(v!==undefined&&number(v)!==od)fail(`conflicting OD at ${s.id}.`);
  for(const v of [c.thickness,dims.wallMm,dims.wallThicknessMm,m.wall_mm,pipe.wall_mm])if(v!==undefined&&number(v)!==wall)fail(`conflicting wall at ${s.id}.`);
  if(c.material!==undefined&&s.material!==undefined&&c.material!==s.material)fail(`conflicting material at ${s.id}.`);
  const cm=rec(c.meta);
  for(const k of ["flangeMatingNodeId","flangeMatingBasis","outletOdMm","outletWallMm","subtype","endType","facing","flangeOdMm","faceToFaceMm","schedule","tOperate","tInstall","internalMPa","externalMPa","fluidDensityKgM3","insulationMm","insulationDensityKgM3","materialDensityKgM3"])
    if(cm[k]!==undefined&&m[k]!==undefined&&cm[k]!==m[k])fail(`conflicting ${k} at ${s.id}.`);
  return {od:od!,wall:wall!,m,material:strVal(s.material||c.material)||undefined};
}
function nativeOperatingEvidence(s:RawRecord,c:RawRecord,section:ReturnType<typeof exactMemberSection>):PipeSourceOperatingEvidence{
  const {m,od,wall,material}=section;
  const ins=nonnegative(m.insulationMm),rhoIns=nonnegative(m.insulationDensityKgM3);
  return {componentId:strVal(c.id),componentKind:strVal(c.normalizedType||s.type),materialId:material,
    outerDiameterMm:od,wallThicknessMm:wall,installationTempC:tempC(m.tInstall),temperature1C:tempC(m.tOperate),
    pressure1Pa:pressurePa(m.internalMPa),pressureBasis:"REFERENCE_UNSPECIFIED",fluidDensityKgM3:nonnegative(m.fluidDensityKgM3),
    metalDensityKgM3:nonnegative(m.materialDensityKgM3),insulationThicknessMm:ins,insulationDensityKgM3:rhoIns,
    insulationMassKgM:ins===0?0:ins!==undefined&&rhoIns!==undefined?Math.PI*((od/2000+ins/1000)**2-(od/2000)**2)*rhoIns:undefined,
    corrosionAllowanceMm:nonnegative(m.corrosionAllowanceMm)};
}
function nativeGraphic(c:RawRecord,s:RawRecord,aId:string,bId:string) {
  const result=extractUxmlComponentGraphic(c,.001,"+Z"),m=rec(s.meta),type=strVal(s.type).toUpperCase();
  if(!result.componentGraphic)return result;
  const graphic:PipingComponentGraphicSpec={...result.componentGraphic,
    subtype:strVal(m.subtype)||result.componentGraphic.subtype,
    endPrep:strVal(m.endType)||result.componentGraphic.endPrep};
  if(type==="FLANGE") {
    const mate=strVal(m.flangeMatingNodeId);
    if(mate&&mate!==aId&&mate!==bId)fail(`flange mating node is not an endpoint at ${s.id}.`);
    if(mate)graphic.flangeMatingFace=mate===aId?"EP1":"EP2";
    if(nonnegative(m.flangeOdMm)!==undefined)graphic.flangeOdMm=nonnegative(m.flangeOdMm);
  }
  if(type==="REDUCER") {
    const od=number(m.outletOdMm),wall=number(m.outletWallMm);
    if(m.outletOdMm!==undefined&&(od===undefined||od<=0)||m.outletWallMm!==undefined&&(wall===undefined||wall<=0)||od!==undefined&&wall!==undefined&&2*wall>=od)fail(`invalid explicit reducer outlet section at ${s.id}.`);
    if(od!==undefined)graphic.smallOdMm=od;
    if(wall!==undefined)graphic.smallWallMm=wall;
    graphic.isEccentric=strVal(m.subtype).toUpperCase()==="ECCENTRIC";
  }
  return {...result,componentGraphic:graphic};
}
export function buildPtsNativeNetwork(doc:ParsedUxmlDocument,fileName:string):UxmlParseResult{
  if(doc.axes.storedUnit!=="mm"||doc.axes.storedUp!=="+Z"||strVal(doc.header.unit).toLowerCase()!=="mm")fail("unsupported native coordinate units/axes.");
  const diagnostics=extractDiagnostics(doc);
  const warn=(code:string,id:string,message:string)=>diagnostics.push({severity:"warning" as const,code,recordId:id,message});
  const anchors=unique(doc.anchors,"anchor"),components=unique(doc.components,"component"),sourceMembers=unique(doc.segments,"segment");
  const ports=unique(doc.ports,"port"),supportRows=unique(doc.supports,"support");
  const nodes:PipingNodeSpec[]=[...anchors].map(([id,a])=>({id,label:id,positionM:exactPoint(a),sourceAnchorIds:[id],kind:"free"}));
  const lookup=new Map(nodes.map(n=>[n.id,n]));
  // Native ports point directly to logical anchor IDs, not reciprocal port IDs.
  const portsByComponent=new Map<string,RawRecord[]>();
  for(const [id,p] of ports){const a=strVal(p.anchorId),cid=strVal(p.componentId);if(!anchors.has(a)||!components.has(cid)||strVal(p.connectsTo)!==a)fail(`invalid native direct port ${id}.`);
    const list=portsByComponent.get(cid)??[];list.push(p);portsByComponent.set(cid,list);
  }
  const segments:PipingSegmentSpec[]=[];
  const source=preserveStructuralSource(doc);
  for(const [id,s] of sourceMembers){
    const cid=strVal(s.componentId),c=components.get(cid),aId=strVal(s.startAnchorId),bId=strVal(s.endAnchorId),a=lookup.get(aId),b=lookup.get(bId);
    if(!c||!a||!b||aId===bId)fail(`invalid component or connectivity at ${id}.`);
    const len=Math.hypot(...a!.positionM.map((v,i)=>v-b!.positionM[i]));
    if(len<=0)fail(`zero-length member ${id}.`);
    const cp=portsByComponent.get(cid)??[];
    if(cp.length!==2||!cp.some(p=>p.role==="EP1"&&p.anchorId===aId)||!cp.some(p=>p.role==="EP2"&&p.anchorId===bId))fail(`native endpoints/ports disagree at ${id}.`);
    const type=strVal(s.type).toUpperCase();
    if(strVal(c!.normalizedType||c!.type).toUpperCase()!==type)fail(`conflicting component type at ${id}.`);
    if(!["PIPE","ELBOW","BEND","REDUCER","FLANGE","VALVE","TEE","RIGID"].includes(type))fail(`unsupported native component type ${type} at ${id}.`);
    const section=exactMemberSection(c!,s),{od,wall,m}=section;
    const op=ptsProcessProjection({phase:m.fluidPhase,density:m.fluidDensityKgM3,velocity:m.fluidVelocityMs,sound:m.speedOfSoundMs,
      pressurePa:pressurePa(m.internalMPa),viscosity:m.fluidViscosityPaS,supportClass:m.supportClass},diagnostics,id);
    const item=nativeOperatingEvidence(s,c!,section);source.operatingEvidence[cid]=item;
    let supportClass=op.explicitSupport??"medium";
    if(!op.explicitSupport){try{supportClass=supportSpanClass(Math.min(762,Math.max(60,od)),len);}catch{/* display only */}}
    const cg=nativeGraphic(c!,s,aId,bId);
    if(type!=="PIPE")warn("PIPETOOLS_NATIVE_FITTING_REVIEW",id,"Native fitting chord and declared section retained; review installed fitting geometry and endpoint semantics from original.");
    const {explicitSupport:_,...process}=op;
    segments.push({id,label:id,startNodeId:aId,endNodeId:bId,sourceBinding:{componentId:cid,segmentId:id,startAnchorId:aId,endAnchorId:bId,startStationMm:0,endStationMm:len*1000},
      npsLabel:strVal(m.nps)||"Custom",schedule:strVal(m.schedule)||"Custom",outerDiameterMm:od,wallThicknessMm:wall,
      sectionSource:"Explicit PipingTools native source section",...process,supportClass,...cg});
  }
  for(const [id,s] of supportRows){
    const aId=strVal(s.supportAnchorId),a=anchors.get(aId),node=lookup.get(aId);
    if(!a||!node)fail(`unknown support anchor at ${id}.`);
    const rows=supportsFor(s,a!,warn);node!.supports=[...(node!.supports??[]),...rows];
    node!.kind=rows.some(r=>r.family==="ANCHOR")?"anchor":node!.kind==="anchor"?"anchor":"guide";
  }
  for(const [id,a] of anchors)if(a.restraint!==undefined&&a.restraint!=="FREE"&&!lookup.get(id)!.supports?.length)warn("PIPETOOLS_SUPPORT_REVIEW",id,"Anchor restraint lacked a separate native support record; no law inferred.");
  if(!nodes.length)fail("no valid geometry anchors.");
  const name=fileName.replace(/\.(uxml|xml)$/i,"")||"Imported PipingTools";
  const meta={schemaVersion:doc.schemaVersion,profile:doc.profile,modelId:name,purpose:"PipingTools native source review",axes:doc.axes,
    exportLocks:doc.exportLocks,diagnostics,componentCount:doc.components.length,anchorCount:doc.anchors.length,portCount:doc.ports.length,
    segmentCount:doc.segments.length,supportCount:doc.supports.length,visualElbowCount:0,unresolvedSupportCount:diagnostics.filter(d=>d.code==="PIPETOOLS_SUPPORT_REVIEW").length};
  return {dialect:"uxml-topology-v1",network:{id:`uxml_${Date.now().toString(36)}`,name,nodes,segments,uxmlMeta:meta,structuralSource:source},meta};
}
