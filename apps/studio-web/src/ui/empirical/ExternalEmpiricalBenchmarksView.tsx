import { useRef, useState } from "react";
import { parseExternalEmpiricalPack, runExternalEmpiricalPack, type EmpiricalCalculatorPort, type ExternalBenchmarkCase, type ExternalBenchmarkPack, type ExternalBenchmarkReport } from "@g3d/core-contracts";

export interface LoadedExternalPack { pack:ExternalBenchmarkPack; sha256:string }
interface Props {
  engine?:EmpiricalCalculatorPort;
  loaded:LoadedExternalPack|null;
  report:ExternalBenchmarkReport|null;
  onLoaded:(pack:LoadedExternalPack|null)=>void;
  onReport:(report:ExternalBenchmarkReport|null)=>void;
  onLoadCase:(c:ExternalBenchmarkCase)=>void;
}
function saveReceipt(loaded:LoadedExternalPack,report:ExternalBenchmarkReport) {
  const url=URL.createObjectURL(new Blob([JSON.stringify({schema:"cfdei-empirical-benchmark-receipt/1",pack:loaded.pack,report},null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="empirical-external-benchmark-receipt.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function ExternalEmpiricalBenchmarksView({engine,loaded,report,onLoaded,onReport,onLoadCase}:Props) {
  const file=useRef<HTMLInputElement|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [loading,setLoading]=useState(false);
  const read=async(f:File)=>{
    setLoading(true);setError(null);
    try{
      if(f.size>1024*1024)throw new Error("Benchmark pack exceeds 1 MiB.");
      const bytes=await f.arrayBuffer();
      const pack=parseExternalEmpiricalPack(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
      if(!globalThis.crypto?.subtle)throw new Error("Secure context required to verify benchmark pack identity.");
      const sha256=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(x=>x.toString(16).padStart(2,"0")).join("");
      onLoaded({pack,sha256});onReport(null);
    }catch(err){setError(err instanceof Error?err.message:String(err));}
    finally{setLoading(false);}
  };
  return <section className="mt-4 rounded border border-slate-700 bg-slate-900/50 p-3 text-[11px]" aria-label="External empirical benchmark pack">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold text-sky-300">External benchmark pack</h3>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className="rounded bg-sky-800 px-2 py-1 text-white" disabled={loading} onClick={()=>file.current?.click()}>Load benchmark pack</button>
        {loaded&&<button type="button" className="rounded bg-violet-700 px-2 py-1 text-white" disabled={!engine} onClick={()=>onReport(runExternalEmpiricalPack(loaded.pack,loaded.sha256,engine))}>Run imported pack</button>}
        {loaded&&report&&<button type="button" className="rounded bg-slate-800 px-2 py-1 text-sky-200" onClick={()=>saveReceipt(loaded,report)}>Export benchmark receipt</button>}
        {loaded&&<button type="button" className="rounded bg-slate-800 px-2 py-1" onClick={()=>{onLoaded(null);onReport(null);setError(null);}}>Clear pack</button>}
      </div>
    </div>
    <p className="mt-1 text-slate-400">Local source files and independent expectations are evaluated separately from frozen fixtures. Reference, diagnostic and held cases are never combined into one pass count.</p>
    <input ref={file} type="file" accept=".json,application/json" className="hidden" onChange={event=>{const f=event.currentTarget.files?.[0];if(f)void read(f);event.currentTarget.value="";}}/>
    {error&&<div role="alert" className="mt-2 rounded border border-rose-700 p-2 text-rose-300">{error}</div>}
    {loaded&&<div className="mt-2">
      <div className="font-semibold text-white">{loaded.pack.title} · {loaded.pack.cases.length} cases</div>
      <div className="font-mono text-[10px] break-all text-slate-400">SHA-256 {loaded.sha256}</div>
      {report&&<div className="mt-1 flex flex-wrap gap-x-3 text-slate-200" data-testid="external-benchmark-summary"><span>Reference passes: {report.passedReference}</span><span>Diagnostic passes: {report.passedDiagnostic}</span><span>Failed: {report.failed}</span><span>Held: {report.held}</span><span>Not run: {report.notRun}</span></div>}
      <div className="mt-2 max-h-[32rem] overflow-y-auto">
        {loaded.pack.cases.map(c=>{
          const row=report?.cases.find(r=>r.caseId===c.id);
          return <details key={c.id} className="mb-1 rounded border border-slate-800 bg-slate-950/60 p-2">
            <summary className="cursor-pointer"><span className="text-slate-100">{c.id} · {c.label}</span><span className="ml-2 rounded bg-slate-800 px-1 text-slate-300">{c.basis.toUpperCase()}</span><span className="ml-2 font-semibold text-sky-300">{row?.status??"NOT_RUN"}</span></summary>
            <p className="mt-1 text-slate-400">{c.methodId} · {c.source} · {c.locator}</p>
            <p className="text-amber-300">{c.basisNote}</p>
            {row&&<><p className="text-slate-400">{row.reason} Domain: {row.domainStatus}</p><div className="overflow-x-auto"><table className="mt-1 w-full text-left text-[10px]"><thead><tr className="text-slate-400"><th>Quantity</th><th>Expected</th><th>Actual</th><th>Abs. error</th><th>Relative %</th><th>Metric</th></tr></thead><tbody>{row.metrics.map(m=><tr key={m.key}><td>{m.key}</td><td>{String(m.expected)}</td><td>{m.present?String(m.actual):"Unavailable"}</td><td>{m.absoluteError?.toPrecision(5)??"–"}</td><td>{m.relativeErrorPct?.toFixed(3)??"–"}</td><td className={m.matched?"text-emerald-400":"text-amber-300"}>{m.matched?"MATCH":"DIFF"}</td></tr>)}</tbody></table></div></>}
            <button type="button" className="mt-2 rounded bg-slate-800 px-2 py-1 text-sky-200" onClick={()=>onLoadCase(c)}>Load inputs: {c.id}</button>
          </details>;
        })}
      </div>
    </div>}
  </section>;
}
