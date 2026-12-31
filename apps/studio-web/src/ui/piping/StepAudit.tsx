import {ResidencePanel} from "./ResidencePanel";
import {ControlStudy} from "./ControlStudy";
import {useRef,useState} from "react";
import type {Record3D} from "./phaseBalance";
import type {bindFlow} from "./installedDomain";
import {compareSteps} from "./pressurePair";
import {triggerTextDownload} from "../eiReportExporter";

export function StepAudit({bound,source}:{bound:ReturnType<typeof bindFlow>;source:Record3D}){
 const [relative,reference]=useState(false);
 const ticket=useRef(0),[start,set]=useState(""),[msg,say]=useState("");
 const [report,save]=useState<{comparison:ReturnType<typeof compareSteps>;fine:Record3D}>();
 const read=async(file:File)=>{
   const id=++ticket.current;save(undefined);say("");
   try{
     const fine=JSON.parse(await file.text());
     if(ticket.current!==id)return;
     save({comparison:compareSteps(bound,source,fine,start.trim()?Number(start):NaN,relative),fine});
   }catch(e){if(ticket.current===id)say(String(e));}
 };
 const r=report?.comparison,fmt=(x:number|null)=>x==null?"undefined":x.toFixed(2);
 return <details>
  <summary>Pressure stability · three sections</summary>
  <label>Window start · s<input type="number" step="any" value={start} onChange={e=>{
    ticket.current++;save(undefined);say("");set(e.target.value);
  }}/></label>
  <label><input type="checkbox" checked={relative} onChange={e=>{
    ticket.current++;save(undefined);say("");reference(e.target.checked);
  }}/>Subtract outlet pressure at each step</label>
  <label>Smaller step JSON<input type="file" accept=".json" onChange={e=>{
    const file=e.target.files?.[0];if(file)void read(file);e.target.value="";
  }}/></label>
  <p role="status">{msg}</p>
  {r&&report&&<>
    <strong>{r.review?"Review transient or mass changes":"Within the selected numerical limits"}</strong>
    <p>{r.basis}</p>
    {(!r.coarse.transport||!r.refined.transport)&&<p>Native mass flux unavailable. Boundary estimate only.</p>}
    <p>Peak absolute magnitude of inlet reading · {r.peakAbsPa.map(fmt).join(" / ")} Pa</p>
    {r.rows.map(x=><p key={x.fromInletM}>{x.review?"⚠ ":""}{x.fromInletM.toFixed(4)} m · {fmt(x.firstPa)} → {fmt(x.secondPa)} Pa<br/>
      Step Δ {fmt(x.deltaPct)}% · drift {fmt(x.coarseDriftPct)} / {fmt(x.fineDriftPct)}%</p>)}
    <button onClick={()=>triggerTextDownload("step-review.json",JSON.stringify({bound,source,...report}),"application/json")}>Export pressure comparison</button>
    <ResidencePanel key={report.fine.digest} bound={bound} source={source} fine={report.fine} relative={relative}/>
    <ControlStudy key={report.fine.digest} bound={bound} source={source} fine={report.fine} start={r.start} relative={relative}/>
  </>}
 </details>;
}
