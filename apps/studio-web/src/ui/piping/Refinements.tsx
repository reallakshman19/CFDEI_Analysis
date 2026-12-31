import {dragHistory} from "./dragHistory";
import {useState} from "react";
import {triggerTextDownload} from "../eiReportExporter";
import registry from "./refinementRecords.json";
type Row={mesh:number;step_s:number|null;id:string|null;status:string;actual:Record<string,number|null>;receipt_sha256:string|null};
type Series={id:string;title:string;method:string;methodClass:string;scope:string;source:string;sourceUrl:string|null;
 metrics:Record<string,{label:string;range:number[]|null}>;rows:Row[]};
const groups=registry.groups as unknown as Series[];
const fmt=(x:number)=>Number(x.toPrecision(7)).toString();
export function compareValue(v:number|null|undefined,range:number[]|null){
 if(v==null||!Number.isFinite(v))return "Unassessed";
 if(!range)return "Diagnostic only";
 return v>=range[0]&&v<=range[1]?"Inside range":"Outside range";
}
/** A spatial refinement holds time step fixed, a temporal refinement holds the mesh fixed. */
export function differences(g:Series,metric:string,temporal:boolean){
 return g.rows.map(row=>{
   const candidates=g.rows.filter(q=>temporal?
    q.mesh===row.mesh&&q.step_s!==null&&row.step_s!==null&&q.step_s>row.step_s:
    q.step_s===row.step_s&&q.mesh<row.mesh);
   const prior=candidates.sort((a,b)=>temporal?a.step_s!-b.step_s!:b.mesh-a.mesh)[0];
   const a=prior?.actual[metric],b=row.actual[metric];
   return {row,value:b,prior:prior?.id,delta:a==null||b==null?null:b-a,
    relativePct:a==null||b==null||a===0?null:100*(b-a)/Math.abs(a),
    assessment:compareValue(b,g.metrics[metric].range)};
 });
}

// Exact two-factor contrast. The finest observation is a comparator, not an extrapolated truth.
export function gridEffects(){
 return groups.filter(g=>g.id==="DFG-20"||g.id==="DFG-100").flatMap(g=>{
   const fine=Math.max(...g.rows.map(r=>r.mesh)),dt=Math.min(...g.rows.map(r=>r.step_s!));
   return g.rows.map(r=>{
     const metrics=Object.keys(g.metrics).map(metric=>{
       const at=(n:number,t:number|null)=>g.rows.find(v=>v.mesh===n&&v.step_s===t)?.actual[metric];
       const x=r.actual[metric],a=at(r.mesh,dt),b=at(fine,r.step_s),z=at(fine,dt);
       if(x==null||a==null||b==null||z==null)return {metric,missing:true};
       return {metric,value:x,finest:z,meshDelta:a-z,timeDelta:b-z,interaction:x-a-b+z,
         finestAssessment:compareValue(z,g.metrics[metric].range)};
     });
     return {series:g.id,id:r.id,mesh:r.mesh,step:r.step_s,fine,dt,metrics};
   });
 });
}
export function discrepancyReview(){
 return groups.flatMap(g=>g.rows.filter(r=>r.status==="REFERENCE_DISCREPANCY").map(r=>{
   const misses=Object.entries(g.metrics).flatMap(([metric,m])=>{
     const value=r.actual[metric];
     if(!m.range||compareValue(value,m.range)==="Inside range")return [];
     const recovers=(time:boolean)=>g.rows.some(v=>(time?
       v.mesh===r.mesh&&v.step_s!==null&&r.step_s!==null&&v.step_s<r.step_s:
       v.step_s===r.step_s&&v.mesh>r.mesh)&&compareValue(v.actual[metric],m.range)==="Inside range");
     return [{metric,value,range:m.range,mesh:recovers(false),time:recovers(true)}];
   });
   const cause=!misses.length?"Receipt requires review":misses.every(m=>m.mesh||m.time)?
     "Refinement sensitive":misses.some(m=>m.mesh||m.time)?"Mixed evidence":"Unresolved";
   return {series:g.id,id:r.id,mesh:r.mesh,step:r.step_s,cause,misses,receipt:r.receipt_sha256};
 }));
}

