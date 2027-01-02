import {attachmentKind,resolveAttachment} from "./empiricalTransferValidation";
import { useEffect, useRef, useState } from "react";
import type {
  EmpiricalCalculatorPort,
  EmpiricalFieldMap,
  EmpiricalFieldProvenance,
  EmpiricalMethodId,
  EmpiricalSignedSnapshot,
  EmpiricalTemplateRecord,
  EmpiricalWorkspaceTabId,
  EngineeringUnitSystem,
  PersistedEmpiricalState,
  PipingNetworkSpec,
} from "@g3d/core-contracts";
import { EMPIRICAL_METHODS, INITIAL_EMPIRICAL_INPUTS } from "./empiricalFieldDefs";
import {
  INITIAL_MECHANISM_INPUTS,
  WORKSPACE_CATALOG,
  applyLinkedModelToMethod,
  buildProvenanceMap,
  computeInputDigest,
  evaluateWorkspaceMethod,
} from "./empiricalModelBridge";
import {
  buildDefaultStandaloneEmpiricalState,
  cloneInputsRecord,
  evaluateAllEmpiricalMethods,
  loadStandaloneEmpiricalState,
  saveStandaloneEmpiricalState,
  seedInitialTemplates,
} from "./empiricalStateStorage";
import {
  cloneTemplateForEdit,
  createBlankTemplate,
  deleteTemplateRecord,
  parseImportedEmpiricalPayload,
  renameTemplateRecord,
  serializeTemplateLibrary,
} from "./empiricalTemplates";
import { type HistoryStack, fitUsUnits, PARAM_BOUNDS, normalizeCoupledGeometry, pushHistory, stepRedo, stepUndo } from "./parametric2dCore";

export { buildDefaultStandaloneEmpiricalState, evaluateAllEmpiricalMethods, loadStandaloneEmpiricalState, saveStandaloneEmpiricalState };

export type ActiveWorkspaceTab = EmpiricalWorkspaceTabId;
export interface EmpiricalHandoffSeed {
  method?: EmpiricalMethodId;
  inputs?: Partial<EmpiricalFieldMap>;
  nonce: number;
}
type MethodKey = Exclude<EmpiricalWorkspaceTabId, "benchmarks">;

export interface LinkedPipingContext {
  network?: PipingNetworkSpec | null;
  revision?: number;
  asmeMaterialId?: string;
  designTempC?: number;
  unitSystem?: EngineeringUnitSystem;
}

type Draft={
  inputs:EmpiricalFieldMap; provenance:Record<string,EmpiricalFieldProvenance>; overrides:Record<string,boolean>;
  model?:string; segment?:string; attachment?:string; rev?:number; template:string;
};
const keys=Object.keys(WORKSPACE_CATALOG) as MethodKey[];
function byTab<T>(read:(tab:MethodKey)=>T){
  return Object.fromEntries(keys.map(k=>[k,read(k)])) as Record<MethodKey,T>;
}
const now=()=>new Date().toISOString();
function physicalReference(network:PipingNetworkSpec|undefined|null,d:Draft){
  const host=network?.segments.find(s=>s.id===d.segment);
  if(!host||!network||network.id!==d.model)return;
  const ports=[host.startNodeId,host.endNodeId].map(id=>network.nodes.find(n=>n.id===id));
  const [a,b]=ports;
  if(!a||!b)return;
  const delta=b.positionM.map((v,j)=>v-a.positionM[j]);
  const len=Math.hypot(...delta);
  if(!len)return;
  return {modelId:network.id,revision:d.rev??0,segmentId:host.id,start:a.id,end:b.id,
    ports:[a,b].map(n=>({id:n.id,name:n.label,positionM:[...n.positionM],supports:n.supports??[]})),
    attachmentNodeId:d.attachment,axis:delta.map(n=>n/len),serviceInputs:network.assemblyInputs};
}
function readDraft(initial:PersistedEmpiricalState,k:MethodKey):Draft{
  const inputs=k==="mechanical"||k==="multiphase_slug"?initial.mechanismInputs?.[k]??INITIAL_MECHANISM_INPUTS[k]:
    initial.inputsByMethod?.[k]??INITIAL_EMPIRICAL_INPUTS[k];
  const model=initial.linkModeByTab?.[k]?initial.linkIds?.[k]:undefined;
  return {inputs,template:initial.activeTemplateByTab?.[k]??"starter_"+k,model,segment:initial.segmentIds?.[k]||undefined,attachment:initial.attachmentIds?.[k]||undefined,
    rev:initial.linkedModelRevisionByTab?.[k]??undefined,overrides:initial.fieldOverrides?.[k]??{},
    provenance:initial.fieldSources?.[k]??buildProvenanceMap(inputs,"preset","Starter")};
}

