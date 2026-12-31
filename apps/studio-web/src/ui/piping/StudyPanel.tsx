import {weldDisclosure} from "./weldDisclosure";
import {FlowPanel} from "./FlowPanel";
import {lazy,Suspense,useEffect,useRef,useState} from "react";
import type {StudyProps} from "./studyProps";
import {triggerTextDownload} from "../eiReportExporter";
import {cancelStudy,methods,params,runLevel,settings,type Level,type Method,type Param} from "./meshStudies";
import {comparisons,memberSections} from "./convergence";
import {levels} from "./studyProjection";
import {toeDistance} from "./toeDistance";
import {LevelResult,measure} from "./LevelResult";

import {AssemblyPanel} from "./AssemblyPanel";
const QuickScreen=lazy(()=>import("./QuickScreen"));
const Refinements=lazy(()=>import("./Refinements"));
const TransferCheck=lazy(()=>import("./EvidencePanels").then(x=>({default:x.TransferCheck})));
type Choice=Method|"flow"|"assembly"|"review"|"probeData"|"workCheck"|"registry"|"screen";
export function StudyPanel(p:StudyProps){
 const [method,change]=useState<Choice>(p.layout.bodies.size?"assembly":"review");
 return <>
   <label>Study type<select aria-label="Study type" value={method} onChange={e=>{
     change(e.target.value as Choice);p.show("Analysis");
   }}>
     <option value="assembly">Installed assembly</option>
     <option value="flow">Flow · installed path</option>
     <option value="review">Stress · review & transfer</option>
     <optgroup label="Engineering checks">
       <option value="screen">Quick setup & sweeps</option>
       <option value="probeData">Pressure probes</option>
       <option value="workCheck">CFD–FEA interface work</option>
       <option value="registry">Convergence registry</option>
     </optgroup>
     {Object.entries(methods).map(([k,v])=><option key={k} value={k}>{v.title}</option>)}
   </select></label>
   <Suspense fallback={<p>Loading study…</p>}>
   {method==="screen"?<QuickScreen key={p.state.pipingRevision} {...p}/>:method==="registry"?<Refinements/>:
    method==="probeData"||method==="workCheck"?<TransferCheck key={method} work={method==="workCheck"}/>:
    method==="flow"?<FlowPanel {...p}/>:method==="assembly"?<AssemblyPanel {...p}/>:method==="review"?p.results?p.saved:p.state.pipingNetwork?.nodes.some(n=>n.installed||n.supports?.some(s=>s.localGuide))?
    <p className="mf-note">Choose Installed assembly to include dimensioned parts and local guide pairs. The route alone omits fitting faces and offsets.</p>:p.children:
    <MeshStudy key={method} {...p} method={method}/>}
   </Suspense>
 </>;
}
function MeshStudy({state,method,layout,engines,viewport,pick,selected,show,results}:StudyProps&{method:Method}){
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
 const [physical,convention]=useState(false);
 const [patchDepth,changeDepth]=useState<1|2|3>();
 const [relative,setRelative]=useState(false);
 const [bore,setBore]=useState(false);
 const [aspect,setAspect]=useState("");
 const [spacing,setSpacing]=useState<"graded"|"relocated"|"legacy">("legacy");
 const [fields,edit]=useState(()=>{
   const input=Object.fromEntries(params[method].map(k=>[k,String(settings[k][1])]));
   if(method==="beam"&&state.pipeStressSpec){
     const members=state.pipeStressSpec.elements;
     const uniform=(x:number[])=>new Set(x).size===1?String(x[0]):"";
     input.contents=uniform(members.map(e=>e.fluidDensityKgM3));
     input.added=uniform(members.map(e=>e.insulationMassKgM??0));
   }
   return input;
 });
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
       const l=await runLevel(method,state,layout,engines,id,n,values,controller.signal,spacing==="legacy"?undefined:spacing,physical,spacing==="graded"&&aspect.trim()?Number(aspect):undefined,spacing==="graded"?patchDepth:undefined,spacing==="graded"&&bore,spacing==="graded"&&physical&&bore&&relative);
       if(controller.signal.aborted)return;
       completed.push(l);list([...completed]);choose(completed.length-1);
     }
     notify("Three levels returned. Review error and convergence before use.");show("Results");
   }catch(e){if(!controller.signal.aborted)notify(String(e));}
   finally{if(job.current===controller){job.current=null;start(false);}}
 };
 const revision=state.pipingRevision??0;
 const save=()=>{
   const distanceChecks=rows.map(r=>{
     if(r.kind!=="tee")return;
     try{return {grid:r.n,paths:toeDistance(r)};}catch(e){return {grid:r.n,issue:String(e)};}
   });
   const report={...method==="tee"?{distanceChecks,weldReviews:rows.flatMap(r=>r.kind==="tee"?[weldDisclosure(r,true)]:[])}:{},comparisons:comparisons(rows),sections:memberSections(rows[0]),status:"Study only · verify model scope and convergence",network:state.pipingNetwork?.id,revision,method,target:id,scope:methods[method].scope,inputs:values,
     backend:method==="channel"?rows[0]?.kind==="channel"&&rows[0].result[0].backend:"WASM",levels:rows};
   triggerTextDownload(method+"-r"+revision+".json",JSON.stringify(report,(_,v)=>ArrayBuffer.isView(v)?Array.from(v as unknown as number[]):v),"application/json");
 };
 return <>
   {method==="tee"&&<p className="mf-alert mf-weld-notice" role="note">
     <strong>Experimental weld stresses</strong>
     Local shear can reverse sign. Verify against an independent solid before design or fatigue use.
   </p>}
   {method==="channel"&&<p>Plant venturi, slug and void fields are unavailable in this comparison.</p>}
   <p className="mf-note">Revision {revision} · {method==="channel"?"CPU · LBM":"WASM"}<br/>{methods[method].scope}</p>
   {(!results||!rows.length)&&<fieldset disabled={running} className="mf-study">
     {targeted&&<label>Installed target<select value={id} onChange={e=>{reset();target(e.target.value);}}>
       <option value="">Select dimensioned {method==="tee"?"tee":"elbow"}</option>
       {targets.map(t=><option value={t.node} key={t.node}>{state.pipingNetwork?.nodes.find(n=>n.id===t.node)?.label} · {t.node}</option>)}
     </select></label>}
     {method==="tee"&&<>
       <label>Branch moment convention<select aria-label="Branch moment convention" value={physical?"physical":"legacy"}
         onChange={e=>{reset();convention(e.target.value==="physical");}}>
         <option value="legacy">Original port · opposite right hand</option>
         <option value="physical">Right hand · signed recovery</option>
       </select></label>
       <p>Header +X, branch +Y, positive angle from +X toward +Z. Moment origin at cap centre.
        {physical&&spacing==="legacy"?" Choose graded spacing for signed stresses.":""}</p>
       <label>Weld mesh<select aria-label="Weld mesh" value={spacing} onChange={e=>{reset();setSpacing(e.target.value as typeof spacing);}}>
         <option value="legacy">Original rings · spacing unverified</option>
         <option value="relocated">Move first two rings only</option>
         <option value="graded">0.4t and 1.0t · graded spacing</option>
       </select></label>
       {spacing==="graded"&&<label>Pressure transfer
         <select aria-label="Tee pressure transfer" value={bore?"bore":"mean"}
           onChange={e=>{reset();setBore(e.target.value==="bore");}}>
           <option value="mean">Existing shell · mean radius</option>
           <option value="bore">Joined bore · closed branch cap</option>
         </select>
         <small>Applies pressure once. The bore option maps the inner intersection onto the shell. It does not add weld stiffness.</small>
       </label>}
       {spacing==="graded"&&physical&&bore&&<label>Shell stabilization
         <select aria-label="Shell stabilization" value={relative?"relative":"native"}
          onChange={e=>{reset();setRelative(e.target.value==="relative");}}>
          <option value="native">Original rotation restraint</option>
          <option value="relative">Relative rotation · compare reactions</option>
         </select>
         <small>Relative rotation follows in-plane spin. Check both header cuts and the signed faces.</small>
       </label>}
       {spacing==="graded"&&<label>Branch axial / chord limit
         <input aria-label="Branch axial / chord limit" type="number" step="any" value={aspect}
           placeholder="Blank keeps original grading" onChange={e=>{reset();setAspect(e.target.value);}}/>
         <small>Split long branch bands across the circumference. The two weld stations stay fixed.</small></label>}
       {spacing==="graded"&&<label>Local weld refinement
         <select aria-label="Local weld refinement" value={patchDepth??""} onChange={e=>{
           reset();changeDepth(e.target.value?Number(e.target.value) as 1|2|3:undefined);
         }}>
           <option value="">Original sectors</option>
           {[1,2,3].map(i=><option key={i} value={i}>2× sectors · {i}× radial</option>)}
         </select>
         <small>Keep the cap and both gauges fixed. Refine the first three bands on each side. Use 24 or more cap divisions.</small>
       </label>}
       {spacing==="graded"&&patchDepth&&patchDepth>1&&<p className="mf-alert">Check both gauges and extrapolated hotspots. Extra radial bands can increase hotspot error. Compare against 1× radial.</p>}
       <p>{spacing==="legacy"?"Original rings can miss the specified distances. Choose graded spacing for physical samples.":"Cylindrical distances from the shared seam. Compare each side over three refinements."}</p>
     </>}
     {method==="tee"&&<button onClick={()=>{reset();refine("48,56,64");}}>Refined shell · 48 / 56 / 64</button>}
     {method==="tee"&&<button onClick={()=>{reset();refine("40,48,56");}}>Fine shell · 40 / 48 / 56</button>}
     {method==="beam"&&<button onClick={()=>{reset();refine("2,4,8");}}>Fine beam · 2 / 4 / 8</button>}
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
     {comparisons(rows).length>0&&<details open>
       <summary>Convergence · review above 2%</summary>
       {comparisons(rows).map(r=><p key={r.grid+r.quantity} style={r.review?{color:"#ffbc6b"}:{}}>
         {r.review?"Review · ":""}{r.grid} · {r.quantity} · {r.value?.toPrecision(6)??"unavailable"} vs {r.reference?.toPrecision(6)??"unavailable"} · {r.errorPct===null?"unavailable":r.errorPct.toFixed(3)+"%"}
       </p>)}
       {method==="tee"&&<p>Hoop checks the mean section only. Paths compare exact shared angles and show all changes above 2% or the largest change. Mesh differences alone do not verify local stresses. Import independent paths below.</p>}
     </details>}
     <LevelResult key={rows[index].n} level={rows[index]} viewport={viewport} revision={revision} selected={selected} pick={pick}/>
   </>}
 </>;
}
