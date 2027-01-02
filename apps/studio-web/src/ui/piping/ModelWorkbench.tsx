import {restoreMatedFaces} from "./matedFittingGeometry";
import {RouteLibrary} from "./RouteLibrary";
import {RouteSheet} from "./RouteSheet";
import {Dimensions,Supports} from "./InstallationTools";
import {installPiping} from "@g3d/core-contracts";
import {PartEditor} from "./PartEditor";
import {DirectFinder,ModelTree} from "./ModelTree";
import type {ViewportCanvasHandle} from "../../viewport/ViewportCanvas";
import {useEffect,useMemo,useRef,useState,type MutableRefObject} from "react";
import {networkLength,reviewNetworkForPipeStress,stressState,type Generic3dDocument,type PipingScreeningReport,
  type PipingNetworkSpec as Net,type PipeScheduleInfo,type PipeStressReviewInput,type Vec3} from "@g3d/core-contracts";
import type {PipingPickHit as Hit,PipingDrawCommit} from "@g3d/viewport-gpu";
import {historyManager} from "../../state";
import {changeKind,emptyNetwork,resection,route,section,setGuideGap,splitSpan,type RouteSection} from "./modelCommands";
import {canvasSourceProtected} from "./pipingCanvasActions";
import {ProjectClass} from "./ProjectClass";
import {ModelStudy} from "./ModelStudy";
import {CommittedNumInput} from "./CommittedNumInput";
import {triggerTextDownload} from "../eiReportExporter";
import "./workbench.css";

import {StudyPanel} from "./StudyPanel";
import {BenchmarkStudyPanel} from "./BenchmarkStudyPanel";
import type {ShellPsdPort,FluidDynamicsPort,CfdExporterPort} from "@g3d/core-contracts";
import {IsoDrawCanvas} from "./IsoDrawCanvas";
import {ValidateFixPanel} from "./ValidateFixPanel";
import type {Engines} from "./meshStudies";
type Props={
 engines:Engines; dynamics?:import("@g3d/core-contracts").DynamicsCheckPort; shell?:ShellPsdPort; fluid?:FluidDynamicsPort; exporter?:CfdExporterPort; benchmarkMode?:(active:boolean)=>void;
 viewport:MutableRefObject<ViewportCanvasHandle|null>;report:PipingScreeningReport|null;doc:Generic3dDocument;net:Net;rows:readonly PipeScheduleInfo[];sel:Hit|null;dirty:boolean;
 pick:(h:Hit|null)=>void;commit:(net:Net,label:string)=>void;save:()=>void;open:()=>void;
 templates?:()=>void;exit:()=>void;fit:()=>void;solve:()=>void;exportXml:()=>void;status:string;focused:boolean;
 draw:MutableRefObject<((c:PipingDrawCommit)=>void)|null>;
 transfer:(input:PipeStressReviewInput,grade?:string,temp?:number)=>void;
};
const tabs=["Project","3D Model","ISO Draw","Validate","Analysis","Results","Benchmarks"] as const;
const xyz=["X","Y","Z"];
const types=["free","anchor","guide","tee","elbow","reducer","valve","flange","dead_leg"] as const;
const processFields=[
 ["operatingPressurePa","Pressure · Pa"],["fluidDensityKgM3","ρ · kg/m³"],
 ["fluidVelocityMs","Velocity · m/s"],["speedOfSoundMs","Sound · m/s"]
] as const;
type Process=Pick<RouteSection,"operatingPressurePa"|"fluidDensityKgM3"|"fluidVelocityMs"|"speedOfSoundMs"|"supportClass"|"fluidPhase">;
// Same editable screening basis as the existing route tool. Never a stress load case.
const screening:Process={fluidPhase:"gas",fluidDensityKgM3:18,fluidVelocityMs:24,speedOfSoundMs:420,operatingPressurePa:2e6,supportClass:"medium"};