export function useEmpiricalPersistence(
  engine: EmpiricalCalculatorPort | undefined,
  savedState: PersistedEmpiricalState | undefined,
  handoffSeed: EmpiricalHandoffSeed | null | undefined,
  onPersistState: ((state: PersistedEmpiricalState) => void) | undefined,
  linkedCtx?: LinkedPipingContext
) {
  const [initial]=useState(()=>savedState??(linkedCtx?.network?buildDefaultStandaloneEmpiricalState():loadStandaloneEmpiricalState()));
  const [activeTab,setActiveTab]=useState<ActiveWorkspaceTab>(initial.activeWorkspaceTab??initial.activeMethod??"fit");
  const [drafts,setDrafts]=useState(()=>byTab(k=>readDraft(initial,k)));
  const [templates,setTemplates]=useState(()=>seedInitialTemplates(initial.templates));
  const [snapshotsByTab,setSnapshots]=useState(()=>initial.snapshotsByTab??{});
  const [historyByTab,setHistory]=useState(()=>byTab<HistoryStack<Draft>>(()=>({past:[],future:[]})));
  const [undoOpenByTab,setPrevious]=useState<Partial<Record<MethodKey,{draft:Draft;snaps:EmpiricalSignedSnapshot[]}>>>({});
  const [batchReport,setBatch]=useState(initial.lastBatchReport);
  const [receivedSeed,receive]=useState(initial.receivedSeed);
  const [drag,setDrag]=useState<Draft>();
  const [inputError,setInputError]=useState("");
  const [storageError,notify]=useState("");
  const network=linkedCtx?.network;
  const inputsByTab=byTab(k=>drafts[k].inputs);
  const linkedByTab=byTab(k=>!!drafts[k].model);
  const provenanceByTab=byTab(k=>drafts[k].provenance);
  const overridesByTab=byTab(k=>drafts[k].overrides);
  const activeTemplateByTab=byTab(k=>drafts[k].template);
  const digest=(k:MethodKey,d=drafts[k])=>computeInputDigest(k,d.inputs,d.model,d.rev,d.attachment);
  function linkProblem(k:MethodKey){
    const d=drafts[k];
    if(!d.model)return "";
    if(d.model!==network?.id||!network.segments.some(s=>s.id===d.segment))return "Source model or segment changed. Re-link or detach.";
    if(d.rev!==(linkedCtx?.revision??0))return "3D model changed. Re-sync to use current geometry.";
    if(attachmentKind(k)){const host=network.segments.find(s=>s.id===d.segment)!;const resolved=resolveAttachment(network,host,k,d.attachment);if(resolved.issue)return resolved.issue;if(d.attachment!==resolved.node?.id)return "Attachment identity changed or was not recorded. Re-link explicitly."; }
    return "";
  }
  function getTabStaleState(k:MethodKey){
    const s=snapshotsByTab[k]?.[0];
    const reason=linkProblem(k)||(!s?"Not run yet":s.stale?"Historical result. Recalculate.":
      s.inputDigest!==digest(k)||s.segmentId!==drafts[k].segment?"Inputs changed since run":"");
    return {stale:!!reason,reason:reason||"Calculated revision "+s?.revision};
  }

  function exportState():PersistedEmpiricalState{
    const inputs=cloneInputsRecord();
    const results:PersistedEmpiricalState["resultsByMethod"]={};
    const valid=(k:MethodKey)=>getTabStaleState(k).stale?undefined:snapshotsByTab[k]?.[0]?.result;
    for(const {id} of EMPIRICAL_METHODS){inputs[id]=inputsByTab[id];results[id]=valid(id);}
    return {version:1,activeMethod:activeTab==="mechanical"||activeTab==="multiphase_slug"?"benchmarks":activeTab,
      activeWorkspaceTab:activeTab,inputsByMethod:inputs,resultsByMethod:results,
      mechanismInputs:{mechanical:inputsByTab.mechanical,multiphase_slug:inputsByTab.multiphase_slug},
      mechanismResults:{mechanical:valid("mechanical"),multiphase_slug:valid("multiphase_slug")},
      fieldSources:provenanceByTab,fieldOverrides:overridesByTab,activeTemplateByTab,linkModeByTab:linkedByTab,
      linkIds:byTab(k=>drafts[k].model??""),segmentIds:byTab(k=>drafts[k].segment??""),attachmentIds:byTab(k=>drafts[k].attachment??""),
      linkedModelRevisionByTab:byTab(k=>drafts[k].rev??null),templates:templates.filter(t=>!t.immutable),
      snapshotsByTab:byTab(k=>(snapshotsByTab[k]??[]).map((s,i)=>({...s,stale:!!i||getTabStaleState(k).stale}))),
      updatedIso:now(),lastBatchReport:batchReport,receivedSeed};
  }
  const mounted=useRef(false);
  useEffect(()=>{
    if(!mounted.current){mounted.current=true;return;}
    if(drag)return;
    const data=exportState();
    notify((network||saveStandaloneEmpiricalState(data))?"":"Local storage full. Export JSON to retain changes.");
    onPersistState?.(data);
  },[drafts,templates,activeTab,snapshotsByTab,batchReport,drag,receivedSeed]);
  useEffect(()=>{
    if(!handoffSeed?.method||receivedSeed===handoffSeed.nonce)return;
    receive(handoffSeed.nonce);const k=handoffSeed.method;setActiveTab(k);
    if(k!=="benchmarks"&&handoffSeed.inputs)change(k,handoffSeed.inputs,true,"Piping handoff");
  },[handoffSeed?.nonce]);

  function saveUndo(k:MethodKey,d:Draft){
    setHistory(h=>({...h,[k]:pushHistory(h[k],d)}));
  }
  function restore(k:MethodKey,redo=false){
    const r=(redo?stepRedo:stepUndo)(historyByTab[k],drafts[k]);
    if(r){setHistory({...historyByTab,[k]:r.stack});setDrafts({...drafts,[k]:r.value});}
  }
  function change(k:MethodKey,patch:EmpiricalFieldMap,undo=true,detail="Direct input",forceSrc?:"database"){
    const prior=drafts[k];setInputError("");
    const provenance={...prior.provenance},overrides={...prior.overrides};
    let inputs=prior.inputs;
    for(const [key,value] of Object.entries(patch)){
      if(value===undefined)continue;
      if(k==="fit"&&key==="units"&&engine&&(value==="SI"||value==="US")){
        try{inputs=engine.convertFitUnits(inputs,value);}catch(e){setInputError(String(e));return;}
      }else inputs=normalizeCoupledGeometry(k,inputs,key,value);
    }
    if(computeInputDigest(k,inputs)===computeInputDigest(k,prior.inputs))return;
    for(const key of Object.keys(inputs))if(inputs[key]!==prior.inputs[key]){
      if(k==="fit"&&patch.units&&key!=="units")continue;
      provenance[key]={source:inputs[key]===""?"missing":forceSrc&&!prior.model?forceSrc:prior.model?"override":"user",detail};
      if(prior.model)overrides[key]=true;
    }
    if(undo)saveUndo(k,prior);
    setDrafts({...drafts,[k]:{...prior,inputs,provenance,overrides}});
  }
  function commitDragGesture(k:MethodKey){
    if(drag&&digest(k,drag)!==digest(k))saveUndo(k,drag);
    setDrag(undefined);
  }
  function syncTabFromModel(k:MethodKey,segment?:string,resetKey?:string,attachmentId?:string){
    const d=drafts[k],target=segment??d.segment??network?.segments[0]?.id;
    const selected=network?.segments.find(s=>s.id===target);
    if(!network||!selected)return "Choose a model segment first.";
    const attachment=resolveAttachment(network,selected,k,attachmentId??(d.segment===target?d.attachment:undefined));if(attachment.issue)return attachment.issue;
    if(!physicalReference(network,{...d,model:network.id,segment:target}))return "Disconnected or zero-length host. No fields transferred.";
    const overrides={...d.overrides};
    if(resetKey)delete overrides[resetKey];
    const si=k==="fit"&&engine?engine.convertFitUnits(d.inputs,"SI"):d.inputs;
    const net={...network,segments:[selected,...network.segments.filter(s=>s!==selected)]};
    const applied=applyLinkedModelToMethod(k,si,overrides,net,linkedCtx?.asmeMaterialId??"SA_106_B",
      linkedCtx?.designTempC??20,"METRIC_BAR",attachment.node?.id);
    const inputs=k==="fit"&&engine&&d.inputs.units==="US"?engine.convertFitUnits({...applied.inputs,units:"SI"},"US"):applied.inputs;
    const provenance={...applied.provenance};
    for(const [key,p] of Object.entries(provenance))if(p.source==="preset"&&d.provenance[key])provenance[key]=d.provenance[key];
    saveUndo(k,d);
    setDrafts({...drafts,[k]:{...d,inputs,provenance,overrides,model:network.id,rev:linkedCtx?.revision??0,segment:target,attachment:attachment.node?.id}});
    return applied.summary+" · Remaining properties retain their displayed sources. Check pressure basis and service inputs.";
  }
  function detachTabFromModel(k:MethodKey){
    const d=drafts[k];saveUndo(k,d);
    setDrafts({...drafts,[k]:{...d,overrides:{},model:undefined,segment:undefined,attachment:undefined,rev:undefined}});
  }
  function runTabCalculation(k:MethodKey){
    const d=drafts[k],old=snapshotsByTab[k]??[];
    const result=evaluateWorkspaceMethod(k,d.inputs,engine);
    const snap:EmpiricalSignedSnapshot={revision:(old[0]?.revision??0)+1,inputDigest:digest(k),inputs:{...d.inputs},
      evaluatedAtIso:now(),linkedModelId:d.model??null,linkedModelRevision:d.rev??null,segmentId:d.segment,
      stale:!!linkProblem(k),result};
    setSnapshots({...snapshotsByTab,[k]:[snap,...old].slice(0,20)});
    return snap;
  }
  function load(k:MethodKey,d:Draft,snaps:EmpiricalSignedSnapshot[]){
    setPrevious({...undoOpenByTab,[k]:{draft:drafts[k],snaps:snapshotsByTab[k]??[]}});
    setHistory({...historyByTab,[k]:{past:[],future:[]}});
    setDrafts({...drafts,[k]:d});setSnapshots({...snapshotsByTab,[k]:snaps});setActiveTab(k);
  }
  function open(t:EmpiricalTemplateRecord,imported=false){
    const model=t.linkedToModel?t.linkedModelId??undefined:undefined;
    const snaps=t.history?.length?t.history:t.latestSnapshot?[t.latestSnapshot]:[];
    load(t.method,{inputs:{...t.parameters},template:t.id,overrides:{...t.overrides},provenance:{...t.provenance},
      segment:t.nodeOrSegmentRef??undefined,attachment:t.attachmentNodeRef??t.physicalReference?.attachmentNodeId,model,rev:t.linkedModelRevision??undefined},
      imported?snaps.map(s=>({...s,stale:true})):snaps);
  }
  function startBlank(k:MethodKey){
    const t=createBlankTemplate(k);setTemplates([...templates,t]);open(t);
  }
  function loadReference(k:MethodKey,inputs:EmpiricalFieldMap,label:string){
    const t=createBlankTemplate(k);
    const copy={...t,name:label,source:label,blank:false,parameters:{...inputs},
      provenance:buildProvenanceMap(inputs,"preset",label),inputDigest:computeInputDigest(k,inputs)};
    setTemplates([...templates,copy]);open(copy);
  }
  function draftTemplate(k:MethodKey){
    const d=drafts[k],base=templates.find(t=>t.id===d.template)??createBlankTemplate(k);
    const history=(snapshotsByTab[k]??[]).map((s,i)=>({...s,stale:!!i||getTabStaleState(k).stale}));
    const latest=history[0];
    const units:Record<string,string>={},bounds:NonNullable<EmpiricalTemplateRecord["parameterBounds"]>={};
    for(const key of Object.keys(d.inputs)){
      const b=PARAM_BOUNDS[key];
      const us=k==="fit"&&d.inputs.units==="US"&&fitUsUnits[key];
      if(us)units[key]=us;
      else if(b){units[key]=b.unit;bounds[key]={min:b.min,max:b.max,step:b.step};}
    }
    return {...base,blank:false,updatedIso:now(),parameters:{...d.inputs},provenance:d.provenance,
      sourceParameters:base.sourceParameters??base.parameters,
      physicalReference:linkProblem(k)?base.physicalReference:physicalReference(network,d),
      parameterUnits:units,parameterBounds:bounds,overrides:d.overrides,linkedToModel:!!d.model,
      linkedModelId:d.model??null,linkedModelName:d.model?network?.name:null,linkedModelRevision:d.rev??null,
      nodeOrSegmentRef:d.segment??null,attachmentNodeRef:d.attachment??null,inputDigest:digest(k),history,latestSnapshot:latest??null,
      calculationRevision:latest?.revision??0};
  }
  function saveTemplate(k:MethodKey,name?:string){
    const draft=draftTemplate(k),copy=!!name||draft.immutable||!templates.some(t=>t.id===draft.id);
    const t=copy?{...draft,...identity(draft,name??WORKSPACE_CATALOG[k].shortLabel+" custom")}:draft;
    setTemplates(copy?[...templates,t]:templates.map(v=>v.id===t.id?t:v));
    setDrafts({...drafts,[k]:{...drafts[k],template:t.id}});
  }
  function identity(t:EmpiricalTemplateRecord,name:string){
    const {createdIso,id,immutable}=cloneTemplateForEdit(t,name);
    return {createdIso,id,immutable,name};
  }
  function duplicateTemplate(id:string){
    const src=templates.find(t=>t.id===id);
    if(!src)return;
    const source=drafts[src.method].template===id?draftTemplate(src.method):src;
    const copy={...source,...identity(source,src.name+" (Copy)")};
    setTemplates([...templates,copy]);open(copy);
  }
  function deleteTemplate(id:string){
    const t=templates.find(v=>v.id===id);
    if(!t||t.immutable)return;
    setTemplates(deleteTemplateRecord(templates,id));
    if(drafts[t.method].template===id)open(templates.find(v=>v.id==="starter_"+t.method)!);
    setPrevious({});
  }
  function kHasInvalidUnits(t:EmpiricalTemplateRecord){
    if(t.method!=="fit")return false;
    if(!["SI","US"].includes(String(t.parameters.units??"SI")))return true;
    try{engine?.convertFitUnits(t.parameters,t.parameters.units==="US"?"SI":"US");return false;}catch{return true;}
  }
  function importJsonPayload(raw:string,name?:string){
    const pack=parseImportedEmpiricalPayload(raw,name);
    const selected=pack.templates.find(t=>t.method===pack.activeMethod)??pack.templates[0];
    if(!selected)throw Error("No supported templates in this file.");
    // A project file may contain all methods. Load only the requested tab into the current work.
    const added=pack.kind==="persisted_v1"?[selected]:pack.templates;
    for(const t of added){
      if(!t.parameters||typeof t.parameters!=="object"||Array.isArray(t.parameters)||
        Object.values(t.parameters).some(v=>!["number","string","boolean"].includes(typeof v)))throw Error("Invalid template inputs");
      const snapshots=[...(t.history??[]),...(t.latestSnapshot?[t.latestSnapshot]:[])];
      if(snapshots.some(s=>!s?.result||!Array.isArray(s.result.warnings)||!s.result.values||
        typeof s.result.values!=="object"||s.result.lof!==null&&typeof s.result.lof!=="number"))throw Error("Invalid calculation history");
      if(kHasInvalidUnits(t))throw Error("Invalid FIT unit system or numeric fields.");
      t.history=t.history?.map(s=>({...s,stale:true}));
      if(t.latestSnapshot)t.latestSnapshot={...t.latestSnapshot,stale:true};
    }
    setTemplates([...templates,...added]);open(selected,true);
    return {summary:"Imported "+added.length+" template(s). Recalculate historical results."};
  }
  return {activeTab,setActiveTab,inputsByTab,provenanceByTab,overridesByTab,linkedByTab,snapshotsByTab,
    historyByTab,undoOpenByTab,templates,activeTemplateByTab,batchReport,storageError:inputError||storageError,exportState,draftTemplate,
    updateField:(k:MethodKey,key:string,value:number|string|boolean)=>change(k,{[key]:value}),
    applySpecPatch:(k:MethodKey,patch:EmpiricalFieldMap,detail:string)=>change(k,patch,true,detail,"database"),
    applyDragPatch:(k:MethodKey,patch:EmpiricalFieldMap)=>change(k,patch,false,"2D drag"),
    beginGesture:(k:MethodKey)=>setDrag(drafts[k]),commitDragGesture,
    undoTab:(k:MethodKey)=>restore(k),redoTab:(k:MethodKey)=>restore(k,true),runTabCalculation,
    syncTabFromModel,detachTabFromModel,segment:(k:MethodKey)=>drafts[k].segment,attachment:(k:MethodKey)=>drafts[k].attachment,linkProblem,loadReference,
    openTemplate:(id:string)=>{const t=templates.find(x=>x.id===id);if(t)open(t);},startBlank,saveTemplate,
    makeMyOwn:(k:MethodKey)=>saveTemplate(k,WORKSPACE_CATALOG[k].shortLabel+" custom"),
    renameTemplate:(id:string,name:string)=>setTemplates(renameTemplateRecord(templates,id,name)),
    duplicateTemplate,deleteTemplate,undoOpen:(k:MethodKey)=>{const last=undoOpenByTab[k];if(last)load(k,last.draft,last.snaps);},
    importJsonPayload,exportLibraryJson:()=>serializeTemplateLibrary(templates),
    runBatch:()=>{if(engine)setBatch(engine.runReferenceBatch());},getTabStaleState};
}
