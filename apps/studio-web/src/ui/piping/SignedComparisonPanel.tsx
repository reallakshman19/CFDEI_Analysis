import {useRef,useState} from "react";
import type {Tee} from "./toeDistance";
import {compareSigned,type FaceReference} from "./signedComparison";
import {triggerTextDownload} from "../eiReportExporter";

type Sample=ReturnType<typeof compareSigned>["samples"][number];
export function SignedComparisonPanel({level,inspect}:{level:Tee;inspect:(sample:Sample,frame:string)=>void}){
 const [opposite,filter]=useState(false);
 const ticket=useRef(0),[msg,say]=useState("");
 const [method,select]=useState<"reference"|"curved"|"corner">("reference");
 const [report,save]=useState<{reference:FaceReference;result:ReturnType<typeof compareSigned>}>();
 async function read(file:File){
   const id=++ticket.current;save(undefined);say("");
   try{
     const reference=JSON.parse(await file.text());
     if(id===ticket.current)save({reference,result:compareSigned(level,reference,method)});
   }catch(e){if(id===ticket.current)say(String(e));}
 }
 const r=report?.result,subset=r?.samples.filter(x=>!opposite||x.opposite)??[];
 return <details>
  <summary>Compare signed cylinder stresses</summary>
  <p>Use both faces at 0.4t and 1t, eight angles per side. A is axial and T is outward normal × A. All signed components use MPa.</p>
  <label>Compare recovery<select aria-label="Compare recovery" value={method} onChange={e=>{
    const next=e.target.value as typeof method;
    ++ticket.current;select(next);
    if(report)save({...report,result:compareSigned(level,report.reference,next)});
  }}>
    <option value="reference">Match reference weighting</option>
    <option value="corner">Approaching corner · cylinder axes</option>
    <option value="curved">Curved faces · equal corners</option>
  </select></label>
  <label>Signed reference JSON<input type="file" accept=".json" onChange={e=>{
    const f=e.target.files?.[0];if(f)void read(f);e.target.value="";
  }}/></label>
  {msg&&<p role="alert">{msg}</p>}
  {r&&report&&<>
    <p>{report.reference.method} · {report.reference.weight} reference weights · {r.recovery} recovery</p>
    <p>{r.within} / {r.samples.length} within 5% · {r.opposite} opposite signs · {r.zero} zero references without percentages</p>
    <label><input type="checkbox" checked={opposite} onChange={e=>filter(e.target.checked)}/>Opposite signs only</label>
    <p>{subset.length? "Inspect a difference · UI / reference · MPa":"No opposite signs in this case"}</p>
    <div style={{maxHeight:235,overflowY:"auto"}}>
    {subset.map(v=><button style={{width:"100%",height:"auto",textAlign:"left"}} key={[v.angle,v.offset,v.side,v.field,v.component].join("/")}
      onClick={()=>inspect(v,method==="reference"?(report.reference.weight==="equal"?"equal":"cylinder"):method)}>{v.side} {v.angle}° · {v.offset}t · {v.field} {v.component}<br/>
      {v.ui.toFixed(3)} / {v.ref.toFixed(3)} · Δ {v.delta.toFixed(3)} {v.opposite?" · opposite":""}{v.mixed?" · mixed corners":""}</button>)}
    </div>
    <button onClick={()=>triggerTextDownload("signed-comparison.json",JSON.stringify({deck:level.deck,...report}),"application/json")}>Export signed comparison</button>
  </>}
 </details>;
}
