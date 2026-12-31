import {useState} from "react";
import type {PipingNetworkSpec as Net} from "@g3d/core-contracts";
import {triggerTextDownload} from "../eiReportExporter";
import {dimensionSchedule,restoreSupports,supportFile} from "./installationSchedule";
type Props={net:Net;commit:(net:Net,label:string)=>void};
export function Dimensions({net,commit}:Props){
 const [text,set]=useState(""),[ref,source]=useState(""),[msg,say]=useState("");
 return <details>
  <summary>Dimension multiple fittings</summary>
  <p>Paste comma or tab separated rows. Enter port label, fitting kind, size in mm and optional final column. Each row replaces the dimensions at that port.</p>
  <p>Tee · run, branch. Flange or valve · length, body OD. Reducer · length, flat side (±X, ±Y, ±Z or center). Elbow · radius only.</p>
  <label>Fitting rows<textarea rows={6} value={text} onChange={e=>set(e.target.value)} placeholder="N-2,tee,run,branch"/></label>
  <label>Schedule reference<input value={ref} onChange={e=>source(e.target.value)}/></label>
  <button onClick={()=>{
    try{
      const {next,count,issues}=dimensionSchedule(net,text,ref);
      commit(next,"Dimension fittings");say(count+" fittings updated. "+issues.map(i=>i.message).join(" "));
    }catch(e){say(String(e));}
  }}>Apply fitting schedule</button>
  <p role="status">{msg}</p>
 </details>;
}
export function Supports({net,commit,revision}:Props&{revision:number}){
 const [raw,set]=useState(""),[msg,say]=useState("");
 let preview,issue;
 if(raw)try{preview=restoreSupports(net,raw);}catch(e){issue=String(e);}
 return <details>
  <summary>Support interchange</summary>
  <p>Native support JSON · stored project inputs only. Replaces records at matching ports and updates listed assembly laws. Store current analysis inputs first.</p>
  <p>Centreline UXML cannot carry this schedule in full. Keep the JSON with the native project for support IDs, paired hosts, local axes, gaps, spring rates, friction and tangential stiffness.</p>
  <button onClick={()=>triggerTextDownload("supports.json",JSON.stringify(supportFile(net,revision),null,2),"application/json")}>Export support schedule</button>
  <label>Support JSON<input type="file" accept=".json" onChange={async e=>{
    const f=e.currentTarget.files?.[0];e.currentTarget.value="";set("");say("");
    if(f)try{set(await f.text());}catch(err){say(String(err));}
  }}/></label>
  {preview&&<><p>Source r{preview.revision} · {preview.count} restraints · {preview.warnings.join(", ")}</p>
    <button onClick={()=>{commit(preview.next,"Restore support schedule");set("");say("Restored "+preview.count+" restraints");}}>Apply support schedule</button></>}
  <p role="status">{issue||msg}</p>
 </details>;
}
