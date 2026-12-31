import {useRef,useState} from "react";
import type {Tee} from "./toeDistance";
import {compareSigned,type FaceReference} from "./signedComparison";
import {triggerTextDownload} from "../eiReportExporter";

export function SignedComparisonPanel({level}:{level:Tee}){
 const ticket=useRef(0),[msg,say]=useState("");
 const [report,save]=useState<{reference:FaceReference;result:ReturnType<typeof compareSigned>}>();
 async function read(file:File){
   const id=++ticket.current;save(undefined);say("");
   try{
     const reference=JSON.parse(await file.text());
     if(id===ticket.current)save({reference,result:compareSigned(level,reference)});
   }catch(e){if(id===ticket.current)say(String(e));}
 }
 const r=report?.result;
 return <details>
  <summary>Compare signed cylinder stresses</summary>
  <p>Use both faces at 0.4t and 1t, eight angles per side. A is axial and T is outward normal × A. All signed components use MPa.</p>
  <label>Signed reference JSON<input type="file" accept=".json" onChange={e=>{
    const f=e.target.files?.[0];if(f)void read(f);e.target.value="";
  }}/></label>
  {msg&&<p role="alert">{msg}</p>}
  {r&&report&&<>
    <p>{report.reference.method} · {report.reference.weight} weights</p>
    <p>{r.within} / {r.samples.length} within 5% · {r.opposite} opposite signs · {r.zero} zero references without percentages</p>
    <p>Largest differences · UI / reference · MPa</p>
    {r.samples.slice(0,5).map((v,i)=><p key={i}>{v.side} {v.angle}° · {v.offset}t · {v.field} {v.component}<br/>
      {v.ui.toFixed(3)} / {v.ref.toFixed(3)} · Δ {v.delta.toFixed(3)} {v.mixed?" · mixed corner signs":""}</p>)}
    <button onClick={()=>triggerTextDownload("signed-comparison.json",JSON.stringify({deck:level.deck,...report}),"application/json")}>Export signed comparison</button>
  </>}
 </details>;
}