function settings(s:Process):Process{
 return {fluidPhase:s.fluidPhase,fluidDensityKgM3:s.fluidDensityKgM3,fluidVelocityMs:s.fluidVelocityMs,
  speedOfSoundMs:s.speedOfSoundMs,operatingPressurePa:s.operatingPressurePa,supportClass:s.supportClass};
}

export default function ModelWorkbench(p:Props) {
 const {net,rows,sel,commit,pick}=p, bound=canvasSourceProtected(net);
 const sectionOptions=useMemo(()=>rows.map(r=><optgroup key={r.nps} label={"NPS "+r.nps}>{Object.keys(r.wallsMm).map(k=>
            <option key={k} value={r.nps+"/"+k}>NPS {r.nps} · Sch {k}</option>)}</optgroup>),[rows]);
 const [tab,show]=useState<typeof tabs[number]>("3D Model");
 const benchmarkMode=useRef(p.benchmarkMode);benchmarkMode.current=p.benchmarkMode;
 useEffect(()=>{
   if(tab!=="Benchmarks")return;
   benchmarkMode.current?.(true);p.viewport.current?.setPipingToolMode("select");
   document.body.classList.add("mf-benchmark-view");
   return ()=>{benchmarkMode.current?.(false);document.body.classList.remove("mf-benchmark-view");p.viewport.current?.setShellSubmodel(null);};
 },[tab,p.viewport]);
 const displayBenchmark=(data:import("@g3d/viewport-gpu").ShellSubmodelRenderData|null)=>{
    p.viewport.current?.setShellSubmodel(data);
    if(data)p.fit();
 };
 const [lines,simplify]=useState(false);
 const [join,setJoin]=useState(false),combine=join&&net.segments.length>=500;
 const [solid,setSolid]=useState("native");
 const preview=net.segments.length>=500&&solid!=="native"?Number(solid):undefined;
 const [ratio,resolution]=useState(.5),active=lines&&net.segments.length>=500;
 useEffect(()=>{p.viewport.current?.centerlines(active,ratio,combine,preview);},[active,ratio,combine,preview,p.viewport]);
 useEffect(()=>()=>p.viewport.current?.centerlines(false),[p.viewport]);
 const [connect,setConnect]=useState(false);
 const [axis,setAxis]=useState(0),[length,setLength]=useState(""),[target,setTarget]=useState("");
 const [error,warn]=useState(""),[station,setStation]=useState(""),[tree,setTree]=useState(false);
 const [nps,setSize]=useState(""),[sch,setSch]=useState("");
 const [fluid,setFluid]=useState<Process>(screening);
 const layout=useMemo(()=>installPiping(net),[net]);
 const lookup=useMemo(()=>{
   const nodes=new Map(net.nodes.map(v=>[v.id,v]));
   const segments=new Map(net.segments.map(v=>[v.id,v]));
   const incident=new Map<string,typeof net.segments[number]>();
   // Preserve the first upstream preference at a tee or shared end.
   for(const k of ["endNodeId","startNodeId"] as const)
     for(const s of net.segments)if(!incident.has(s[k]))incident.set(s[k],s);
   return {nodes,segments,incident};
 },[net]);
 const node=sel?.kind==="node"?lookup.nodes.get(sel.id):undefined;
 const span=sel?.kind==="segment"?lookup.segments.get(sel.id):undefined;
 const start=node??(span?lookup.nodes.get(span.endNodeId):undefined)??(net.nodes.length===1?net.nodes[0]:undefined);
 const parent=start?lookup.incident.get(start.id):undefined;
 const line=net.lineClass;
 const projectPart=line&&section(rows,line.nps,line.schedule);
 const choice=section(rows,nps,sch);
 const origin=span??parent;
 const freshness=useMemo(()=>stressState(p.doc.engineering),[p.doc.engineering]);
 const review=useMemo(()=>tab==="Validate"?reviewNetworkForPipeStress(net):null,[net,tab]);
 const run=(fn:()=>void)=>{warn("");try{fn();}catch(e){warn(String(e));}};
 const focus=(kind:Hit["kind"],id:string)=>{pick({kind,id});setTree(false);show("3D Model");};
 const apply=(next:Net,id:string,label:string)=>{commit(next,label);focus("node",id);setTarget("");setLength("");p.fit();};
 function add(from:string,d:Vec3,to?:string){
   const host=lookup.incident.get(from);
   if(nps&&!choice)throw Error("Unresolved section. Choose an available row or explicitly use the host.");
   const part=choice??host??projectPart;
   if(!part)throw Error("Select a pipe section before drawing.");
   const next=route(net,from,d,{...settings(host??fluid),fluidViscosityPaS:host?.fluidViscosityPaS,npsLabel:part.npsLabel,schedule:part.schedule,
     outerDiameterMm:part.outerDiameterMm,wallThicknessMm:part.wallThicknessMm,sectionSource:part.sectionSource},to);
   if(choice&&!net.lineClass?.nps)next.net.lineClass={...net.lineClass,nps,schedule:sch};
   setSize("");setSch("");apply(next.net,next.id,to?"Connect ports":"Route pipe");
 }
 useEffect(()=>{
   p.draw.current=c=>run(()=>add(c.fromNodeId??start?.id??"",c.deltaM,c.snapNodeId??undefined));
   return ()=>{p.draw.current=null;};
 });
 useEffect(()=>{setTarget("");setStation("");setSize("");setSch("");warn("");},[sel?.id]);
 const selectSection=(v:string)=>{const [n,s]=v.split("/");setSize(n??"");setSch(s??"");};
 useEffect(()=>{
   function drop(e:DragEvent){
     const type=e.dataTransfer?.getData("application/x-cfdei-port") as typeof types[number];
     if(tab==="Benchmarks"||bound||!types.includes(type)||!(e.target instanceof HTMLCanvasElement))return;
     e.preventDefault();e.stopPropagation();
     const hit=p.viewport.current?.pipeAt(e.clientX,e.clientY);
     if(!hit){warn("Drop onto an existing port or span.");return;}
     const id=hit.kind==="node"?hit.id:lookup.segments.get(hit.id)?.endNodeId;
     if(id){commit(changeKind(net,id,type),"Drop "+type);focus("node",id);}
   }
   document.addEventListener("drop",drop,true);
   return ()=>document.removeEventListener("drop",drop,true);
 });
 // Selection and tree filtering do not change the route or its restraint inventory.
 const {selectedIds,anchorCount,lineLength}=useMemo(()=>({
   selectedIds:new Set(net.nodes.map(n=>n.id)),
   anchorCount:net.nodes.reduce((total,n)=>total+(n.supports?.length??0),0),
   lineLength:networkLength(net)
 }),[net]);
 return <>
  <header className="mf mf-top">
    <strong>CFDEI <span>/ PIPING</span></strong>
    <nav>{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{show(t);setTree(false);warn("");if(t==="3D Model")setTimeout(()=>p.fit(),40);}}>{t}</button>)}</nav>
    <div className="mf-actions">
      <button disabled={tab==="Benchmarks"} onClick={()=>historyManager.undo()} title={historyManager.undoLabel()}>Undo</button>
      <button disabled={tab==="Benchmarks"} onClick={()=>historyManager.redo()} title={historyManager.redoLabel()}>Redo</button>
      <button onClick={p.save}>Save{p.dirty?" *":""}</button>
      {p.templates&&<button onClick={p.templates}>EI templates</button>}
      <button onClick={p.exit}>All tools</button>
    </div>
  </header>
  {tab==="ISO Draw"&&<div className="iso-workbench-stage" data-focused={p.focused?"true":"false"}>
    <IsoDrawCanvas net={net} selection={sel} activeSection={choice??origin??projectPart}
      canUndo={historyManager.canUndo()} canRedo={historyManager.canRedo()} onSelect={pick}
      onCommit={(nextNet,label,nextSel)=>{commit(nextNet,label);if(nextSel!==undefined)pick(nextSel);}}
      onUndo={()=>historyManager.undo()} onRedo={()=>historyManager.redo()} onSwitchTo3dSolid={()=>{show("3D Model");setTimeout(()=>p.fit(),40);}}/>
  </div>}
  {tab!=="Results"&&tab!=="ISO Draw"&&tab!=="Benchmarks"&&!p.focused&&p.report&&net.segments.length>0&&<div className="mf-legend">
    <span>EI screening</span> · {p.report.governingMechanism} {p.report.maxLof.toFixed(2)} · {p.report.governingBand}
    <br/><small>Green low · Amber medium · Red high</small>
  </div>}
  {(!p.focused||tab==="Benchmarks")&&tab!=="ISO Draw"&&<aside hidden={p.focused&&tab==="Benchmarks"} className={"mf mf-panel"+(tab==="Analysis"||tab==="Results"||tab==="Benchmarks"?" mf-wide":"")} aria-label="Piping properties">
    <div className="mf-line"><span>REV {p.doc.engineering?.pipingRevision??0} · {lineLength.toFixed(3)} m</span>
      <button disabled={tab==="Benchmarks"} onClick={()=>{setTree(!tree);show("3D Model");}}>{tree?"Properties":"Tree"} ({net.nodes.length})</button></div>
    {net.segments.length>=500&&<button title="Line view, grid pauses during orbit" aria-pressed={lines} onClick={()=>simplify(!lines)}>Centerlines</button>}
    {net.segments.length>=500&&<button title="Group consecutive straight cylinders of equal radius and color for drawing only" aria-pressed={combine} onClick={()=>setJoin(!join)}>Join straight runs</button>}
    {!active&&net.segments.length>=500&&<label>Solid rendering<select aria-label="Solid rendering" value={solid} onChange={e=>setSolid(e.target.value)}>
      <option value="native">Native · shadows</option>
      <option value="1">Fast · 100% · no shadows</option>
      <option value="0.75">Fast · 75% · no shadows</option>
      <option value="0.5">Fast · 50% · no shadows</option>
      <option value="0.25">Orbit · 25% · unlit spans</option>
    </select></label>}
    {active&&<select aria-label="Centerline resolution" value={ratio} onChange={e=>resolution(Number(e.target.value))}>
      <option value="0.25">25%</option><option value="0.5">50%</option><option value="1">100%</option>
    </select>}
    {error&&<p role="alert" className="mf-alert">{error}</p>}
    {["historical","unverified"].includes(freshness)&&<p className="mf-alert">Historical stress inputs · Review again</p>}
    {!tree&&tab==="3D Model"&&net.segments.length>=500&&<DirectFinder key={net.id} net={net} pick={focus}/>}
    {tree&&<ModelTree net={net} pick={focus}/>}
    {tab==="Project"&&<>
      <h3>Project files</h3>
      {!bound&&<Supports key={net.id} net={net} commit={commit} revision={p.doc.engineering?.pipingRevision??0}/> }
      <label>Line name<input key={net.name} defaultValue={net.name} onBlur={e=>{
        if(e.target.value.trim())commit({...net,name:e.target.value.trim()},"Rename network");
      }}/></label>
      {!bound&&<ProjectClass key={JSON.stringify(line)} rows={rows} commit={commit} net={net}/>}
      <button className="mf-primary" onClick={p.open}>Open project or UXML</button>
      <button onClick={()=>{const q=emptyNetwork();apply(q,q.nodes[0].id,"New blank line");}}>New blank line</button>
      <button onClick={p.exportXml}>Export UXML</button>
      {net.nodes.some(n=>n.installed||n.supports?.some(s=>s.localGuide))&&<p className="mf-alert">Use native Save for dimensioned parts and local frames. UXML is a centerline projection.</p>}
      <button onClick={()=>triggerTextDownload("installed.json",JSON.stringify({network:net.id,revision:p.doc.engineering?.pipingRevision,
        bodies:[...layout.bodies.values()],centers:Object.fromEntries(layout.centers),spans:Object.fromEntries(layout.spans),
        issues:layout.issues,units:"m except fields suffixed Mm",supports:net.nodes.flatMap(n=>(n.supports??[]).map(l=>({...l,node:n.id})))},null,2),"application/json")}>Export installed geometry</button>
      <button onClick={()=>triggerTextDownload(net.id+".json",JSON.stringify(net,null,2),"application/json")}>Export network JSON</button>
      <p>Coordinates in metres · Y up. Cross-sections in mm. Save keeps editable model data and study inputs.</p>
      {bound&&<p className="mf-alert">UXML preserves original source records and reviewed guide gaps. Save other display edits to the native project.</p>}
      <p>{p.status}</p>
    </>}
    {tab==="3D Model"&&<div hidden={tree}>
      <h3>{span?"Span properties":bound?"Source topology":"Route pipe"}</h3>
      <p className="mf-note">{span?.label??start?.label??"Pick a port on the model or in Tree"} {start&&!span&&" · "+start.kind}</p>
      {!bound&&<RouteLibrary net={net} start={start?.id} span={span?.id} commit={commit} apply={apply}
        part={(()=>{const q=choice??origin??projectPart;
          return q&&(!nps||choice)?{...settings(origin??fluid),fluidViscosityPaS:origin?.fluidViscosityPaS,npsLabel:q.npsLabel,schedule:q.schedule,sectionSource:q.sectionSource,
            outerDiameterMm:q.outerDiameterMm,wallThicknessMm:q.wallThicknessMm}:undefined;})()}/>}
      {!bound&&!span&&<RouteSheet net={net} rows={rows} process={fluid} apply={apply}/>}
      {!bound&&net.segments.length>0&&<Dimensions net={net} commit={commit}/>}
      {bound?<><p>Source geometry · {net.segments.length} displayed spans, {anchorCount} restraint laws. Edit source gaps in Validate.</p>
        {net.uxmlMeta?.diagnostics.some(d=>d.code==="PIPETOOLS_SCREENING_INPUTS_UNRESOLVED")&&<p className="mf-alert">Source process data unresolved or dry; EI screening not evaluated. Original source and explicit process values retained.</p>}
        {span&&<p>{span.npsLabel} · OD {span.outerDiameterMm} × {span.wallThicknessMm} mm</p>}
        <button onClick={()=>show("Validate")}>Review source</button></>:<>
      {start&&!span&&<>
        <label>Port type<select aria-label="Port type" value={start.kind} onChange={e=>commit(changeKind(net,start.id,e.target.value as typeof start.kind),"Change port type")}>
          {types.map(t=><option key={t}>{t}</option>)}</select></label>
        <div className="mf-grid three">{xyz.map((a,i)=><label key={a}>{a} · m
          <CommittedNumInput className="" syncKey={start.id+a} value={start.positionM[i]} onCommit={v=>{
            const pos=[...start.positionM] as Vec3;pos[i]=v;
            commit({...net,nodes:net.nodes.map(n=>n.id===start.id?{...n,positionM:pos}:n)},"Move "+start.label);
          }}/></label>)}</div>
        <PartEditor key={start.id+start.kind+JSON.stringify(start.installed)} node={start} layout={layout} net={net}
          update={(next,label)=>{const changed={...net,nodes:net.nodes.map(n=>n.id===next.id?next:n)};commit(next.installed?.sizeMm!==start.installed?.sizeMm?restoreMatedFaces(changed,next.id):changed,label);}}/></>}
      <label>{span?"Override section":"Next section"} · ASME B36
        <select aria-label="Pipe section" value={nps?nps+"/"+sch:""} onChange={e=>selectSection(e.target.value)}>
          <option value="">{origin?"Use host "+origin.npsLabel+" Sch "+origin.schedule:projectPart?"Class "+projectPart.npsLabel+" Sch "+projectPart.schedule:"Choose NPS and schedule"}</option>
          {sectionOptions}
        </select></label>
      {!origin&&line?.nps&&!projectPart&&<p className="mf-alert">Unavailable project row {line.nps}/{line.schedule}</p>}
      {origin&&<p>Host · {origin.npsLabel} / {origin.outerDiameterMm} × {origin.wallThicknessMm} mm</p>}
      {choice&&<p className="mf-note">Selected · {choice.outerDiameterMm} × {choice.wallThicknessMm} mm</p>}
      {nps&&!choice&&<p className="mf-alert">Missing catalog row. Enter manual dimensions with a source.</p>}
      {span?.componentGraphic?.subtype==="FLANGE_MATE"&&<p>Face connection · center-to-center span; not a clear pipe run. Review installed mating faces.</p>}
      {span?<><button disabled={!choice} onClick={()=>choice&&commit(resection(net,span.id,choice),"Override section")}>Apply to span</button>
        <p>{span.sectionSource??"No catalog receipt"}</p>
        {span.sectionHistory?.length ? <details><summary>Section history</summary>
          {span.sectionHistory.map((entry,i)=><p key={i}>{entry}</p>)}</details>:null}
        <ManualSection key={span.id} apply={part=>commit(resection(net,span.id,part),"Manual section")}/>
        <label>Split from start · m<input type="number" step="any" value={station} onChange={e=>setStation(e.target.value)}/></label>
        <button onClick={()=>run(()=>{const v=splitSpan(net,span.id,+station);apply(v.net,v.id,"Split span");})}>Split at station</button>
        <button onClick={()=>focus("node",span.endNodeId)}>Continue at end</button></>:start&&<>
        <form onSubmit={e=>{e.preventDefault();run(()=>add(start.id,xyz.map((_,i)=>i===axis?+length:0) as Vec3));}}>
          <div className="mf-grid three">{xyz.map((a,i)=><button key={a} type="button" aria-pressed={axis===i} onClick={()=>setAxis(i)}>{a}</button>)}</div>
          <label>Signed length · m<input type="number" step="any" placeholder="± distance" value={length} onChange={e=>setLength(e.target.value)}/></label>
          {length&&<output className="mf-preview">End · {start.positionM.map((x,i)=>+(x+(i===axis?+length:0)).toFixed(9)).join(" / ")} m</output>}
          <button type="submit" className="mf-primary">Add span ↵</button>
        </form>
        <details onToggle={e=>setConnect(e.currentTarget.open)}><summary>Connect existing ports</summary>
          <select aria-label="Destination" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choose end port</option>
            {connect&&net.nodes.filter(n=>n.id!==start.id).map(n=><option value={n.id} key={n.id}>{n.label}</option>)}</select>
          <button disabled={!target} onClick={()=>run(()=>add(start.id,[0,0,0],target))}>Connect ports</button>
        </details>
      </>}
      <details><summary>Drop components & supports</summary>
        <p>Drag to a port or span end. Click to apply to the selected end.</p>
        <div className="mf-grid">{types.slice(1).map(type=><button key={type} draggable
          onDragStart={e=>e.dataTransfer.setData("application/x-cfdei-port",type)}
          onClick={()=>start&&commit(changeKind(net,start.id,type),"Set "+type)}>{type}</button>)}</div>
      </details>
      <details><summary>{origin?"Span":"Initial"} screening properties</summary>
        <p>Editable screening basis, separate from the reviewed stress case.</p>
        <ProcessEditor data={origin??fluid} change={next=>origin?commit(resection(net,origin.id,next),"Screening properties"):setFluid(next)}/>
      </details>
      </>}
    </div>}
    {tab==="Validate"&&<>
      <h3>Continuity &amp; Topology Review</h3>
      {!bound&&<ValidateFixPanel net={net} commit={commit} focus={focus}/>}
      <p>{net.segments.length} spans · {anchorCount} restraint laws</p>
      {net.nodes.flatMap(n=>(n.supports??[]).filter(s=>s.family==="GUIDE"&&s.gapMm!==undefined&&net.structuralSource).map(s=>
        <label key={s.id}>{s.id} · guide gap (mm)
          <CommittedNumInput className="" syncKey={s.id} value={s.gapMm!} onCommit={g=>run(()=>commit(setGuideGap(net,s.id,g),"Edit gap "+s.id))}/></label>))}
      <p>Preflight before study inputs · {review?.issues.length} items</p>
      {review?.issues.map((i,k)=><button key={k} className="mf-issue" onClick={()=>{
        if(selectedIds.has(i.id))focus("node",i.id);
        else if(net.segments.some(q=>q.id===i.id))focus("segment",i.id);
        else warn(i.id+" · "+i.message);
      }}>{i.code} · {i.message}</button>)}
    </>}
    {tab==="Benchmarks"&&<BenchmarkStudyPanel empirical={p.engines.empirical} shell={p.shell} fluid={p.fluid} exporter={p.exporter} beam={p.engines.beam} dynamics={p.dynamics} show3D={displayBenchmark}/>}
    {(tab==="Analysis"||tab==="Results")&&<StudyPanel commit={commit} key={p.doc.engineering?.pipingRevision}
      state={p.doc.engineering??{pipingNetwork:net}} layout={layout} engines={p.engines} viewport={p.viewport} results={tab==="Results"}
      selected={sel?.id} pick={id=>pick({kind:"node",id})} show={show} saved={<>
      <h3>Stress study</h3><p>Input status · {freshness}</p>
      <p>Numerical results are calculated on demand. Reopening a file requires a new run.</p>
      {freshness!=="none"&&<button onClick={p.solve}>{freshness==="current"?"Open stress solver":"Inspect saved inputs"}</button>}
      <button className="mf-primary" onClick={()=>show("Analysis")}>Review analysis inputs</button>
    </>}>
      <ModelStudy net={net} transfer={p.transfer} pick={focus}/>
    </StudyPanel>}
  </aside>}
 </>;
}

