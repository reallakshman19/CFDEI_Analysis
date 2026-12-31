import {useRef,useState} from "react";
import type {bindFlow} from "./installedDomain";
import type {Record3D} from "./phaseBalance";
import {controlStudy} from "./controlComparison";
import {triggerTextDownload} from "../eiReportExporter";

export function ControlStudy({bound,source,fine,start,relative}:{bound:ReturnType<typeof bindFlow>;
  source:Record3D;fine:Record3D;start:number;relative:boolean}){
 const ticket=useRef(0),[issue,say]=useState("");
 const [data,save]=useState<ReturnType<typeof controlStudy>>();
 async function read(file:File){
  const id=++ticket.current;save(undefined);say("");
  try{
    const b=JSON.parse(await file.text());
    if(ticket.current===id)save(controlStudy(bound,{source,fine},b,start,relative));
  }catch(e){if(id===ticket.current)say(String(e));}
 }
 return <details>
   <summary>Isolate ramp or duration</summary>
   <p>Load a second pressure comparison on this grid with the same two steps. Both windows use the same final fraction of the run and the current outlet setting.</p>
   <label>Control pair JSON<input type="file" accept=".json" onChange={e=>{
     const file=e.target.files?.[0];if(file)void read(file);e.target.value="";
   }}/></label>
   {issue&&<p role="alert">{issue}</p>}
   {data&&<>
     <p>Changed {data.factor} · fine step · {data.review?"Review pressure stability or transport":"Within numerical limits"}</p>
     {data.rows.map(r=><p key={r.fromInletM}>
       {r.fromInletM.toFixed(4)} m · {r.basePa.toFixed(2)} → {r.alternatePa.toFixed(2)} Pa<br/>
       Change {r.changePct===null?"undefined":r.changePct.toFixed(2)+"%"} · {r.baseStable?"stable":"review"} → {r.alternateStable?"stable":"review"}
     </p>)}
     <button onClick={()=>triggerTextDownload("control.json",JSON.stringify(data),"application/json")}>Export control comparison</button>
   </>}
 </details>;
}
