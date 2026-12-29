import { useState } from "react";
import type { NonlinearPipeStressSpec, PipeStressCaseResult, PipeElementStressResult } from "@g3d/core-contracts";
import { triggerTextDownload } from "./eiReportExporter";

const fmt=(v:number)=>Number.isFinite(v)?v.toPrecision(6):"Not evaluated";
const quote=(v:string|number)=>'"'+String(v).replace(/"/g,'""')+'"';
export function PipeStressCaseTable({ spec, cases, stresses }: { spec:NonlinearPipeStressSpec; cases:PipeStressCaseResult[]; stresses:PipeElementStressResult[] }) {
  const [caseId,setCaseId]=useState("SUS");
  const [tab,setTab]=useState<"nodes"|"supports"|"members"|"rigid"|"links"|"junctions"|"stress">("nodes");
  const c=cases.find(x=>x.caseId===caseId)??cases[0];
  if(!c)return null;
  const node=(i:number)=>spec.reviewedSource?.nodeIds[i]??`N${i}`;
  const support=(i:number)=>spec.reviewedSource?.supportRecordIds[i]??`S${i}`;
  const columns=tab==="nodes"?["Node","UX (m)","UY (m)","UZ (m)","RX (rad)","RY (rad)","RZ (rad)"]:
    tab==="supports"?["Support","Node","Status","FX (N)","FY (N)","FZ (N)","MX (Nm)","MY (Nm)","MZ (Nm)"]:
    tab==="members"?["Member","End","FX (N)","FY (N)","FZ (N)","MX (Nm)","MY (Nm)","MZ (Nm)"]:
    tab==="rigid"?["Body","Action ON body · global","Node","FX (N)","FY (N)","FZ (N)","MX (Nm)","MY (Nm)","MZ (Nm)","Force residual","Moment residual"]:
    tab==="links"?["Kinematic link","Action ON node · global","Node","FX (N)","FY (N)","FZ (N)","MX (Nm)","MY (Nm)","MZ (Nm)"]:
    tab==="junctions"?["Junction","Source evidence","Relative UX (m)","UY (m)","UZ (m)","RX (rad)","RY (rad)","RZ (rad)","Local FX (N)","FY (N)","FZ (N)","MX (Nm)","MY (Nm)","MZ (Nm)","Energy (Nm)"]:
    spec.referenceCase?["Member","Source member","Source start station (m)","Source end station (m)","Mechanical reference stress (MPa)"]:["Member","SUS (MPa)","EXP (MPa)","OCC (MPa)","SUS ratio","EXP ratio","OCC ratio"];
  const rows:Array<Array<string|number>>=tab==="nodes"?c.nodeDofs.map((v,i)=>[node(i),...v]):
    tab==="supports"?c.supportReactions.map(q=>[support(q.supportIndex),node(q.nodeIndex),q.status,...q.forceN,...q.momentNm]):
    tab==="members"?c.memberEndForces.flatMap(q=>[[q.elementId,"I",...q.localEndForces.slice(0,6)],[q.elementId,"J",...q.localEndForces.slice(6)]]):
    tab==="rigid"?(c.rigidBodyPortLoads??[]).flatMap(b=>[[b.bodyId,"Start",node(b.startNode),...b.start.forceN,...b.start.momentNm,b.forceRelative,b.momentRelative],[b.bodyId,"End",node(b.endNode),...b.end.forceN,...b.end.momentNm,b.forceRelative,b.momentRelative],[b.bodyId,"Gravity about start",node(b.startNode),...b.gravity.forceN,...b.gravity.momentNm,b.forceRelative,b.momentRelative]]):
    tab==="links"?(c.kinematicLinkLoads??[]).flatMap(l=>[[l.id,"Start",node(l.startNode),...l.start.forceN,...l.start.momentNm],[l.id,"End",node(l.endNode),...l.end.forceN,...l.end.momentNm]]):
    tab==="junctions"?(c.junctionResults??[]).map(j=>[j.id,j.evidenceRef,...j.relativeLocalDof,...j.localWrench,j.energyNm]):
    spec.referenceCase?stresses.map(q=>{const c=spec.elements.find(e=>e.id===q.elementId)?.sourceChord;return[q.elementId,c?.sourceMemberId??q.elementId,c?.startStationM??"",c?.endStationM??"",q.susStressMpa];}):stresses.map(q=>[q.elementId,q.susStressMpa,q.expStressMpa??"Not evaluated",q.occStressMpa??"Not evaluated",q.susRatio??"Not evaluated",q.expRatio??"Not evaluated",q.occRatio??"Not evaluated"]);
  const download=()=>triggerTextDownload(`pipe-stress-${tab}-${c.caseId}.csv`,[["Case",...columns].map(quote).join(","),...rows.map(r=>[tab==="stress"&&!spec.referenceCase?"SUS/EXP/OCC":c.caseId,...r].map(quote).join(","))].join("\n"),"text/csv;charset=utf-8");
  return <details className="space-y-1 rounded border border-slate-700 p-2">
    <summary className="font-semibold text-sky-300">Accepted signed case results / CSV</summary>
    <div className="flex flex-wrap gap-2"><label>Case <select aria-label="Case" value={c.caseId} onChange={e=>setCaseId(e.target.value)}>{cases.map((q,i)=><option key={i} value={q.caseId}>{q.caseId}</option>)}</select></label>
      <label>Table <select aria-label="Table" value={tab} onChange={e=>setTab(e.target.value as typeof tab)}><option value="nodes">Node displacements</option><option value="supports">Support reactions on pipe</option><option value="members">Local member-end actions</option>{!!c.rigidBodyPortLoads?.length&&<option value="rigid">Rigid body port actions</option>}{!!c.kinematicLinkLoads?.length&&<option value="links">Kinematic-only CNode actions</option>}{!!c.junctionResults?.length&&<option value="junctions">Physical junction actions</option>}<option value="stress">{spec.referenceCase?"Mechanical reference stress":"Code-stress candidate ratios"}</option></select></label>
      <button type="button" onClick={download} className="rounded bg-sky-800 px-2">Export CSV</button>
    </div>
    <div className="text-[10px]">Global residual · F {c.equilibrium.forceRelative.toExponential(2)} · M {c.equilibrium.momentRelative.toExponential(2)}. Local end forces use element local frame; source IDs retained where reviewed.</div>
    <div className="max-h-48 overflow-auto"><table className="min-w-full text-left font-mono text-[10px]"><thead><tr>{columns.map(v=><th key={v} className="p-1">{v}</th>)}</tr></thead><tbody>{rows.slice(0,100).map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j} className="p-1">{typeof v==="number"?fmt(v):v}</td>)}</tr>)}</tbody></table></div>
    {rows.length>100&&<span>Showing first 100 rows. CSV contains all {rows.length} records.</span>}
  </details>;
}
