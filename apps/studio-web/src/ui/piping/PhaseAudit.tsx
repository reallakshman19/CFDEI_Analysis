import {StepAudit} from "./StepAudit";
import {useRef,useState} from "react";
import {auditPhase,type Record3D} from "./phaseBalance";
import type {bindFlow} from "./installedDomain";
import {triggerTextDownload} from "../eiReportExporter";

export function PhaseAudit({binding}:{binding:()=>ReturnType<typeof bindFlow>}){
 const [report,save]=useState<{data:Record3D;result:ReturnType<typeof auditPhase>}>(),[msg,say]=useState("");
 const ticket=useRef(0);
 const read=async(file:File)=>{
   const id=++ticket.current;save(undefined);say("");
   try{
     const data=JSON.parse(await file.text()),b=binding(),result=auditPhase(b,data);
     await (await import("../../app/installedFoam")).compareMesh(b.spec,data.meshDigest);
     if(id===ticket.current)save({data,result});
   }catch(e){if(id===ticket.current)say(String(e));}
 };
 const r=report?.result;
 return <details>
   <summary>Phase mass and boundary pressure</summary>
   <p>Run the exported case and use scripts/read-installed-flow.py in its directory with log.solve. Supply every step including liquid inventory. Check source digests separately.</p>
   <label>Boundary series JSON<input type="file" accept=".json" onChange={e=>{
     const f=e.target.files?.[0];if(f)void read(f);e.target.value="";
   }}/></label>
   <p role="status">{msg}</p>
   {r&&report&&<>
     <strong>{r.review?"Review deviations":"Within 1% on reported boundary estimates"}</strong>
     <p>Peak step {r.peakStepS.toPrecision(6)} s · requested {r.requestedStepS} s
       {r.peakStepS>r.requestedStepS*(1+1e-9)&&" · ⚠ solver exceeded requested interval"}</p>
     <p>Total residual {r.massPct.toFixed(4)}% · inlet vs circle {r.inletPct.toFixed(4)}% · water {r.liquidPct.toFixed(4)}% {r.gasPct!=null&&" · gas "+r.gasPct.toFixed(4)+"%"}</p>
     <p>{r.transport?"Native rhoPhi residual "+r.transport.massPct.toFixed(5)+"%, outlet minus estimate "+r.transport.outVsBoundaryKg.toPrecision(5)+" kg":"Native rhoPhi unavailable. Boundary estimate only."}</p>
     {report.data.spec.pressurePlanesM&&<StepAudit key={report.data.digest} bound={binding()} source={report.data}/>}
     <p>Net after storage · water {r.water.netKg.toPrecision(5)} kg · light phase {r.light.netKg.toPrecision(5)} kg</p>
     <p>{report.data.rows.length} samples · {r.basis} · {r.method}</p>
     <button onClick={()=>triggerTextDownload("phase.json",JSON.stringify({...binding(),...report}),"application/json")}>Export mass and pressures</button>
   </>}
 </details>;
}