function ProcessEditor({data,change}:{data:Process;change:(next:Process)=>void}){
 return <>
  {processFields.map(([id,label])=><label key={id}>{label}<CommittedNumInput syncKey={id} className=""
    value={data[id]} min={id==="speedOfSoundMs"?0.001:0} onCommit={v=>change({...settings(data),[id]:v})}/></label>)}
  <label>Phase<select value={data.fluidPhase} onChange={e=>change({...settings(data),fluidPhase:e.target.value as Process["fluidPhase"]})}>
    {["gas","liquid","two_phase"].map(t=><option key={t}>{t}</option>)}</select></label>
  <label>Support class<select value={data.supportClass} onChange={e=>change({...settings(data),supportClass:e.target.value as Process["supportClass"]})}>
    {["stiff","medium_stiff","medium","flexible"].map(t=><option key={t}>{t}</option>)}</select></label>
 </>;
}

function ManualSection({apply}:{apply:(s:Partial<RouteSection>)=>void}){
 const [od,a]=useState(""),[wall,b]=useState(""),[reason,c]=useState("");
 const valid=Number.isFinite(+od)&&+wall>0&&+od>2*+wall&&reason.trim();
 return <details><summary>Manual dimensions</summary>
  <label>OD · mm<input type="number" value={od} onChange={e=>a(e.target.value)}/></label>
  <label>Wall · mm<input type="number" value={wall} onChange={e=>b(e.target.value)}/></label>
  <label>Source and reason<input value={reason} onChange={e=>c(e.target.value)}/></label>
  <button disabled={!valid} onClick={()=>apply({outerDiameterMm:+od,wallThicknessMm:+wall,npsLabel:"Manual",schedule:"Manual",sectionSource:reason})}>Apply manual dimensions</button>
 </details>;
}