export default function Refinements(){
 const [id,choose]=useState(""),[metric,pick]=useState(""),[axis,mode]=useState("mesh");
 const g=groups.find(v=>v.id===id);
 const field=g&&g.metrics[metric],temporal=axis==="time";
 const table=g&&field?differences(g,metric,temporal):[];
 const all=groups.flatMap(t=>t.rows);
 const adverse=all.filter(r=>r.status==="REFERENCE_DISCREPANCY").length;
 return <>
  <h3>Convergence registry</h3>
  <p className="mf-alert">{all.length} historical runs · {adverse} discrepancies · {all.length-adverse} unqualified. These are independent of the open model.</p>
  <details><summary>Review {adverse} discrepancies</summary>
    <p>Each flag identifies a quantity outside its reference interval or missing. Mesh and time indicate a finer run entering range with the other setting fixed. This is evidence of sensitivity only. The cause may remain unresolved.</p>
    {discrepancyReview().map(r=><details key={r.id}><summary>{r.series} · {r.mesh} · {r.step} s · {r.cause}</summary>
      {r.misses.map(m=><p key={m.metric}>{m.metric} · {m.value??"missing"} · {m.range.join(" to ")} · {m.mesh?"mesh ":""}{m.time?"time":""}{!m.mesh&&!m.time?"no recovery observed":""}</p>)}
    </details>)}
    <button onClick={()=>triggerTextDownload("discrepancies.json",JSON.stringify(discrepancyReview(),null,2),"application/json")}>Export discrepancy review</button>
  </details>
  <details><summary>Separate mesh and time effects · 18 DFG cases</summary>
    <p>Changes are relative to the finest observed mesh and shortest step. Each axis is varied alone. Interaction is the remaining change when both vary. A reference miss at the finest point is still unexplained.</p>
    {gridEffects().map(r=><details key={r.id}><summary>{r.series} · n {r.mesh} · {r.step} s</summary>
     {r.metrics.map(v=><p key={v.metric}>{v.metric} · {v.finest==null?"missing":<>{fmt(v.finest)} ({v.finestAssessment}) · mesh {fmt(v.meshDelta!)} · time {fmt(v.timeDelta!)} · interaction {fmt(v.interaction!)}</>}</p>)}
    </details>)}
    <button onClick={()=>triggerTextDownload("grid-effects.json",JSON.stringify(gridEffects(),null,2),"application/json")}>Export grid effects</button>
  </details>
  <details><summary>Drag windows and force normalization</summary>
    <p>DFG cases use momentum exchange. The Re 20 mean and Re 100 cycle maximum have different windows. Force per length is inferred from the stored coefficient with ½ ρ U² D. Raw link forces are unavailable.</p>
    {dragHistory().map(r=><details key={r.id}><summary>{r.series} · n {r.mesh} · {r.step} s · {fmt(r.relativeMissPct)}% outside interval</summary>
      <p>{r.statistic} · {fmt(r.startS)} to {fmt(r.stopS)} s · Cd {fmt(r.cd)} · {fmt(r.impliedForcePerLengthNpm)} N/m</p>
      {r.cycleShift!==null&&<p>Maximum change from prior cycle · {fmt(r.cycleShift)}</p>}
    </details>)}
    <button onClick={()=>triggerTextDownload("drag-windows.json",JSON.stringify(dragHistory(),null,2),"application/json")}>Export drag windows</button>
  </details>
  <label>Reference series<select value={id} onChange={e=>{choose(e.target.value);pick("");mode("mesh");}}>
    <option value="">Choose method and case</option>
    {groups.map(s=><option key={s.id} value={s.id}>{s.id} · {s.rows.length}</option>)}
  </select></label>
  {g&&<>
   <strong>{g.title}</strong><p>{g.methodClass} · {g.method}</p>
   <p>{g.sourceUrl?<a href={g.sourceUrl} target="_blank" rel="noreferrer">{g.source}</a>:g.source}</p>
   <label>Quantity<select value={metric} onChange={e=>pick(e.target.value)}><option value="">Choose quantity</option>
    {Object.entries(g.metrics).map(([k,m])=><option key={k} value={k}>{m.label}</option>)}
   </select></label>
   {field&&<>
    {g.rows.some(r=>r.step_s!==null)&&<label>Compare along<select value={axis} onChange={e=>mode(e.target.value)}>
      <option value="mesh">Mesh at fixed time step</option><option value="time">Time step at fixed mesh</option></select></label>}
    <p className="mf-note">{field.range?"Reference · "+field.range.map(fmt).join(" to "):"No reference interval"}</p>
    <p>Δ from the preceding coarser level. A small change alone cannot establish accuracy.</p>
    {table.map(({row:r,value,prior,delta,relativePct,assessment},i)=><details key={i}>
     <summary>n {r.mesh}{r.step_s===null?"":" · "+r.step_s+" s"} · {value==null?"—":fmt(value)} · {assessment}</summary>
     <p>{r.id} · {r.status}</p>
     <p>Δ {delta===null?"—":fmt(delta)} · {relativePct===null?"—":fmt(relativePct)+"%"} {prior&&"from "+prior}</p>
     <p>Receipt SHA-256 · {r.receipt_sha256??"unavailable"}</p>
    </details>)}
    <button onClick={()=>triggerTextDownload("refinement-comparison.json",JSON.stringify({group:g.id,method:g.method,metric,field,axis,table},null,2),"application/json")}>Export comparison</button>
   </>}
   <p>{g.scope}</p>
  </>}
  <button onClick={()=>triggerTextDownload("refinement-registry.json",JSON.stringify(registry,null,2),"application/json")}>Export all 45 records</button>
  <a href="https://github.com/reallakshman19/CFDEI-old/blob/4d2c68db7007f52641c0b8e2823a4d6270c524a9/frontend/qualification/ir03-e/series.json" target="_blank" rel="noreferrer">Original registry · #9</a>
 </>;
}
