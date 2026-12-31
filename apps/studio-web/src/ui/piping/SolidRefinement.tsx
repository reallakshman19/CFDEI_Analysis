import {weldDisclosure} from "./weldDisclosure";
import {useRef,useState} from "react";
import {triggerTextDownload} from "../eiReportExporter";
import type {Tee} from "./toeDistance";
import {solidConvergence,type SolidMesh} from "./solidConvergence";

type Method="patch"|"ring"|"curved";
type Inspect=(i:number,k:number,face:"inner"|"outer",method:Method)=>void;
export function SolidRefinement({level,inspect}:{level:Tee;inspect:Inspect}){
 const [limit,set]=useState(""),[error,warn]=useState("");
 const [method,choose]=useState<Method>("patch"),[filter,select]=useState("opposite"),[floor,threshold]=useState("");
 const [data,save]=useState<{files:SolidMesh[];result:ReturnType<typeof solidConvergence>}>();
 const ticket=useRef(0);
 function review(files:SolidMesh[],mode:Method){
   try{save({files,result:solidConvergence(level,files,Number(limit),mode)});warn("");}
   catch(e){warn(String(e));save(undefined);}
 }
 async function compare(list:File[]){
   const rev=++ticket.current;
   warn("");save(undefined);
   try{
     if(list.length!==3)throw Error("Choose three solid JSON files.");
     const files=await Promise.all(list.map(async f=>JSON.parse(await f.text()) as SolidMesh));
     if(ticket.current===rev)review(files,method);
   }catch(e){if(rev===ticket.current)warn(String(e));}
 }
 const r=data?.result;
 const shown=r?.rows.filter(x=>x.location==="surface"&&(!floor||Math.abs(x.values[2])>Number(floor))&&
   (filter==="all"||filter==="opposite"&&x.opposite||filter==="unstable"&&!x.stable||filter==="outside"&&!x.within))??[];
 return <details>
   <summary>Solid mesh convergence</summary>
   <p>Use three solid meshes under the same loads. Vary only through-wall layers, shoulder subdivisions or sectors. Both successive changes must meet the entered limit.</p>
   <label>Mesh change limit · %<input type="number" step="any" value={limit}
     onChange={e=>{ticket.current++;save(undefined);warn("");set(e.target.value);}}/></label>
   <label>Shell recovery<select value={method} onChange={e=>{
     ++ticket.current;const m=e.target.value as Method;choose(m);if(data)review(data.files,m);
   }}>
     <option value="patch">Quadratic patch</option>
     <option value="ring">Branch ring · header patch</option>
     <option value="curved">Curved faces · equal corners</option>
   </select></label>
   <label>Three solid references<input type="file" multiple accept=".json" onChange={e=>{
     void compare(Array.from(e.target.files??[]));e.target.value="";
   }}/></label>
   {error&&<p role="alert">{error}</p>}
   {r&&<>
     <p>{r.axis} · {r.levels.map(x=>x.resolution![r.axis]).join(" → ")} · final L2 {r.l2?.toFixed(3)??"—"}%</p>
     <p>{r.stable} / {r.exposed} exposed components stable · {r.buried} buried excluded</p>
     <p>{r.within} / {r.exposed} exposed within 5% · {r.matched} / {r.stable} stable within 5%</p>
     {r.rows.some(x=>x.location==="surface"&&x.component==="AT"&&x.opposite)&&
       <p className="mf-alert">Unresolved shear signs · {r.rows.filter(x=>x.location==="surface"&&x.component==="AT"&&x.opposite).length} exposed AT reversals before filtering. Export includes all stations.</p>}
     {(r.within<r.exposed||r.stable<r.exposed)&&<p className="mf-alert">Experimental weld stresses · {r.opposite} opposite signs. Stability on one mesh axis does not establish local accuracy.</p>}
     <label>Inspect exposed components<select value={filter} onChange={e=>select(e.target.value)}>
       <option value="opposite">Opposite sign</option><option value="outside">Outside 5% or zero reference</option>
       <option value="unstable">Mesh sensitive</option><option value="all">All exposed</option>
     </select></label>
     <label>Minimum absolute solid MPa (exclusive)<input type="number" step="any" min="0" value={floor} onChange={e=>threshold(e.target.value)}/></label>
     <p>{shown.length} shown · select a gauge to inspect it in 3D. Values in MPa.</p>
     <div className="mf-route-list">{shown.map(x=>
       <button className="mf-gauge" key={x.key} onClick={()=>{
         const i=level.result.signed!.stations.findIndex(v=>v.side===x.side&&v.angle===x.angle&&v.offset===x.offset);
         inspect(i,["AA","TT","AT"].indexOf(x.component),x.face==="outer"?"outer":"inner",method);
       }}>
         {x.side} {x.angle}° · {x.offset}t · {x.face} {x.component}<br/>
         {x.values.map(v=>v.toFixed(3)).join(" → ")}<br/>
         Shell {x.ui.toFixed(3)} · {x.classification}<br/>
         {x.stable?"Stable":"Mesh sensitive"} · {x.first?.toFixed(2)??"—"} / {x.last?.toFixed(2)??"—"}%
         {x.signConflict&&<strong> · All raw corners disagree</strong>}
         {x.gradientShear&&<><br/>Gradient cancellation {(100*x.gradientShear.cancellation).toFixed(2)}%</>}
       </button>)}</div>
     <button onClick={()=>triggerTextDownload("solid-study.json",JSON.stringify({weldReview:weldDisclosure(level),deck:level.deck,...data}),"application/json")}>Export solid study</button>
   </>}
 </details>;
}
