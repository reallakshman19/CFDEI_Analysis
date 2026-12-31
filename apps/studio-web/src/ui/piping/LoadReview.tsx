import {catalog,catalogState,loadCatalog} from "./reviewCatalog";
import {useState} from "react";
import {ASME_MATERIALS_DB,type PipingNetworkSpec as Net,type InstalledLayout} from "@g3d/core-contracts";
import {triggerTextDownload} from "../eiReportExporter";
import {projectRows,resolveRows,sourceMaterial} from "./assemblySources";
import type {assembly} from "./assembly";

type Props={v:Record<string,string>;net:Net;l:InstalledLayout;data?:ReturnType<typeof assembly>;
 edit:(patch:Record<string,string>)=>void};
export const vector=(a:number[])=>a.map(x=>+x.toPrecision(6)).join(" / ");
export function LoadReview({v,net,l,data,edit}:Props){
 const [msg,say]=useState("");
 let mat;
 try{mat=sourceMaterial(v);}catch{/* The deck shows the missing input. */}
 const load=async(file:File)=>{
   try{
     const rows=JSON.parse(await file.text());
     const {fields,issues}=resolveRows(net,l,rows);
     edit(fields);
     say(Object.keys(fields).length/5+" mass records loaded. Unmatched entries kept for review. "+issues.join(", "));
   }catch(e){say("Check project mass JSON · "+String(e));}
 };
 const ref=(id:string,label:string)=><label key={id}>{label}
   <input placeholder={v.basis||"Study reference"} value={v["source:"+id]??""} onChange={e=>edit({["source:"+id]:e.target.value})}/></label>;
 return <>
   <label>Pressure transfer<select aria-label="Pressure transfer" value={v.thrust} onChange={e=>edit({thrust:e.target.value})}>
     <option value="off">None · gravity and external loads</option>
     <option value="closed">Thrust · all ends closed</option>
     <option value="cut">Thrust · external equipment boundary</option>
   </select></label>
   {v.thrust!=="off"&&<>
     {v.study!=="service"&&<><p>Static, uniform gauge pressure. Axial bore forces enter OCC only, in addition to your point and patch loads. Exclude any duplicate end load. SUS and OPE remain unpressurised.</p>
     <div className="mf-grid"><label>Gauge · MPa<input type="number" step="any" value={v.gauge} onChange={e=>edit({gauge:e.target.value})}/></label>
       <button type="button" onClick={()=>{
         const values=new Set(net.segments.map(s=>s.operatingPressurePa));
         if(values.size!==1){say("Process pressures differ. Review a uniform basis.");return;}
         edit({gauge:String(net.segments[0].operatingPressurePa/1e6)});
       }}>Copy process pressure</button></div>
     </>}
     {v.thrust==="cut"&&<><p>Select end closures outside the analysed assembly. Their thrust is reported separately.</p>
       {net.nodes.filter(n=>l.edges.get(n.id)?.length===1).map(n=><label key={n.id}>
         <input type="checkbox" checked={v["cut:"+n.id]==="yes"} onChange={e=>edit({["cut:"+n.id]:e.target.checked?"yes":"no"})}/>External {n.label}</label>)}</>}
     {v.study!=="service"&&data?.thrust&&<details open><summary>Pressure wrench at global origin</summary>
       <p>On pipe · N {vector(data.thrust.applied.forceN)}<br/>N·m {vector(data.thrust.applied.momentNm)}</p>
       <p>External · N {vector(data.thrust.excluded.forceN)}<br/>N·m {vector(data.thrust.excluded.momentNm)}</p>
       <details><summary>Face forces · N</summary>{data.thrust.faces.map(f=><p key={f.span+f.id}>
         {f.external?"External":f.location} · {f.nodeIndex+1} · Ø{+(f.boreM*1000).toFixed(3)} mm<br/>{vector(f.forceN)}</p>)}</details>
     </details>}
   </>}
   <label>Material basis<select aria-label="Assembly grade" value={v.grade} onChange={e=>edit({grade:e.target.value})}>
     <option value="">Manual properties</option>
     {ASME_MATERIALS_DB.map(g=><option key={g.id} value={g.id}>{g.specName}</option>)}
   </select></label>
   {v.grade&&<><label>Table temperature · °C<input type="number" step="any" value={v.tempC} onChange={e=>edit({tempC:e.target.value})}/></label>
     {mat&&<p>E {mat.youngsModulusPa/1e9} GPa · ν {mat.poissonsRatio} · ρ {mat.metalDensityKgM3} kg/m³
       <br/>α {+(mat.thermalAlphaPerK*1e6).toFixed(4)} µ/K · Sc / Sh {mat.allowableScPa/1e6} / {mat.allowableShPa/1e6} MPa
       <br/>{mat.warnings}</p>}</>}
   <details><summary>Component and support records</summary>
     <label>Catalog revision<input value={v.catalogRevision??""} onChange={e=>edit({catalogRevision:e.target.value})}/></label>
     <p>Catalog · {catalogState(net,l,v)} {v.reviewRevision} · match all installed frames, mass offsets, bend factors and restraint laws before applying a revision.</p>
     <button onClick={()=>{
       try{triggerTextDownload("installed-review.json",JSON.stringify(catalog(net,l,v),null,2),"application/json");}
       catch(e){say(String(e));}
     }}>Export reviewed catalog</button>
     <label>Import reviewed catalog<input type="file" accept=".json" onChange={async e=>{
       const f=e.target.files?.[0];e.target.value="";if(!f)return;
       try{
         const record=JSON.parse(await f.text());
         edit(loadCatalog(net,l,v,record));
         say("Applied reviewed catalog "+record.revision);
       }catch(error){say(String(error));}
     }}/></label>
     {v.reviewFrame&&<button onClick={()=>edit({reviewFrame:"",reviewRevision:""})}>Accept current values as manual</button>}
     <p>Blank references use the study reference. Exchange inclusive masses and global CG offsets by installed ID and dimensions. Verify orientation after a change.</p>
     {net.nodes.map(n=>n.installed&&ref(n.id,n.label+" · "+n.kind))}
     {net.nodes.flatMap(n=>n.supports?.map(s=>ref(s.id,n.label+" · "+s.family))??[])}
     <button onClick={()=>triggerTextDownload("masses.json",JSON.stringify(projectRows(net,l,v),null,2),"application/json")}>Export mass records</button>
     <label>Load mass records<input type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value="";}}/></label>
   </details>
   {catalogState(net,l,v)==="stale"&&<p className="mf-alert">Stale catalog. Review component and support records.</p>}
   {msg&&<p>{msg}</p>}
   {!!data?.sources.missing.length&&<p className="mf-alert">Check source for {data.sources.missing.join(", ")}</p>}
 </>;
}
