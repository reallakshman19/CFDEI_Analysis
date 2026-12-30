import {useEffect,useRef,useState,type ReactNode,type MutableRefObject} from "react";
import type {EngineeringWorkspaceState,InstalledLayout} from "@g3d/core-contracts";
import type {ViewportCanvasHandle} from "../../viewport/ViewportCanvas";
import {triggerTextDownload} from "../eiReportExporter";
import {cancelStudy,methods,params,runLevel,settings,type Engines,type Level,type Method,type Param} from "./meshStudies";
import {levels} from "./studyProjection";
import {LevelResult,measure} from "./LevelResult";

type Props={
 state:EngineeringWorkspaceState;layout:InstalledLayout;engines:Engines;results:boolean;
 viewport:MutableRefObject<ViewportCanvasHandle|null>;selected?:string;pick:(id:string)=>void;
 show:(tab:"Analysis"|"Results")=>void;children:ReactNode;saved:ReactNode;
};
export function StudyPanel(p:Props){
 const [method,change]=useState<Method|"review">("review");
 return <>
   <label>Study type<select aria-label="Study type" value={method} onChange={e=>{
     change(e.target.value as Method|"review");p.show("Analysis");
   }}>
     <option value="review">Stress · review & transfer</option>
     {Object.entries(methods).map(([k,v])=><option key={k} value={k}>{v.title}</option>)}
   </select></label>
   {method==="review"?p.results?p.saved:p.state.pipingNetwork?.nodes.some(n=>n.installed||n.supports?.some(s=>s.localGuide))?
    <p className="mf-note">Full assembly transfer is unavailable for dimensioned parts or local guide pairs. Choose a local study above. The route alone omits fitting faces and offsets.</p>:p.children:
    <MeshStudy key={method} {...p} method={method}/>}
 </>;
}
function MeshStudy({state,method,layout,engines,viewport,pick,selected,show,results}:Props&{method:Method}){
 useEffect(()=>{
    if(!results)return;
    viewport.current?.setPipingToolMode("select");
    document.body.classList.add("mf-study-view");
    return ()=>document.body.classList.remove("mf-study-view");
 },[results,viewport]);
 const targets=[...layout.bodies.values()].filter(b=>b.kind===(method==="tee"?"tee":"elbow"));
 const targeted=["tee","branch","acoustic"].includes(method);
 const [id,target]=useState(targeted?(targets.find(t=>t.node===selected)??(targets.length===1?targets[0]:null))?.node??"":"");
 const [grid,refine]=useState<string>(methods[method].levels);
 const [fields,edit]=useState(()=>Object.fromEntries(params[method].map(k=>[k,String(settings[k][1])])));
 const [rows,list]=useState<Level[]>([]),[index,choose]=useState(0);
 const [message,notify]=useState(""),[running,start]=useState(false);
 const job=useRef<AbortController|null>(null);
 const stop=()=>{
   if(!job.current)return;
   job.current.abort();job.current=null;cancelStudy(engines,method);
 };
 useEffect(()=>{reset();return ()=>stop();},[state.pipingNetwork,state.pipeStressSpec]);
 const reset=()=>{stop();start(false);list([]);choose(0);notify("");};
 const values=Object.fromEntries(params[method].map(k=>[k,fields[k]?.trim()?Number(fields[k]):NaN])) as Record<Param,number>;
 const solve=async()=>{
   reset();const controller=new AbortController();job.current=controller;start(true);
   try{
     const completed:Level[]=[];
     for(const n of levels(grid)){
       notify("Solving level "+n+" …");
       const l=await runLevel(method,state,layout,engines,id,n,values,controller.signal);
       if(controller.signal.aborted)return;
       completed.push(l);list([...completed]);choose(completed.length-1);
     }
     notify("Three levels returned. Review error and convergence before use.");show("Results");
   }catch(e){if(!controller.signal.aborted)notify(String(e));}
   finally{if(job.current===controller){job.current=null;start(false);}}
 };
 const revision=state.pipingRevision??0;
 const save=()=>{
   const report={status:"Study only · verify model scope and convergence",network:state.pipingNetwork?.id,revision,method,target:id,scope:methods[method].scope,inputs:values,
     backend:method==="channel"?rows[0]?.kind==="channel"&&rows[0].result[0].backend:"WASM",levels:rows};
   triggerTextDownload(method+"-r"+revision+".json",JSON.stringify(report,(_,v)=>ArrayBuffer.isView(v)?Array.from(v as unknown as number[]):v),"application/json");
 };
 return <>
   {method==="channel"&&<p>Plant venturi, slug and void fields are unavailable in this comparison.</p>}
   <p className="mf-note">Revision {revision} · {method==="channel"?"CPU · LBM":"WASM"}<br/>{methods[method].scope}</p>
   {(!results||!rows.length)&&<fieldset disabled={running} className="mf-study">
     {targeted&&<label>Installed target<select value={id} onChange={e=>{reset();target(e.target.value);}}>
       <option value="">Select dimensioned {method==="tee"?"tee":"elbow"}</option>
       {targets.map(t=><option value={t.node} key={t.node}>{state.pipingNetwork?.nodes.find(n=>n.id===t.node)?.label} · {t.node}</option>)}
     </select></label>}
     <label>Mesh levels<input aria-label="Mesh levels" value={grid} onChange={e=>{reset();refine(e.target.value);}}/></label>
     <div className="mf-grid">{params[method].map(k=><label key={k}>{settings[k][0]}
       <input type="number" step="any" value={fields[k]} onChange={e=>{reset();edit({...fields,[k]:e.target.value});}}/>
     </label>)}</div>
     <button className="mf-primary" onClick={solve}>Run three levels</button>
   </fieldset>}
   {running&&<button onClick={()=>{reset();notify("Cancelled · edit inputs or retry.");}}>Cancel study</button>}
   <p role="status">{message}</p>
   {rows.map((r,i)=><button key={r.n} aria-label={"Level "+r.n} aria-pressed={i===index}
     onClick={()=>{choose(i);show("Results");}}>{r.n} · {measure(r)} · {Math.round(r.elapsedMs)} ms</button>)}
   {results&&rows[index]&&<>
     <div className="mf-grid"><button onClick={()=>show("Analysis")}>Study inputs</button>
       {rows.length===3&&<button onClick={save}>Export study JSON</button>}</div>
     <LevelResult key={rows[index].n} level={rows[index]} viewport={viewport} revision={revision} selected={selected} pick={pick}/>
   </>}
 </>;
}
