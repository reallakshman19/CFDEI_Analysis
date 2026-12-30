import {useState} from "react";
import {parseMultiphaseBenchmarkReceipt,type MultiphaseView} from "./multiphaseBenchmarkReceipt";
const fmt=(x:number)=>Number(x.toPrecision(5)).toString();
export function MultiphaseBenchmarkReceiptPanel(){
 const [views,setViews]=useState<MultiphaseView[]>([]),[active,setActive]=useState(0),[name,setName]=useState(""),[error,setError]=useState("");
 const v=views[active],minX=v?.xMin??0,maxX=v?Math.max(...v.rows.map(r=>r.x),minX+1e-9):1,maxY=v?.yMax??1;
 const line=(key:"computed"|"reference")=>v?.rows.filter(r=>r[key]!==undefined).map(r=>`${24+292*(r.x-minX)/(maxX-minX)},${98-80*Math.max(0,Math.min(1,r[key]!/maxY))}`).join(" ")??"";
 return <details className="col-span-2 rounded border border-slate-700 p-2 space-y-2" aria-label="Imported multiphase benchmark receipt">
 <summary className="font-semibold">Benchmark results · import actual receipt</summary>
 <p>Read-only numerical comparison. Imported data are not authenticated and never establish physical approval, solver readiness or structural loads.</p>
 <label>Load solver comparison JSON<input aria-label="Import multiphase benchmark receipt" type="file" accept=".json,application/json" onChange={async e=>{const file=e.target.files?.[0];setViews([]);setActive(0);setError("");setName("");if(!file)return;try{if(file.size>4_000_000)throw Error("Receipt exceeds 4 MB review bound.");const parsed=parseMultiphaseBenchmarkReceipt(await file.text());if(!parsed.length)throw Error("No completed benchmark cases.");setViews(parsed);setName(file.name)}catch(e){setError(String(e))}}}/></label>
 {error&&<p role="alert">{error}</p>}
 {v&&<><p className="break-all text-slate-300">{name} · {views.length} imported cases</p>
 <label>Case<select aria-label="Imported benchmark case" value={active} onChange={e=>setActive(Number(e.target.value))}>{views.map((r,i)=><option key={i} value={i}>{r.name}</option>)}</select></label>
 <p>{v.method} · <strong className="text-amber-300">PHYSICAL QUALIFICATION HELD</strong></p><p className="break-words">Reported status: {v.status}. {v.note}</p>
 {v.rows.length>0?<><svg role="img" aria-label="Imported multiphase station comparison" viewBox="0 0 340 112" className="w-full max-h-36 bg-slate-950">
 <path d="M24 18V98H316" stroke="#64748b" fill="none"/><text x="3" y="21" fill="#cbd5e1" fontSize="9">{fmt(maxY)}</text><text x="3" y="98" fill="#cbd5e1" fontSize="9">0</text>
 <polyline points={line("computed")} stroke="#38bdf8" strokeWidth="2" fill="none"/><polyline points={line("reference")} stroke="#fbbf24" strokeWidth="2" strokeDasharray="4 3" fill="none"/>
 <text x="145" y="109" fill="#cbd5e1" fontSize="9">{v.axisLabel}</text></svg>
 <p><span className="text-sky-300">Computed</span> · <span className="text-amber-300">{v.referenceLegend??"Measured when comparable"}</span> · {v.quantityLabel}</p>
 <div className="max-h-48 overflow-y-auto">{v.rows.map(r=><div key={r.x} className="border-t border-slate-700 py-1 grid grid-cols-2 gap-1"><span>{v.axisLabel} {fmt(r.x)} · calculated {fmt(r.computed)}</span><span>{r.reference===undefined?r.note:`Measured ${fmt(r.reference)} · signed error ${fmt(r.errorPct!)}%${v.referenceLegend?" · "+r.note:""}`}</span></div>)}</div></>:<p>Actual comparison unavailable; no plotted result.</p>}</>}
 </details>;
}
