import {ReactionLedger} from "./ReactionLedger";
import {PortMapping} from "./PortMapping";
import {LoadReview,vector} from "./LoadReview";
import {balance} from "./thrust";
import {useEffect,useMemo,useRef,useState} from "react";
import {assembly,initial,offsets,properties} from "./assembly";
import type {StudyProps} from "./studyProps";
import type {Level} from "./meshStudies";
import {LevelResult} from "./LevelResult";
import {triggerTextDownload} from "../eiReportExporter";
import {ValidateFixPanel} from "./ValidateFixPanel";

import {ServiceStudy} from "./ServiceStudy";
export function AssemblyPanel(props:StudyProps){
 const {state,layout,commit,engines,results,show,viewport,selected,pick}=props;
 const net=state.pipingNetwork!,revision=state.pipingRevision??0;
 const [values,set]=useState(()=>initial(net)),[review,accept]=useState(false);
 const [level,assign]=useState<Level>(),[msg,say]=useState(""),[running,busy]=useState(false);
 const pending=useRef(false);
 useEffect(()=>()=>{if(pending.current){pending.current=false;engines.beam?.cancelPipeStressWasm?.();}},[engines.beam]);
 const {data,error}=useMemo(()=>{
   try{return {data:assembly(net,layout,values)};}catch(e){return {error:String(e)};}
 },[net,layout,values]);
 const edit=(patch:Record<string,string>)=>{
   const manual=Object.keys(patch).some(k=>k.startsWith("source:")||/:\d+$/.test(k)||["rest","friction","flexIn","flexOut","torsion","sifIn","sifOut"].includes(k));
   set(prev=>({...prev,...(manual?{reviewFrame:"",reviewRevision:""}:{}),...patch}));accept(false);assign(undefined);say("");};
 const update=(k:string,t:string)=>{
   const part=k.match(/^(.+):[0-3]$/)?.[1];
   edit(part&&net.nodes.some(n=>n.id===part&&n.installed)?{[k]:t,["source:"+part]:""}:{[k]:t});
 };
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
 const checks=data&&level?.kind==="assembly"?level.result.caseResults?.map(c=>balance(data.deck,data.members,c)):undefined;
 const download=(result=false)=>triggerTextDownload("assembly-r"+revision+".json",
   JSON.stringify({revision,...data,...(result?{response:level,checks}:{} )},null,2),"application/json");
 const pressure=[...new Set(net.segments.map(s=>s.operatingPressurePa/1e6))];
 const service=values.study==="service";
 const view=results&&level?.kind==="assembly";
 useEffect(()=>{
   if(!view)return;
   viewport.current?.setPipingToolMode("select");document.body.classList.add("mf-study-view");
   return ()=>document.body.classList.remove("mf-study-view");
 },[view,viewport]);
 return <>
   <h3>Installed assembly · r{revision}</h3>
   <p className="mf-note">{service?"Service matrix uses its own pressures and temperature rises.":values.thrust==="off"?"Zero gauge pressure study.":"OCC thrust only · "+values.gauge+" MPa gauge."} Process {pressure.join(" / ")} MPa is separate. No pressure stress, blind mass, seismic inertia or local fitting assessment.</p>
   {!results&&<label>Assembly study<select aria-label="Assembly study" value={values.study??"native"} onChange={e=>update("study",e.target.value)}>
     <option value="native">Native cases · SUS / OPE / OCC</option>
     <option value="service">Service · W + T + P</option>
   </select></label>}
   {!view&&!(service&&results)&&<fieldset disabled={running} className="mf-study">
     <label>Load & mass reference<input value={values.basis} onChange={e=>update("basis",e.target.value)}/></label>
     <LoadReview v={values} net={net} l={layout} data={data} edit={edit}/>
     <PortMapping net={net} layout={layout} v={values} edit={edit} revision={revision}/>
     {!service&&<label>OCC load port<select aria-label="OCC load port" value={values.load} onChange={e=>update("load",e.target.value)}>
       <option value="">Select a port</option>{net.nodes.filter(n=>!n.installed).map(n=><option key={n.id} value={n.id}>{n.label}</option>)}
     </select></label>}
     <div className="mf-grid">{Object.entries(properties).filter(([k])=>(!service||!["fx","fy","fz","temperature"].includes(k))&&(!values.grade||!["young","nu","alpha","metal","allowable"].includes(k))).map(([k,[label]])=>field(k,label))}</div>
     {!service&&<details><summary>Additional OCC patch loads</summary>
       <p>For linear translation transfer along one clear span. Enter station from its start face in m, then integrated global Fy on pipe in N. One comma-separated pair per row. Virtual translations check work only.</p>
       <label>Loaded span<select aria-label="Loaded span" value={values.loaded} onChange={e=>update("loaded",e.target.value)}>
         <option value="">Choose span</option>{net.segments.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
       </select></label>
       <label>Station m, Fy N<textarea value={values.patches} onChange={e=>update("patches",e.target.value)}/></label>
       <div className="mf-grid">{field("ua","Virtual A · mm")}{field("ub","Virtual B · mm")}</div>
       {data?.transfer&&<p>A / B · {data.transfer.leftN} / {data.transfer.rightN} N · {data.transfer.workJ} J</p>}
     </details>}
     <h3>Rigid bodies</h3>
     <p>Include contents and lagging in each mass. Enter global CG offsets from the installed centre, upstream axis at a reducer. The elbow uses the tube section and arc length.</p>
     {net.nodes.filter(n=>n.installed&&n.kind!=="elbow").map(n=><div key={n.id}>
       <strong>{n.label} · {n.kind}</strong> · {n.installed!.reference}
       <div className="mf-grid">{offsets.map((label,i)=>field(n.id+":"+i,label,n.label+" "+label))}</div>
     </div>)}
     <button onClick={()=>commit({...net,assemblyInputs:values},"Store assembly inputs")}>Store assembly inputs</button>
     <p>Store inputs before saving the project. Results require a new solve after editing.</p>
     {!service&&<>{data?<><p>{data.bodies.length} bodies · {data.deck.supports.length} restraints · {data.deck.nodesM.length} ports</p>
       <details><summary>Inspect projection</summary>{data.members.map(m=><p key={m.id}>{m.id} · {m.lengthM.toFixed(4)} m · {m.massKgM.toFixed(3)} kg/m</p>)}
         {data.deck.supports.map((s,i)=><p key={i}>S{i+1} · {s.kind} · port {s.nodeIndex+1}</p>)}</details>
       <button onClick={()=>download()}>Export assembly deck</button></>:
       <div className="space-y-2">
         <p className="mf-alert">{error?.replace(/^Error:\s*/,"")}</p>
         {error&&<ValidateFixPanel compact net={net} commit={commit} focus={(_kind,id)=>pick(id)}/>}
       </div>}
     <label><input type="checkbox" checked={review} onChange={e=>accept(e.target.checked)}/>I reviewed {values.thrust==="off"?"zero pressure":"axial thrust and closure ownership"}, no thermal strain in rigid bodies, uniform material, bend factors and support laws.</label>
     <button className="mf-primary" onClick={solve}>Solve assembly</button></>}
   </fieldset>}
   {service&&<ServiceStudy {...props} v={values} edit={edit}/>}
   {running&&<button onClick={()=>{pending.current=false;engines.beam?.cancelPipeStressWasm?.();busy(false);say("Cancelled");}}>Cancel assembly</button>}
   <p role="status">{msg}</p>
   {view&&<>
     {data&&<ReactionLedger net={net} pick={pick} data={data}/>}
     <button onClick={()=>show("Analysis")}>Assembly inputs</button>
     <button onClick={()=>download(true)}>Export assembly results</button>
     {data?.thrust&&<p className="mf-alert">Inspect OCC for thrust. Colors omit pressure stress and cannot qualify this assembly.</p>}
     <p>Amber links are rigid. Cyan points show bend ends. The marker at each mass shows the cold CG.</p>
     {checks?.map(c=><details key={c.caseId}><summary>{c.caseId} · force {c.forcePct.toPrecision(3)}% · moment {c.momentPct.toPrecision(3)}%
       {Math.max(c.forcePct,c.momentPct)>1?" · Review balance":""}</summary>
       <p>Global residual · N {vector(c.residualN)}<br/>N·m {vector(c.residualNm)}</p>
     </details>)}
     <LevelResult level={level} viewport={viewport} revision={revision} selected={selected} pick={pick}/>
   </>}
 </>;
}
