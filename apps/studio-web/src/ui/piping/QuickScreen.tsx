import {useState} from "react";
import {EMPIRICAL_METHODS} from "../empirical/empiricalFieldDefs";
import type {EmpiricalFieldMap as Fields} from "@g3d/core-contracts";
import {triggerTextDownload} from "../eiReportExporter";
import {spanFields,closedBranches,runScreen,type Method} from "./screeningSetup";
import type {StudyProps} from "./studyProps";

export default function QuickScreen({engines,state,layout,selected}:StudyProps){
 const net=state.pipingNetwork!;
 const [method,set]=useState<Method>(),[id,main]=useState(selected??""),[tip,branch]=useState("");
 const [patch,edit]=useState<Fields>({}),[basis,source]=useState(""),[axis,vary]=useState(""),[list,points]=useState("");
 const [single,review]=useState(false),[error,say]=useState("");
 const [runs,save]=useState<ReturnType<typeof runScreen>>();
 const span=net.segments.find(s=>s.id===id);
 const options=span?closedBranches(net,layout,span):[],leg=options.find(s=>s.id===tip);
 const m=EMPIRICAL_METHODS.find(r=>r.id===method);
 const base=span&&method?spanFields(method,span,layout,leg):{};
 const inputs={...base,...patch};
 const invalidate=()=>{save(undefined);say("");};
 const reset=()=>{invalidate();edit({});vary("");points("");review(false);};
 const run=()=>{
   invalidate();
   try{
    if(!method||!span||!basis.trim())throw Error("Identify the source, main span and method");
    if(method==="fip_t26"&&(!single||span.fluidPhase!=="gas"||leg&&leg.fluidPhase!=="gas"))
      throw Error("Confirm a simple closed gas branch and a gas main");
    if(!engines.empirical)throw Error("Waiting for the empirical calculator. Retry once the engine loads.");
    save(runScreen(engines.empirical,method,inputs,axis,list));
   }catch(e){say(String(e));}
 };
 const record={network:net.id,revision:state.pipingRevision,main:span?.id,branch:leg?.id,method,basis,
    fieldSource:base,overrides:patch,inputs,axis,list,single,runs};
 return <>
  <h3>Quick screening</h3>
  <label>Calculation<select value={method??""} onChange={e=>{reset();set(e.target.value as Method);branch("");}}>
   <option value="">Choose method</option>
   {EMPIRICAL_METHODS.slice(0,6).map(x=><option key={x.id} value={x.id}>{x.shortLabel}</option>)}
  </select></label>
  <label>Main span<select value={span?.id??""} onChange={e=>{reset();main(e.target.value);branch("");}}>
   <option value="">Select model span</option>
   {net.segments.map(s=><option key={s.id} value={s.id}>{s.label} · {s.id}</option>)}
  </select></label>
  {m&&span&&<>
   <p>{m.standardRef} · {span.sectionSource??span.npsLabel} · {span.fluidPhase}. Starting lengths use the installed clear span. Check support spacing, end conventions and phase.</p>
   {layout.issues.length>0&&<p className="mf-alert">Model has {layout.issues.length} geometry warnings. Review in Validate.</p>}
   <label>Case and source<input value={basis} onChange={e=>{source(e.target.value);invalidate();}}/></label>
   {m.id==="fip_t26"&&<>
    <label>Closed branch<select value={tip} onChange={e=>{reset();branch(e.target.value);}}>
     <option value="">Separate study · enter bore and length</option>
     {options.map(s=><option value={s.id} key={s.id}>{s.label} · {s.id}</option>)}
    </select></label>
    <p>Only a single span from an installed tee branch to a blind end can be linked. A separate study leaves the model unchanged.</p>
    <label><input type="checkbox" checked={single} onChange={e=>{review(e.target.checked);invalidate();}}/> I reviewed one closed gas branch and the velocity basis.</label>
   </>}
   <div className="mf-grid">
   {m.fields.map(f=>{
     const key=f.key,raw=inputs[key],value=raw==null?"":String(raw);
     const update=(v:string)=>{invalidate();edit({...patch,[key]:v===""?"":f.type==="number"?+v:f.type==="boolean"?v==="true":v});};
     if(key==="units")return <p key={key}>Model inputs · SI</p>;
     return <label key={key}>{f.label}{Object.hasOwn(patch,key)?" · edited":raw!=null?" · span":""}
       {f.type==="select"||f.type==="boolean"?<select aria-label={key} value={value} onChange={e=>update(e.target.value)}>
        <option value="">Choose</option>{(f.options??["true","false"]).map(v=><option key={v}>{v}</option>)}
       </select>:<input aria-label={key} type={f.type==="number"?"number":"text"} step="any" value={value} onChange={e=>update(e.target.value)}/>}
     </label>;
   })}</div>
   {["fip_t26","fit"].includes(m.id)&&<>
    <label>Sweep variable<select value={axis} onChange={e=>{invalidate();vary(e.target.value);points("");}}>
     <option value="">Single case</option>
     <option value={m.id==="fit"?"span_m":"length_m"}>Length · m</option><option value="velocity_m_s">Velocity · m/s</option>
    </select></label>
    {axis&&<label>2–12 distinct values<input value={list} onChange={e=>{invalidate();points(e.target.value);}}/></label>}
   </>}
   <button className="mf-primary" onClick={run}>{axis?"Run sweep":"Run screening"}</button>
   {error&&<p role="alert" className="mf-alert">{error}</p>}
   {runs?.map(({inputs:v,result:r},i)=><details key={i} open={runs.length===1}>
     <summary>{axis&&String(v[axis])+" · "}{r.domainStatus} · LOF {r.lof==null?"—":+r.lof.toPrecision(5)}{typeof r.values.acoustic_hz==="number"?" · "+r.values.acoustic_hz.toFixed(3)+" Hz":""}</summary>
     <p>{r.basisNote}</p>{r.warnings.map((w,j)=><p className="mf-alert" key={j}>{w}</p>)}
     {Object.entries(r.values).map(([k,x])=><p key={k}>{k} · {x==null?"—":String(x)}</p>)}
     <button onClick={()=>triggerTextDownload("screening-"+(i+1)+".json",JSON.stringify({version:1,activeMethod:m.id,
       inputsByMethod:{[m.id]:v},provenance:{...record,runs:undefined}},null,2),"application/json")}>Export case for Empirical</button>
   </details>)}
   <button onClick={()=>triggerTextDownload("screening-review.json",JSON.stringify({...record,error},null,2),"application/json")}>Export inputs and results</button>
  </>}
 </>;
}
