import {buildEiPrototypeCoverage,type PipingNetworkSpec} from "@g3d/core-contracts";
import {EI_PROTOTYPE_CONTROLS,type EiPrototypeTool} from "./eiPrototypeControlCatalog";
export function EiPrototypeCoveragePanel({network,onOpen}:{network:PipingNetworkSpec;onOpen?:(tool:EiPrototypeTool)=>void}){
 return <details className="rounded border border-slate-700 p-1.5"><summary className="font-semibold text-sky-200">EI mechanism coverage · prototype</summary>
  <section aria-label="EI mechanism coverage" className="max-h-72 overflow-y-auto space-y-1.5 text-[10px]">
   <p className="text-amber-200">Source inventory only. Configured records may be defaults or incomplete. No overall EI compliance or safety PASS; existing LOF covers only its screened subset. EI 2008 basis; 2026 edition not reconciled.</p>
   {buildEiPrototypeCoverage(network).map(r=>{const c=EI_PROTOTYPE_CONTROLS[r.mechanism];return <article key={r.mechanism} aria-label={r.label} className="rounded border border-slate-800 p-1.5">
    <strong>{r.label}</strong><div className="text-amber-200">{r.configuredRecords===null?"Separate source — not reconciled":r.configuredRecords===0?"Source inputs required":`${r.configuredRecords} configured record(s) — unqualified`}</div>
    <div>Screen: {r.screeningMethod}</div><div>Physics: {r.physicalMethod}</div>
    <div className="mt-1 text-sky-200">{c.id} · reference control</div><div>{c.method}</div><div>Independent reference: {c.reference}</div>{c.numerical&&<p className="text-sky-200">Bounded reference evidence (not this model): {c.numerical}</p>}<div className="text-amber-300">{c.limit}</div>
    {onOpen&&<div className="flex flex-wrap gap-1 mt-1"><button type="button" className="rounded bg-sky-800 p-1" onClick={()=>onOpen(c.tool)}>{c.button}</button>{c.additional?.map(a=><button key={a.tool} type="button" className="rounded bg-slate-700 p-1" onClick={()=>onOpen(a.tool)}>{a.button}</button>)}{c.reviewModel&&<button type="button" className="rounded bg-slate-700 p-1" onClick={()=>onOpen("review")}>Review current model</button>}</div>}
   </article>;})}</section></details>;
}
