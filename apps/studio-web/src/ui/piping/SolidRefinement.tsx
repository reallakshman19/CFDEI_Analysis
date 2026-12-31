import {useRef,useState} from "react";
import {triggerTextDownload} from "../eiReportExporter";
import type {Tee} from "./toeDistance";
import {solidConvergence,type SolidMesh} from "./solidConvergence";

export function SolidRefinement({level}:{level:Tee}){
 const [limit,set]=useState(""),[error,warn]=useState("");
 const [data,save]=useState<{files:SolidMesh[];result:ReturnType<typeof solidConvergence>}>();
 const ticket=useRef(0);
 async function compare(list:File[]){
   const rev=++ticket.current;
   warn("");save(undefined);
   try{
     if(list.length!==3)throw Error("Choose three solid JSON files.");
     const files=await Promise.all(list.map(async f=>JSON.parse(await f.text()) as SolidMesh));
     const result=solidConvergence(level,files,Number(limit));
     if(ticket.current===rev)save({files,result});
   }catch(e){if(ticket.current===rev)warn(String(e));}
 }
 const r=data?.result;
 return <details>
   <summary>Solid mesh convergence</summary>
   <p>Use the same load and bore convention. Vary one of throughWall, shoulder or sectors in the resolution record. Both successive changes must satisfy your limit.</p>
   <label>Mesh change limit · %<input type="number" step="any" value={limit}
     onChange={e=>{ticket.current++;save(undefined);warn("");set(e.target.value);}}/></label>
   <label>Three solid references<input type="file" multiple accept=".json" onChange={e=>{
     void compare(Array.from(e.target.files??[]));e.target.value="";
   }}/></label>
   {error&&<p role="alert">{error}</p>}
   {r&&<>
     <p>{r.axis} · {r.levels.map(x=>x.resolution![r.axis]).join(" → ")} · final L2 {r.l2?.toFixed(3)??"—"}%</p>
     <p>{r.stable} / {r.exposed} exposed components stable · {r.buried} buried excluded</p>
     <p>{r.matched} / {r.stable} stable components agree with the shell patch within 5%.</p>
     <div style={{maxHeight:160,overflowY:"auto"}}>
       {r.rows.filter(x=>!x.stable&&x.location==="surface").map(x=>
         <p key={x.key}>{x.key} · {x.first?.toFixed(2)??"—"} / {x.last?.toFixed(2)??"—"}%</p>)}
     </div>
     <button onClick={()=>triggerTextDownload("solid-study.json",JSON.stringify({deck:level.deck,...data}),"application/json")}>Export solid study</button>
   </>}
 </details>;
}
