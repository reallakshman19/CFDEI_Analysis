import {ReactionLedger} from "./ReactionLedger";
import {useEffect,useRef,useState} from "react";
import type {NonlinearPipeStressResult} from "@g3d/core-contracts";
import {simultaneous,recoverSimultaneous} from "./simultaneous";
import {assembly} from "./assembly";
import {serviceSteps,type Scenario} from "./supportSweep";
import {serviceCase,ContactChange} from "./serviceCases";
import {LevelResult} from "./LevelResult";
import type {StudyProps} from "./studyProps";
import {triggerTextDownload} from "../eiReportExporter";

type Props=StudyProps&{v:Record<string,string>;edit:(patch:Record<string,string>)=>void};
import {historyStep} from "./historyService";
type Advance=Awaited<ReturnType<typeof historyStep>>;
type Trial={history?:Advance["history"];case:Scenario;transition?:{portId:string;mismatchN:number;reason:string;derived:NonlinearPipeStressResult};input?:ReturnType<typeof assembly>;
 loads?:ReturnType<typeof simultaneous>;native?:NonlinearPipeStressResult;service?:ReturnType<typeof serviceCase>;issue?:string};
const label=(r:Trial)=>r.case.thrust+" · "+r.case.gauge+" MPa · ΔT "+r.case.temperature+" K"+(r.case.point?" · ×"+r.case.point.factor+" · step "+r.case.point.step:"");
export function ServiceStudy({state,layout,engines,v,edit,show,results,viewport,selected,pick}:Props){
 const net=state.pipingNetwork!,revision=state.pipingRevision??0;
 const [rows,save]=useState<Trial[]>([]),[index,select]=useState(0),[message,say]=useState("");
 const [review,accept]=useState(false),[running,busy]=useState(false);
 const job=useRef(0),active=useRef(false),engine=engines.beam;
 const stop=()=>{job.current++;if(active.current)engine?.cancelPipeStressWasm?.();active.current=false;};
 useEffect(()=>stop,[engine]);
 useEffect(()=>{stop();save([]);busy(false);accept(false);say("");},[v]);
 const sequential=v.servicePath==="history",sweep=sequential||v.servicePath==="sweep",direct=sweep||v.servicePath==="combined";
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
     const cases=serviceSteps(v);
     let prior:Advance["state"]|undefined;
     for(const spec of cases){
       const trial:Trial={case:spec};say("Running "+(done.length+1)+" / "+cases.length+" · "+label(trial));
       try{
         // Separate solves, never import the user's additional OCC loads into service.
         const input=assembly(net,layout,{...v,thrust:spec.thrust,gauge:String(spec.gauge),temperature:String(spec.temperature),
           fx:String(spec.point?.forceN[0]??0),fy:String(spec.point?.forceN[1]??0),fz:String(spec.point?.forceN[2]??0),patches:"",load:spec.point?.port??net.nodes.find(n=>!n.installed)?.id??""});
         trial.input=input;
         if(sequential&&spec.point){
           if(spec.point.step===1)prior=undefined;
           const result=await historyStep(input,spec.point,async deck=>{
             const r=await engine.solvePipeStressWasm(deck);
             if(ticket!==job.current)throw Error("Cancelled");
             return r;
           },prior);
           prior=result.state;
           trial.native=result.native;trial.loads=result.loads;trial.service=result.service;trial.history=result.history;
         }else{
           if(direct)trial.loads=simultaneous(input,spec.point);
           const native=await engine.solvePipeStressWasm(trial.loads?.combined??input.deck);
           if(ticket!==job.current)return;
           trial.native=native;
           try{
             trial.service=trial.loads?recoverSimultaneous(input,native,trial.loads):serviceCase(input,native);
           }catch(error){
             if(!(error instanceof ContactChange)||v.servicePath!=="resolve"||!Number.isFinite(error.mismatchN))throw error;
             trial.transition={portId:input.deck.reviewedSource!.nodeIds[error.port],mismatchN:error.mismatchN,
               reason:error.message,derived:native};
             trial.loads=simultaneous(input);
             const coupled=await engine.solvePipeStressWasm(trial.loads.combined);
             if(ticket!==job.current)return;
             trial.native=coupled;
             trial.service=recoverSimultaneous(input,coupled,trial.loads);
           }
         }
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
       <option value="resolve">Derived · re-solve changed contacts</option>
       <option value="history">Sequential · friction and lift-off</option>
       <option value="sweep">Support sweep · frictionless</option>
     </select></label>
     {v.servicePath==="resolve"&&<p>Frictionless only. Re-solve incompatible contact rows with all loads together. Both native records are retained.</p>}
     {sweep&&<>
       {sequential?<><p>Each factor and operating combination starts a new path. Travel while open is excluded at first touch. Each row is a linear load increment. Include a zero force row for service preload. Enter intermediate load steps near contact changes.</p>
        <label>Tangential stiffness · N/mm<input type="number" step="any" value={v.tangentK??""} onChange={e=>edit({tangentK:e.target.value})}/></label>
       </>:<p>Each row is a separate equilibrium from gravity. No slip history or inertial forces. Use a frictionless rest.</p>}
       <label>Sweep port<select aria-label="Sweep port" value={v.sequencePort??""} onChange={e=>edit({sequencePort:e.target.value})}>
         <option value="">Select a port</option>
         {net.nodes.filter(n=>!n.installed).map(n=><option key={n.id} value={n.id}>{n.label}</option>)}
       </select></label>
       <label>Scale factors<input value={v.sequenceFactors??""} onChange={e=>edit({sequenceFactors:e.target.value})}/></label>
       <label>Fx, Fy, Fz per step · N<textarea rows={6} value={v.sequence??""} onChange={e=>edit({sequence:e.target.value})}/></label>
     </>}
     {sequential?<p>Use a stable anchored assembly. Reactions are applied to the elastic assembly and checked at each step.</p>:direct?<p>Preload by gravity. Apply thrust and equivalent thermal forces together with native contact and friction. A heated bend needs a freely moving side or compatible straight tangents. Offsets must preserve support gaps. Each row starts from gravity.</p>:<p>Choose external equipment above to mark cut ends. A service row uses OPE + explicit OCC − SUS and checks each combined gap and reaction. Friction and incompatible contact changes require a coupled analysis.</p>}
     <label><input type="checkbox" checked={review} onChange={e=>accept(e.target.checked)}/>I reviewed the service combinations, pressure ends, rigid mass and restraint laws.</label>
     <button className="mf-primary" onClick={solve}>Run service combinations</button>
   </fieldset>}
   {running&&<button onClick={()=>{stop();busy(false);say("Cancelled");}}>Cancel service</button>}
   <p role="status">{message}</p>
   {viewing&&<>
     <button onClick={()=>{show("Analysis");accept(false);}}>Service inputs</button>
     <button onClick={()=>triggerTextDownload("service-r"+revision+".json",JSON.stringify({id,revision,rows}),"application/json")}>Export service matrix</button>
     <label>Service case<select aria-label="Service case" value={index} onChange={e=>select(+e.target.value)}>
       {rows.map((r,i)=><option key={i} value={i}>{label(r)}{r.issue?" · review":r.transition?" · re-solved":""}</option>)}
     </select></label>
     {rows.some(r=>r.transition)&&<p>{rows.filter(r=>r.transition&&r.service).length} of {rows.filter(r=>r.transition).length} contact changes resolved by simultaneous analysis.</p>}
     {row.transition&&<p>Contact change · {row.transition.portId} · derived imbalance {row.transition.mismatchN.toPrecision(5)} N. {row.service?"Showing simultaneous reactions.":"Review this case."}</p>}
     {row.case.point&&<details open>
       <summary>Contact transitions · force on pipe</summary>
       {rows.map((a,i)=>({a,i})).filter(({a})=>a.case.point?.factor===row.case.point?.factor&&a.case.gauge===row.case.gauge&&
         a.case.temperature===row.case.temperature&&a.case.thrust===row.case.thrust).map(({a,i})=>
         <button key={i} aria-pressed={index===i} onClick={()=>select(i)}>
           {a.case.point?.step} · {a.case.point?.forceN.join(" / ")} N · {a.issue?"Review":a.service?.response.supportReactions
           .filter(r=>a.input?.deck.supports[r.supportIndex].kind!=="anchor").map(r=>r.status).join(" · ")}
         </button>)}
     </details>}
     {row.history&&<details open><summary>Committed contact state</summary>
       {row.history.contacts.map((c,i)=><p key={i}>{row.history!.laws[i].id} · {c.status}<br/>
         Travel {(1000*c.travel).toFixed(4)} mm · normal {c.normalN.toFixed(2)} N<br/>
         {!row.history!.laws[i].guide&&<>Friction {Math.hypot(...c.friction).toFixed(2)} / {c.limit.toFixed(2)} N<br/>
         Slip reference {c.slip.map(x=>(1000*x).toFixed(4)).join(" / ")} mm</>}</p>)}
       {row.history.events.map(e=><p key={e.index+"-"+e.fraction}>S{e.index+1} · {"kind" in e?String(e.kind):"touch"} at {(100*e.fraction).toFixed(3)}% of increment</p>)}
       <p>Assembly motion mismatch {(row.history.mismatchM*1000).toExponential(2)} mm</p>
     </details>}
     {row.issue&&<p className="mf-alert">{row.issue}</p>}
     {solution&&row.native&&row.input&&<>
       <p>{solution.formula} · {solution.scope}</p>
       <ReactionLedger net={net} pick={pick} data={row.input} receipt={row.loads?.pressure}/>
       {row.loads?.tangents.map(t=><p key={t.id}>Thermal chord · {t.id}<br/>
         {t.chord.map(x=>(x*1000).toFixed(4)).join(" / ")} mm · closure {(t.residual*1000).toExponential(2)} mm</p>)}
       <p>Residual · {solution.check.forcePct.toPrecision(3)}% force · {solution.check.momentPct.toPrecision(3)}% moment</p>
       <details><summary>Axial stress · tension positive</summary>
         <p>Net local end force / metal area in MPa. The closed-end pA comparison is separate and is never added again.</p>
         {solution.sections.map(s=><p key={s.id}>{s.id}<br/>{s.axialStartMPa.toFixed(4)} → {s.axialEndMPa.toFixed(4)} · ideal closed {s.idealClosedMPa.toFixed(4)}</p>)}
       </details>
       <LevelResult serviceLabel={label(row)} key={index} revision={revision} pick={pick} selected={selected} viewport={viewport}
         level={{kind:"assembly",deck:row.input.deck,n:1,elapsedMs:0,result:{...row.native,
           caseResults:[solution.response],elementStresses:[],supportReactions:row.history?[]:row.native.supportReactions.map(s=>({
             ...s,opeStatus:solution.response.supportReactions[s.supportIndex].status
           }))}}}/>
     </>}
   </>}
 </>;
}
