import {pairedGauge,seriesGauge} from "./pairedGauge";
import {recoverSolid} from "./hexRecovery";
import {weldDisclosure} from "./weldDisclosure";
import {useRef,useState} from "react";
import type {Tee} from "./toeDistance";
import {compareSigned,type FaceReference,type Recovery} from "./signedComparison";
import {triggerTextDownload} from "../eiReportExporter";

type Sample=ReturnType<typeof compareSigned>["samples"][number];
export function SignedComparisonPanel({level,inspect}:{level:Tee;inspect:(sample:Sample,frame:string)=>void}){
 const [opposite,filter]=useState(false);
 const [resolution,setResolution]=useState("1e-9");
 const ticket=useRef(0),[msg,say]=useState("");
 const [threshold,limit]=useState(""),[surface,restrict]=useState(false);
 const [method,select]=useState<Recovery>("reference");
 const [report,save]=useState<{solidReview?:ReturnType<typeof pairedGauge>["solidReview"]|ReturnType<typeof seriesGauge>["solidReview"];reference:FaceReference;result:ReturnType<typeof compareSigned>}>();
 async function read(file:File,other?:File,more?:File[]){
   const id=++ticket.current;save(undefined);say("");
   try{
     const raw=JSON.parse(await file.text());
     if(other){
       const pair=more?seriesGauge(level,[raw,...await Promise.all(more.map(async f=>JSON.parse(await f.text())))],method,resolution.trim()?Number(resolution):NaN):pairedGauge(level,raw,JSON.parse(await other.text()),method,resolution.trim()?Number(resolution):NaN);
       if(id===ticket.current)save(pair);
       return;
     }
     const reference=raw.format?recoverSolid(level,raw):raw;
     if(id===ticket.current)save({reference,result:compareSigned(level,reference,method)});
   }catch(e){if(id===ticket.current)say(String(e));}
 }
 const r=report?.result;
 const subset=r?.samples.filter(x=>(!opposite||x.opposite)&&(!threshold||Math.abs(x.ref)>Number(threshold))&&
   (!surface||x.location==="surface"||x.location==="shell"))??[];
 return <details>
  <summary>Compare signed cylinder stresses</summary>
  <p>Use both faces at 0.4t and 1t, eight angles per side. A is axial and T is outward normal × A. All signed components use MPa.</p>
  <label>Compare recovery<select aria-label="Compare recovery" value={method} onChange={e=>{
    const next=e.target.value as typeof method;
    ++ticket.current;select(next);
    if(report?.solidReview){save(undefined);say("Reload the pair for the selected recovery.");return;}
    if(report)try{save({...report,result:compareSigned(level,report.reference,next)});say("");}
    catch(error){say(String(error));save(undefined);}
  }}>
    <option value="ring">Branch ring · header patch</option>
    <option value="director">Director gradients · four edges</option>
    <option value="patch">Quadratic displacement patch</option>
    <option value="reference">Match reference weighting</option>
    <option value="corner">Approaching corner · cylinder axes</option>
    <option value="curved">Curved faces · equal corners</option>
  </select></label>
  <p>Load signed stresses or HEX20 displacement fields. The latter use the current pressure and moments with imported unit solutions. Check support conditions and mesh provenance before use.</p>
  <label>Signed reference JSON<input type="file" accept=".json" onChange={e=>{
    const f=e.target.files?.[0];if(f)void read(f);e.target.value="";
  }}/></label>
  <label>Zero resolution · MPa<input type="number" min="0" step="any" value={resolution} onChange={e=>{
    ++ticket.current;setResolution(e.target.value);if(report?.solidReview)save(undefined);
  }}/></label>
  <label>Two HEX20 fields (primary then check) or four by sector count<input type="file" aria-label="Paired solid fields" multiple accept=".json" onChange={e=>{
    const files=Array.from(e.target.files??[]);e.target.value="";
    if(files.length===2)void read(files[0],files[1]);
    else if(files.length===4)void read(files[0],files[1],files.slice(1));
    else{++ticket.current;save(undefined);say("Choose two or four displacement files.");}
  }}/></label>
  {report?.solidReview&&<section>
    <h4>Solid shear · MPa</h4>
    <p>Primary {report.solidReview.primaryMesh.slice(0,12)} · check {report.solidReview.checkMesh.slice(0,12)}</p>
    <p>{report.solidReview.rows.filter(r=>r.rawOpposite&&r.nearZero).length} sign differences below resolution on all fields. Raw values retained.</p>
    {method==="ring"&&<details><summary>Shell shear contributions · MPa</summary>
      <p>Translation on the middle surface, change from the curved face at fixed relative director, then director rotation. These signed terms sum to the original shell value.</p>
      {report.solidReview.rows.filter(r=>r.shellConflict&&r.terms).map(r=><p key={r.gauge}>{r.gauge} · {[r.terms!.translation,r.terms!.curvature,r.terms!.director].map(v=>v.toPrecision(5)).join(" + ")} = {r.shell.toPrecision(5)}</p>)}
    </details>}
    {"sectors" in report.solidReview&&<details><summary>Mesh history · {report.solidReview.sectors.join(" → ")} sectors</summary>
      <p>Finest first. Four signs must agree above resolution. The 5% comparison uses the two finest fields. Verify equal wall layering and boundary conditions.</p>
      {report.solidReview.rows.filter(r=>r.shellConflict).map(r=><p key={r.gauge}>{r.gauge} · {r.trend.values.map(v=>v.toPrecision(5)).join(" / ")} MPa · {r.trend.consistent?"same sign":"check signs"}</p>)}
    </details>}
    <p>Showing signed AT from the primary solid only where both signs agree and the difference is within 5% of the larger magnitude. Check both meshes and supports independently. Shell contours remain experimental.</p>
    <p>{report.solidReview.rows.filter(r=>r.shellConflict&&r.stable).length} shell reversals with consistent solid values</p>
    {report.solidReview.rows.filter(r=>r.shellConflict).map(r=><p key={r.gauge}>{r.gauge} · shell {r.shell.toPrecision(5)} · solid {r.solidMPa?.toPrecision(5)??"unresolved"} · check {r.second.toPrecision(5)}</p>)}
    <button onClick={()=>triggerTextDownload("solid-shear.json",JSON.stringify({deck:level.deck,...report.solidReview},null,2),"application/json")}>Export solid shear</button>
  </section>}
  {msg&&<p role="alert">{msg}</p>}
  {r&&report&&<>
    {r.directOpposite>0&&<p className="mf-alert">Unresolved signs on {r.directOpposite} exposed components. Filters affect only the list.</p>}
    {report.reference.method.startsWith("HEX20 displacement recovery")&&<p className="mf-note">Solid AT from displacement gradients · {report.reference.meshHash.slice(0,12)}. The 3D colours still show shell values.</p>}
    <p>{report.reference.method} · {report.reference.weight} reference weights · {r.recovery} recovery</p>
    <p>{r.within} / {r.samples.length} within 5% · {r.opposite} opposite signs · {r.zero} zero references without percentages</p>
    <p>{r.directWithin} / {r.exposed} exposed face components within 5% · {r.directOpposite} opposite</p>
    {r.buried>0&&<p className="mf-alert">{r.buried} buried face components excluded from the exposed count. Derived fields can include buried points.</p>}
    <label>Show |reference| above MPa<input type="number" min="0" step="any" value={threshold} onChange={e=>limit(e.target.value)}/></label>
    <label><input type="checkbox" checked={surface} onChange={e=>restrict(e.target.checked)}/>Exposed faces only</label>
    <label><input type="checkbox" checked={opposite} onChange={e=>filter(e.target.checked)}/>Opposite signs only</label>
    <p>{subset.length} shown · {subset.length? "Inspect a difference · Shell / comparison · MPa":"No matching components"}</p>
    <div style={{maxHeight:235,overflowY:"auto"}}>
    {subset.map(v=><button style={{width:"100%",height:"auto",textAlign:"left"}} key={[v.angle,v.offset,v.side,v.field,v.component].join("/")}
      onClick={()=>inspect(v,method==="reference"?(report.reference.weight==="equal"?"equal":"cylinder"):method)}>{v.side} {v.angle}° · {v.offset}t · {v.field} {v.component}<br/>
      {v.ui.toFixed(3)} / {v.ref.toFixed(3)} · Δ {v.delta.toFixed(3)} {v.location==="buried"?" · buried":""}{v.opposite?" · opposite":""}{v.mixed?" · mixed raw corners":""}</button>)}
    </div>
    <button onClick={()=>triggerTextDownload("signed-comparison.json",JSON.stringify({weldReview:weldDisclosure(level),deck:level.deck,...report}),"application/json")}>Export signed comparison</button>
  </>}
 </details>;
}
