import {useMemo,useState,useRef} from "react";
import {triggerTextDownload} from "../eiReportExporter";
import {workAudit,heading,momentHeading,probeRecovery} from "./transferChecks";

function read<T>(f:()=>T){try{return {data:f()};}catch(e){return {issue:String(e)};}}
const fmt=(x:number)=>Number(x.toPrecision(7));
const pct=(x:number|null)=>x===null?"Unassessed · negligible work":fmt(x*100)+"%";
export function TransferCheck({work}:{work:boolean}){
 const [clock,timing]=useState("");
 const [raw,set]=useState(""),[requested,coords]=useState(""),[units,unit]=useState(""),[density,rho]=useState("");
 const [name,source]=useState(""),[error,warn]=useState("");
 const version=useRef(0);
 const result=useMemo(()=>!raw?undefined:read(()=>work?workAudit(raw):probeRecovery(raw,requested,units,density)),[work,raw,requested,units,density]);
 const data=result?.data;
 return <section>
  <h3>{work?"Interface work":"Pressure histories"}</h3>
  {work?<><p>Use simultaneous CFD and FEA samples, one row per point. Index accepted frames from 0. Express both forces acting on the structure in the same global axes. IDs must persist within each side.</p>
   <p className="mf-note">{heading}</p>
   <details><summary>Include moment work</summary>
    <p>Use small global rotations in radians, with moments about the same point as each translation. Include the offset once. For a source with motion already at the force application point, enter zero couples.</p>
    <p className="mf-note">{momentHeading}</p>
    <p>Add ½(M₀ + M₁) · (θ₁ − θ₀) in every interval.</p>
   </details>
   <p>Each increment sums ½(F₀ + F₁) · (x₁ − x₀). Compare absolute window differences against the larger sum of absolute increments. This checks transfer only.</p></>:<>
   <p>Load a scalar OpenFOAM probe file with its original header. Keep pressure basis and patch identity in the source. Reduced pressure stays reduced.</p>
   <label>Sample axis<select value={clock} onChange={e=>timing(e.target.value)}><option value="">Unverified</option><option>Time (s)</option><option>Steady iteration</option></select></label>
   <label>File pressure units<select value={units} onChange={e=>unit(e.target.value)}><option value="">Choose basis</option><option>Pa</option><option>m²/s²</option></select></label>
   {units==="m²/s²"&&<label>Constant density · kg/m³<input type="number" step="any" value={density} onChange={e=>rho(e.target.value)}/></label>}
   <label>Requested XYZ · m, one per line<textarea aria-label="Requested XYZ · m, one per line" rows={3} value={requested} onChange={e=>coords(e.target.value)}/></label>
  </>}
  <label>Load {work?"work CSV":"pressure history"}<input type="file" onChange={async e=>{
   const f=e.target.files?.[0];e.target.value="";if(!f)return;
   const ticket=++version.current;set("");source(f.name);warn("");
   try{const text=await f.text();if(version.current===ticket)set(text);}
   catch(err){if(version.current===ticket)warn(String(err));}
  }}/></label>
  <label>Source reference<input value={name} onChange={e=>source(e.target.value)}/></label>
  <label>{work?"Paired work rows":"Probe data"}<textarea aria-label={work?"Paired work rows":"Probe data"} rows={5} spellCheck={false} value={raw} onChange={e=>{version.current++;warn("");set(e.target.value);}}/></label>
  {(error||result?.issue)&&<p role="alert" className="mf-alert">{error||result?.issue}</p>}
  {data&&("windows" in data?<><p className="mf-note">{data.windows.length} windows · {data.reversals} sign reversals</p>
    {data.rotational?<p>Rotational work included · CFD {fmt(data.cfdRotationJ)} J · FEA {fmt(data.feaRotationJ)} J</p>:<p>Translation only</p>}
    <p>CFD {fmt(data.cfdJ)} J · FEA {fmt(data.feaJ)} J</p>
    <p>Absolute discrepancy {fmt(data.discrepancyJ)} J · scale {fmt(data.scaleJ)} J</p>
    <p className={data.reversals||data.relative===null||data.relative>.05?"mf-alert":"mf-note"}>Paired error {pct(data.relative)} · peak {pct(data.peakRelative)}</p>
    <details><summary>Largest window discrepancies</summary>
      {data.windows.slice().sort((a,b)=>b.differenceJ-a.differenceJ).slice(0,12).map(r=><p key={r.startS}>{r.startS}–{r.endS} s · CFD {fmt(r.cfdJ)} J · FEA {fmt(r.feaJ)} J {r.opposite?"· opposite signs":""}</p>)}
    </details></>:<>
    <p className="mf-note">{data.channels.length} channels · {data.history.length} samples · {data.identity} · {clock||"sample axis unverified"}</p>
    {data.identity!=="matched"&&<p className="mf-alert">Requested positions unverified. Supply the original XYZ list for a spatial check.</p>}
    {data.channels.map(v=><div key={v.id}><strong>Probe {v.id} · {v.positionM?.join(", ")??"no coordinates"}</strong>
     <p>Mean {fmt(v.meanPa)} Pa · fluctuating RMS {fmt(v.rmsFluctuationPa)} Pa<br/>{fmt(v.minPa)} to {fmt(v.maxPa)} Pa</p></div>)}
  </>)}
  {raw&&<button onClick={()=>triggerTextDownload(work?"interface-work.json":"pressure-probes.json",
    JSON.stringify({source:name,raw,requested,units,density,clock,data,issue:result?.issue},null,2),"application/json")}>Export input and review</button>}
 </section>;
}
