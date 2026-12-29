import type {NonlinearPipeStressSpec,PipeStressHistoryStep} from "@g3d/core-contracts";
import {triggerTextDownload} from "./eiReportExporter";
const q=(v:string|number)=>'"'+String(v).replace(/"/g,'""')+'"';
export function PipeStressExactContactHistory({spec,history}:{spec:NonlinearPipeStressSpec;history:PipeStressHistoryStep[]}){
 const rows=history.flatMap(h=>h.accepted?(h.exactContacts??[]).map(c=>({...c,caseId:h.caseId,fraction:h.fraction})):[]);
 if(!rows.length)return null;
 const columns=["Case","Fraction","Support","Node","Mode","Normal N","Tangent1 N","Tangent2 N","Limit N","Clearance m","Relative tangent1 m","Relative tangent2 m","Committed reference1 m","Committed reference2 m","Normal closure residual m","Coulomb residual N","Slip opposition residual N"];
 const max=(fn:(r:typeof rows[number])=>number)=>rows.reduce((a,r)=>Math.max(a,fn(r)),0);
 const name=(i:number)=>spec.reviewedSource?.supportRecordIds[i]??"S"+i;
 const csv=()=>triggerTextDownload("pipe-stress-exact-contact-history.csv",[columns.map(q).join(","),...rows.map(r=>[r.caseId,r.fraction,name(r.supportIndex),spec.reviewedSource?.nodeIds[r.nodeIndex]??"N"+r.nodeIndex,r.status,r.normalForceN,...r.frictionN,r.frictionLimitN,r.clearanceM,...r.relativeTangentM,...r.committedReferenceM,r.normalClosureResidualM,r.coulombResidualN,r.slipOppositionResidualN].map(q).join(","))].join("\n"),"text/csv;charset=utf-8");
 return <details className="rounded border border-slate-700 p-2"><summary>Accepted exact contact evidence · {rows.length} rows</summary><p>Max normal closure {max(r=>r.normalClosureResidualM).toExponential(2)} m · Coulomb {max(r=>r.coulombResidualN).toExponential(2)} N · slip opposition {max(r=>r.slipOppositionResidualN).toExponential(2)} N</p><button type="button" onClick={csv}>Export exact contact history CSV</button><div className="max-h-32 overflow-auto"><table className="w-full text-left"><thead><tr><th>Fraction</th><th>Support</th><th>Mode</th><th>Normal N</th><th>Friction N</th></tr></thead><tbody>{rows.slice(-100).map((r,i)=><tr key={i}><td>{r.fraction}</td><td>{name(r.supportIndex)}</td><td>{r.status}</td><td>{r.normalForceN.toPrecision(6)}</td><td>{Math.hypot(...r.frictionN).toPrecision(6)}</td></tr>)}</tbody></table></div>{rows.length>100&&<p>Last 100 rows shown; CSV includes every accepted contact row.</p>}</details>;
}
