import {useEffect,useMemo,useRef,useState} from "react";
import {assembly,initial,offsets,properties} from "./assembly";
import type {StudyProps} from "./studyProps";
import type {Level} from "./meshStudies";
import {LevelResult} from "./LevelResult";
import {triggerTextDownload} from "../eiReportExporter";

export function AssemblyPanel({state,layout,commit,engines,results,show,viewport,selected,pick}:StudyProps){
 const net=state.pipingNetwork!,revision=state.pipingRevision??0;
 const [values,set]=useState(()=>initial(net)),[review,accept]=useState(false);
 const [level,assign]=useState<Level>(),[msg,say]=useState(""),[running,busy]=useState(false);
 const pending=useRef(false);
 useEffect(()=>()=>{if(pending.current){pending.current=false;engines.beam?.cancelPipeStressWasm?.();}},[engines.beam]);
 const {data,error}=useMemo(()=>{
   try{return {data:assembly(net,layout,values)};}catch(e){return {error:String(e)};}
 },[net,layout,values]);
 const update=(k:string,t:string)=>{set({...values,[k]:t});accept(false);assign(undefined);say("");};
 const field=(k:string,label:string,name=label)=><label key={k}>{label}
   <input type="number" aria-label={name} step="any" value={values[k]} onChange={e=>update(k,e.target.value)}/></label>;
 const solve=async()=>{
   if(!data||!review||!engines.beam)return say(error??(!review?"Review the load assumptions first.":"Stress engine unavailable."));
   busy(true);pending.current=true;const start=performance.now();assign(undefined);say("Solving assembly …");
   try{
     const result=await engines.beam.solvePipeStressWasm(data.deck);
     if(!pending.current)return;
     assign({kind:"assembly",n:1,deck:data.deck,result,elapsedMs:performance.now()-start});
     show("Results");say("Assembly response · Rust WASM");
   }catch(e){if(pending.current)say(String(e));}
   finally{if(pending.current){pending.current=false;busy(false);}}
 };
 const download=(result=false)=>triggerTextDownload("assembly-r"+revision+".json",
   JSON.stringify({revision,...data,...(result?{response:level}:{} )},null,2),"application/json");
 const pressure=[...new Set(net.segments.map(s=>s.operatingPressurePa/1e6))];
 const view=results&&level?.kind==="assembly";
 useEffect(()=>{
   if(!view)return;
   viewport.current?.setPipingToolMode("select");document.body.classList.add("mf-study-view");
   return ()=>document.body.classList.remove("mf-study-view");
 },[view,viewport]);
 return <>
   <h3>Installed assembly · r{revision}</h3>
   <p className="mf-note">Zero gauge pressure study. Process {pressure.join(" / ")} MPa excluded. No pressure thrust, blind mass, seismic inertia or local fitting stress assessment.</p>
   {!view&&<fieldset disabled={running} className="mf-study">
     <label>Load & mass reference<input value={values.basis} onChange={e=>update("basis",e.target.value)}/></label>
     <label>OCC load port<select aria-label="OCC load port" value={values.load} onChange={e=>update("load",e.target.value)}>
       <option value="">Select a port</option>{net.nodes.filter(n=>!n.installed).map(n=><option key={n.id} value={n.id}>{n.label}</option>)}
     </select></label>
     <div className="mf-grid">{Object.entries(properties).map(([k,[label]])=>field(k,label))}</div>
     <details><summary>Additional OCC patch loads</summary>
       <p>For linear translation transfer along one clear span. Enter station from its start face in m, then integrated global Fy on pipe in N. One comma-separated pair per row. Virtual translations check work only.</p>
       <label>Loaded span<select aria-label="Loaded span" value={values.loaded} onChange={e=>update("loaded",e.target.value)}>
         <option value="">Choose span</option>{net.segments.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
       </select></label>
       <label>Station m, Fy N<textarea value={values.patches} onChange={e=>update("patches",e.target.value)}/></label>
       <div className="mf-grid">{field("ua","Virtual A · mm")}{field("ub","Virtual B · mm")}</div>
       {data?.transfer&&<p>A / B · {data.transfer.leftN} / {data.transfer.rightN} N · {data.transfer.workJ} J</p>}
     </details>
     <h3>Rigid bodies</h3>
     <p>Include contents and lagging in each mass. Enter global CG offsets from the installed centre, upstream axis at a reducer. The elbow uses the tube section and arc length.</p>
     {net.nodes.filter(n=>n.installed&&n.kind!=="elbow").map(n=><div key={n.id}>
       <strong>{n.label} · {n.kind}</strong> · {n.installed!.reference}
       <div className="mf-grid">{offsets.map((label,i)=>field(n.id+":"+i,label,n.label+" "+label))}</div>
     </div>)}
     <button onClick={()=>commit({...net,assemblyInputs:values},"Store assembly inputs")}>Store assembly inputs</button>
     <p>Store inputs before saving the project. Results require a new solve after editing.</p>
     {data?<><p>{data.bodies.length} bodies · {data.deck.supports.length} restraints · {data.deck.nodesM.length} ports</p>
       <details><summary>Inspect projection</summary>{data.members.map(m=><p key={m.id}>{m.id} · {m.lengthM.toFixed(4)} m · {m.massKgM.toFixed(3)} kg/m</p>)}
         {data.deck.supports.map((s,i)=><p key={i}>S{i+1} · {s.kind} · port {s.nodeIndex+1}</p>)}</details>
       <button onClick={()=>download()}>Export assembly deck</button></>:<p>{error}</p>}
     <label><input type="checkbox" checked={review} onChange={e=>accept(e.target.checked)}/>I reviewed zero pressure, no thermal strain in rigid bodies, uniform material, bend factors and support laws.</label>
     <button className="mf-primary" onClick={solve}>Solve assembly</button>
   </fieldset>}
   {running&&<button onClick={()=>{pending.current=false;engines.beam?.cancelPipeStressWasm?.();busy(false);say("Cancelled");}}>Cancel assembly</button>}
   <p role="status">{msg}</p>
   {view&&<>
     <button onClick={()=>show("Analysis")}>Assembly inputs</button>
     <button onClick={()=>download(true)}>Export assembly results</button>
     <p>Amber links are rigid. Cyan points show bend ends. The marker at each mass shows the cold CG.</p>
     {level.result.caseResults?.map(c=><p key={c.caseId}>{c.caseId} · force {(100*c.equilibrium.forceRelative).toPrecision(3)}% · moment {(100*c.equilibrium.momentRelative).toPrecision(3)}%
       {Math.max(c.equilibrium.forceRelative,c.equilibrium.momentRelative)>.01?" · Review balance":""}</p>)}
     <LevelResult level={level} viewport={viewport} revision={revision} selected={selected} pick={pick}/>
   </>}
 </>;
}
