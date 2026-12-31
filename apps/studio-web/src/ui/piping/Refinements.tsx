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
