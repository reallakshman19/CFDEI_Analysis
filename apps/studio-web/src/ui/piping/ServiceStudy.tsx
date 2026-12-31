import {useEffect,useRef,useState} from "react";
import type {NonlinearPipeStressResult} from "@g3d/core-contracts";
import {simultaneous,recoverSimultaneous} from "./simultaneous";
import {assembly} from "./assembly";
import {combinations,serviceCase} from "./serviceCases";
import {LevelResult} from "./LevelResult";
import type {StudyProps} from "./studyProps";
import {triggerTextDownload} from "../eiReportExporter";

type Props=StudyProps&{v:Record<string,string>;edit:(patch:Record<string,string>)=>void};
type Trial={case:ReturnType<typeof combinations>[number];input?:ReturnType<typeof assembly>;
 loads?:ReturnType<typeof simultaneous>;native?:NonlinearPipeStressResult;service?:ReturnType<typeof serviceCase>;issue?:string};
const label=(r:Trial)=>r.case.thrust+" · "+r.case.gauge+" MPa · ΔT "+r.case.temperature+" K";
export function ServiceStudy({state,layout,engines,v,edit,show,results,viewport,selected,pick}:Props){
 const net=state.pipingNetwork!,revision=state.pipingRevision??0;
 const [rows,save]=useState<Trial[]>([]),[index,select]=useState(0),[message,say]=useState("");
 const [review,accept]=useState(false),[running,busy]=useState(false);
 const job=useRef(0),active=useRef(false),engine=engines.beam;
 const stop=()=>{job.current++;if(active.current)engine?.cancelPipeStressWasm?.();active.current=false;};
 useEffect(()=>stop,[engine]);
 useEffect(()=>{stop();save([]);busy(false);accept(false);say("");},[v]);
 const direct=v.servicePath==="combined";
 const row=rows[index],solution=row?.service;
 const viewing=results&&!!rows.length;
 useEffect(()=>{
   if(!viewing)return;
   viewport.current?.setPipingToolMode("select");document.body.classList.add("mf-study-view");
   return ()=>document.body.classList.remove("mf-study-view");
 },[viewing,viewport]);
 const solve=async()=>{
   if(!review||!engine)return say(!review?"Review the service basis first.":"Solver unavailable.");
   const ticket=++job.current;
   const done:Trial[]=[];save([]);active.current=true;busy(true);
   try{
     const cases=combinations(v);
     for(const spec of cases){
       const trial:Trial={case:spec};say("Running "+(done.length+1)+" / "+cases.length+" · "+label(trial));
       try{
         // Separate solves, never import the user's additional OCC loads into service.
         const input=assembly(net,layout,{...v,thrust:spec.thrust,gauge:String(spec.gauge),temperature:String(spec.temperature),
           fx:"0",fy:"0",fz:"0",patches:"",load:net.nodes.find(n=>!n.installed)?.id??""});
         trial.input=input;
         if(direct)trial.loads=simultaneous(input);
         const native=await engine.solvePipeStressWasm(trial.loads?.combined??input.deck);
         if(ticket!==job.current)return;
         trial.native=native;trial.service=trial.loads?recoverSimultaneous(input,native,trial.loads):serviceCase(input,native);
       }catch(e){if(ticket!==job.current)return;trial.issue=String(e);}
       done.push(trial);
     }
     save(done);select(Math.max(0,done.findIndex(t=>t.service)));
     say(done.filter(t=>t.service).length+" / "+done.length+" service cases verified for equilibrium and contact");
     show("Results");
   }catch(e){if(ticket===job.current)say(String(e));}
   finally{if(ticket===job.current){busy(false);active.current=false;}}
 };
 const id=state.pipingNetwork!.id;
 return <>
   {!viewing&&<fieldset className="mf-study" disabled={running}>
     <h3>Service combinations</h3>
     <p>W + T + P · gravity once, thermal strain in tubes and explicit face thrust. Uses the selected material properties for every ΔT. The separate OCC point and patch loads are excluded.</p>
     <div className="mf-grid">
       <label>Gauges · MPa<input value={v.pressures??""} placeholder="0, 1, 2" onChange={e=>edit({pressures:e.target.value})}/></label>
       <label>Temperature rises · K<input value={v.temperatures??""} placeholder="0, 110" onChange={e=>edit({temperatures:e.target.value})}/></label>
     </div>
     <label>Service boundaries<select aria-label="Service boundaries" value={v.serviceEnds??"selected"} onChange={e=>edit({serviceEnds:e.target.value})}>
       <option value="selected">Selected closure</option><option value="both">Closed and selected external ends</option>
     </select></label>
     <label>Load path<select aria-label="Load path" value={v.servicePath??"derived"} onChange={e=>edit({servicePath:e.target.value})}>
       <option value="derived">Derived · frictionless</option><option value="combined">Simultaneous · pressure and expansion</option>
     </select></label>
     {direct?<p>Preload by gravity. Apply thrust and equivalent thermal forces together with native contact and friction. A heated bend requires a free subtree. Each row starts from gravity.</p>:<p>Choose external equipment above to mark cut ends. A service row uses OPE + pressure-only OCC − SUS and checks each combined gap and reaction. Friction and incompatible contact changes require a coupled analysis.</p>}
     <label><input type="checkbox" checked={review} onChange={e=>accept(e.target.checked)}/>I reviewed the service combinations, pressure ends, rigid mass and restraint laws.</label>
     <button className="mf-primary" onClick={solve}>Run service combinations</button>
   </fieldset>}
   {running&&<button onClick={()=>{stop();busy(false);say("Cancelled");}}>Cancel service</button>}
   <p role="status">{message}</p>
   {viewing&&<>
     <button onClick={()=>{show("Analysis");accept(false);}}>Service inputs</button>
     <button onClick={()=>triggerTextDownload("service-r"+revision+".json",JSON.stringify({id,revision,rows}),"application/json")}>Export service matrix</button>
     <label>Service case<select aria-label="Service case" value={index} onChange={e=>select(+e.target.value)}>
       {rows.map((r,i)=><option key={i} value={i}>{label(r)}{r.issue?" · review":""}</option>)}
     </select></label>
     {row.issue&&<p className="mf-alert">{row.issue}</p>}
     {solution&&row.native&&row.input&&<>
       <p>{solution.formula} · {solution.scope}</p>
       <p>Residual · {solution.check.forcePct.toPrecision(3)}% force · {solution.check.momentPct.toPrecision(3)}% moment</p>
       <details><summary>Axial stress · tension positive</summary>
         <p>Net local end force / metal area in MPa. The closed-end pA comparison is separate and is never added again.</p>
         {solution.sections.map(s=><p key={s.id}>{s.id}<br/>{s.axialStartMPa.toFixed(4)} → {s.axialEndMPa.toFixed(4)} · ideal closed {s.idealClosedMPa.toFixed(4)}</p>)}
       </details>
       <LevelResult key={index} revision={revision} pick={pick} selected={selected} viewport={viewport}
         level={{kind:"assembly",deck:row.input.deck,n:1,elapsedMs:0,result:{...row.native,
           caseResults:[solution.response],elementStresses:[],supportReactions:row.native.supportReactions.map(s=>({
             ...s,opeStatus:solution.response.supportReactions[s.supportIndex].status
           }))}}}/>
     </>}
   </>}
 </>;
}
