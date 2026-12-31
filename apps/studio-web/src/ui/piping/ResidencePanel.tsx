import {useState} from "react";
import type {bindFlow} from "./installedDomain";
import type {Record3D} from "./phaseBalance";
import {residenceStudy} from "./residenceStudy";
import {triggerTextDownload} from "../eiReportExporter";

type Props={bound:ReturnType<typeof bindFlow>;source:Record3D;fine:Record3D;relative:boolean};
export function ResidencePanel({bound,source,fine,relative}:Props){
 const [count,set]=useState(""),[error,warn]=useState("");
 const [r,save]=useState<ReturnType<typeof residenceStudy>>();
 function audit(){
   try{save(residenceStudy(bound,source,fine,Number(count),relative));warn("");}
   catch(e){save(undefined);warn(String(e));}
 }
 return <details>
   <summary>Residence time and phase transport</summary>
   <label>Trailing residence times<input type="number" step="any" value={count}
     onChange={e=>{set(e.target.value);warn("");save(undefined);}}/></label>
   <button onClick={audit}>Check residence window</button>
   {error&&<p role="alert">{error}</p>}
   {r&&<>
     <p>{(1000*r.scale.volumeM3).toPrecision(5)} L ÷ {(1000*r.scale.flowM3s).toPrecision(5)} L/s = {r.scale.seconds.toPrecision(5)} s nominal residence</p>
     <p>{r.coverage.toPrecision(4)} residence times · {r.start.toPrecision(5)} to {r.end} s · {relative?"outlet-relative":"section"} pressure</p>
     {r.clipped&&<p className="mf-alert">Short history. Showing available post-ramp data only.</p>}
     {[r.coarse,r.refined].map((x,i)=><div key={i}>
       <strong>{i?"Fine":"Coarse"} · {x.steps} steps · {x.throughputs.toFixed(3)} volumes in</strong>
       <p>Liquid inventory Δ {(x.waterChangeM3*1e6).toPrecision(5)} mL</p>
       {x.transport?<p>Native mass residual {x.transport.massPct.toPrecision(4)}%<br/>
         Liquid in / out {(x.transport.liquidIn*1000).toPrecision(4)} / {(x.transport.liquidOut*1000).toPrecision(4)} L<br/>
         Gas in / out {(x.transport.gasIn*1000).toPrecision(4)} / {(x.transport.gasOut*1000).toPrecision(4)} L</p>:
         <p>Native phase split unavailable.</p>}
     </div>)}
     <p>{r.pressure.rows.filter(x=>!x.review).length} / 3 within 5% for step and drift · {r.review?"Review window or transport":"Within numerical limits"}</p>
     {r.pressure.rows.map(x=><p key={x.fromInletM}>{x.fromInletM.toFixed(4)} m · step {x.deltaPct?.toFixed(2)??"—"}% · drift {x.coarseDriftPct?.toFixed(2)??"—"} / {x.fineDriftPct?.toFixed(2)??"—"}%</p>)}
     {r.persistence?<details open>
       <summary>Previous equal window · {r.persistence.filter(x=>x.stable).length} / 3 sustained</summary>
       <p>{r.priorStart?.toPrecision(5)} to {r.start.toPrecision(5)} s. Both windows must meet 5% for step, drift and change between means.</p>
       {r.persistence.map(x=><p key={x.fromInletM} className={x.stable?"":"mf-alert"}>
         {x.fromInletM.toFixed(4)} m · shift {x.coarseShiftPct?.toFixed(2)??"—"} / {x.fineShiftPct?.toFixed(2)??"—"}% · {x.stable?"Sustained":"Review"}
       </p>)}
     </details>:<p>Insufficient history for two complete windows after the inlet ramp.</p>}
     <p>{r.basis}</p>
     <button onClick={()=>triggerTextDownload("residence.json",JSON.stringify({bound,result:r}),"application/json")}>Export residence window</button>
   </>}
 </details>;
}
