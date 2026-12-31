import {useMemo,useState} from "react";
import type {PipingNetworkSpec as Net,Vec3} from "@g3d/core-contracts";
import type {RouteSection} from "./modelCommands";
import {makeRecipe,moveSupport,placeSupport,restraint,routeAssembly,supportRun,type Recipe} from "./routeAssembly";
import {triggerTextDownload} from "../eiReportExporter";
const point=(p:Vec3)=>p.map(x=>+x.toFixed(6)).join(" / ");
type Props={net:Net;start?:string;span?:string;part?:RouteSection;apply:(net:Net,id:string,label:string)=>void;commit:(net:Net,label:string)=>void};
function attempt<T>(fn:()=>T){try{return {data:fn()};}catch(e){return {issue:String(e)};}}
export function RouteLibrary({net,start,span,part,apply,commit}:Props){
 const [name,setName]=useState(""),[ref,setRef]=useState(""),[text,setText]=useState("");
 const [held,setHeld]=useState<RouteSection>(),[error,say]=useState("");
 const [station,at]=useState(""),[law,bind]=useState(""),[source,setSource]=useState("");
 const [opened,toggle]=useState(false);
 const [origin,setOrigin]=useState("");
 const from=origin&&net.nodes.some(n=>n.id===origin)?origin:start;
 const library=net.routeTemplates??[],section=held??part;
 const restore=(r:Recipe)=>{
   if(!r?.section||![r.name,r.reference,r.command].every(v=>typeof v==="string"&&v.trim()))throw Error("Expected a saved route");
   setHeld(r.section);setName(r.name);setText(r.command);setRef(r.reference);say("");
 };
 const preview=useMemo(()=>text&&from?attempt(()=>{
   const recipe=makeRecipe(name,ref,text,section);
   return {recipe,...routeAssembly(net,from,recipe)};
 }):undefined,[net,from,section,name,ref,text]);
 const result=preview?.data;
 const motion=useMemo(()=>!span&&start?attempt(()=>supportRun(net,start)).data:undefined,[net,span,start]);
 const support=useMemo(()=>station&&span?attempt(()=>placeSupport(net,span,+station,restraint(law),source)):undefined,[net,station,span,law,source]);
 const save=()=>{
   if(!result)return;
   if(library.some(r=>r.name===result.recipe.name)){say("Name already saved. Use a new name to create a variant.");return;}
   commit({...net,routeTemplates:[...library,result.recipe]},"Save route template");say("Saved in project · "+result.recipe.name);
 };
 return <>
  {net.massChanges?.length?<details open><summary>Mass review · {net.massChanges.length} changes</summary>
    <p className="mf-alert">Changed fitting inputs cleared. Review inclusive mass and global CG in Installed assembly.</p>
    {net.massChanges.map((m,i)=><p key={i}>{m.label} · previous {m.kg} kg · CG {m.cgMm.join(", ")} mm · {m.source} · {m.reason}</p>)}
  </details>:null}
  {!span&&<details onToggle={e=>toggle(e.currentTarget.open)}><summary>Route assemblies · {library.length}</summary>
   <p>Start at a named port. Use the pipe section below or a saved section. Lengths follow the route centreline in metres.</p>
   <label>Assembly start<select value={from??""} onChange={e=>setOrigin(e.target.value)}>
    <option value="">Choose a port</option>
    {opened&&net.nodes.map(n=><option key={n.id} value={n.id}>{n.label} · {point(n.positionM)}</option>)}
   </select></label>
   {library.map(r=><div className="mf-grid" key={r.name}>
    <button onClick={()=>restore(r)}>Use {r.name}</button>
    <button onClick={()=>commit({...net,routeTemplates:library.filter(t=>t!==r)},"Remove route template")}>Remove {r.name}</button>
   </div>)}
   <label>Import route JSON<input type="file" accept=".json" onChange={async e=>{
    const f=e.target.files?.[0];e.target.value="";if(!f)return;
    try{const doc=JSON.parse(await f.text());if(doc.schema!=="cfdei-route/1")throw Error("Unknown route format");restore(doc.recipe);}
    catch(err){say(String(err));}
   }}/></label>
   <label>Assembly name<input value={name} onChange={e=>setName(e.target.value)}/></label>
   <label>Assembly source<input value={ref} onChange={e=>setRef(e.target.value)}/></label>
   <label>Route command<textarea aria-label="Route command" value={text} rows={3} onChange={e=>setText(e.target.value)} placeholder="+X 4 R:400 +Y 3"/></label>
   <details><summary>Command guide</summary>
    <p>Use +X, −X (type -X), +Y, -Y, +Z, -Z or =1:1:0 followed by lengths. Put R:radius_mm before a turn.</p>
    <p>For valves or flanges, place V:length:OD:kg:cx:cy:cz or F:length:OD:kg:cx:cy:cz between two lengths on the same axis. Dimensions and global CG offsets in mm. Include contents and lagging in kg.</p>
    <p>After a length use !A:station or !G:station:+Y:restGap:guideGap:stiffness. Station from installed start face in m, gaps in mm and stiffness in N/mm. Specify one per member. For tees and reducers use the commands below.</p>
    <p>Between two run lengths use B:runTakeout:branchTakeout:+Y:reachM:OD:wall:kg:cx:cy:cz or D:length:OD:wall:kg:cx:cy:cz. Branch direction must be perpendicular. Reach is in m from the tee centre. All remaining dimensions and global CG offsets are mm. OD and wall describe the outlet. D is concentric. Use one support per run member.</p>
   </details>
   {section&&<p>{held?"Saved":"Current"} · {section.npsLabel} Sch {section.schedule} · {section.outerDiameterMm} × {section.wallThicknessMm} mm · {section.fluidPhase} · {section.fluidVelocityMs} m/s · {section.operatingPressurePa} Pa</p>}
   {held&&<button onClick={()=>setHeld(undefined)}>Use current section and process</button>}
   {preview?.issue&&<p className="mf-alert">{preview.issue}</p>}
   {result&&<>
    <output className="mf-preview">{result.count} legs · end {point(result.point)} m</output>
    {result.positions.map((p,i)=><p key={i}>Support {i+1} · {point(p)} m</p>)}
    {result.issues.map((i,k)=><p key={k} className="mf-alert">{i.message}</p>)}
    <button onClick={save}>Save route template</button>
    <button onClick={()=>triggerTextDownload("route.json",JSON.stringify({schema:"cfdei-route/1",recipe:result.recipe},null,2),"application/json")}>Export route JSON</button>
    <button className="mf-primary" onClick={()=>{apply(result.net,result.id,"Place "+name);setOrigin("");say("");setText("");}}>Place assembly</button>
   </>}
   {error&&<p role="status">{error}</p>}
  </details>}
  {span&&<details><summary>Support at face station</summary>
   <p>Measure along the clear pipe from its start face. Use A for an anchor or G:+Y:restGap:guideGap:stiffness for a local pair (mm and N/mm).</p>
   <label>Support law<input value={law} onChange={e=>bind(e.target.value)}/></label>
   <label>Support reference<input value={source} onChange={e=>setSource(e.target.value)}/></label>
   <label>Face station · m<input type="number" step="any" value={station} onChange={e=>at(e.target.value)}/></label>
   {support?.issue&&<p className="mf-alert">{support.issue}</p>}
   {support?.data&&<button onClick={()=>apply(support.data.net,support.data.id,"Locate support")}>Place at {point(support.data.point)} m</button>}
  </details>}
  {motion&&start&&<details><summary>Move support on run</summary>
   <p>Current {+motion.station.toFixed(8)} m of {+motion.length.toFixed(8)} m from upstream face. Port ID and restraints stay attached.</p>
   <label>New station · m<input type="number" step="any" value={station} onChange={e=>at(e.target.value)}/></label>
   <button onClick={()=>{const r=attempt(()=>moveSupport(net,start,+station));if(r.data){commit(r.data,"Move support");at("");}say(r.issue??"");}}>Move support</button>
   {error&&<p className="mf-alert">{error}</p>}
  </details>}
 </>;
}
