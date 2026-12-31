import {useState} from "react";
import type {InstalledLayout,PipingNetworkSpec as Net} from "@g3d/core-contracts";
import {triggerTextDownload} from "../eiReportExporter";
import {mapPorts} from "./portActions";

export function PortMapping({net,layout,v,edit,revision}:{net:Net;layout:InstalledLayout;revision:number;
 v:Record<string,string>;edit:(p:Record<string,string>)=>void}){
 const [error,set]=useState("");
 const tees=net.nodes.filter(n=>layout.bodies.get(n.id)?.kind==="tee");
 if(!tees.length&&!v.actionFile)return null;
 const update=(patch:Record<string,string>)=>edit({...patch,actionMode:"",actionGeometry:""});
 let mapped,issue;
 if(v.actionFile)try{mapped=mapPorts(layout,v);}catch(e){issue=String(e);}
 const on=v.actionMode==="apply";
 const gauges=v.study==="service"?v.pressures?.split(","):v.thrust==="off"?[]:[v.gauge];
 const stale=on&&(!mapped||!v.actionRef?.trim()||mapped.geometry!==v.actionGeometry||
   !gauges?.length||gauges.some(g=>!g?.trim()||+g*1e6!==mapped.pressurePa));
 return <details><summary>Tee end actions · {on?"requested":"map and review"}</summary>
   <p>Use one joined-bore shell case. Match +X to a run and +Y to the branch. Moments move from the shell cuts to the installed faces.</p>
   <label>End action JSON<input type="file" accept=".json" onChange={async e=>{
     const f=e.currentTarget.files?.[0];e.currentTarget.value="";
     if(f)try{update({actionFile:await f.text(),actionRef:""});set("");}catch(e){set(String(e));}
   }}/></label>
   <label>Target tee<select value={v.actionTee??""} onChange={e=>update({actionTee:e.target.value,actionPlus:""})}>
     <option value="">Choose tee</option>{tees.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
   <label>Positive X span<select value={v.actionPlus??""} onChange={e=>update({actionPlus:e.target.value})}>
     <option value="">Choose run</option>{layout.bodies.get(v.actionTee)?.ports.slice(0,2).map(p=>{
       const s=net.segments.find(s=>s.id===p.span)!;
       return <option key={s.id} value={s.id}>{s.label} · toward {net.nodes.find(n=>n.id===(s.startNodeId===v.actionTee?s.endNodeId:s.startNodeId))?.label}</option>;
     })}</select></label>
   {(error||issue)&&<p className="mf-alert">{error||issue}</p>}
   {stale&&<p className="mf-alert">Review the target geometry, source reference and pressures. Mismatched cases cannot use this transfer.</p>}
   {mapped&&<>
    <p>{mapped.source?mapped.source.tee+" · r"+mapped.source.revision:"Legacy SI file · confirm source revision"} · {mapped.pressurePa/1e6} MPa · local M {mapped.branchMomentNm.join(" / ")} N m</p>
    {mapped.ports.map(p=><p key={p.id} title={p.id}>{net.segments.find(s=>s.id===p.span)?.label} · {p.side>0?"+":"−"}X<br/>F {p.forceN.map(x=>x.toFixed(3)).join(" / ")} N<br/>M {p.momentNm.map(x=>x.toFixed(3)).join(" / ")} N m</p>)}
    <p>Net force · {Math.hypot(...mapped.applied.forceN).toPrecision(4)} N. Joined bore pressure should balance. Review any residual before use.</p>
    <label>Source revision and load case<input value={v.actionRef??""} onChange={e=>update({actionRef:e.target.value})}/></label>
    <button onClick={()=>triggerTextDownload("mapped-actions.json",JSON.stringify({target:net.id,revision,...mapped}),"application/json")}>Export mapped actions</button>
    <p className="mf-alert">Applies the net action once on the rigid tee. Local section forces remain shell results. The assembly owns all axial pressure faces. Do not repeat the branch moment or cap load. Use only matching gauges.</p>
    <label><input type="checkbox" checked={on&&mapped.geometry===v.actionGeometry}
     onChange={e=>edit({actionMode:e.target.checked?"apply":"",actionGeometry:e.target.checked?mapped.geometry:""})}/>Apply reviewed action to OCC and service</label>
   </>}
   {v.actionFile&&<button onClick={()=>update({actionFile:"",actionRef:""})}>Clear tee actions</button>}
 </details>;
}
