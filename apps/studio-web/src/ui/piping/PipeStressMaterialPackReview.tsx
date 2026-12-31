import {useEffect,useMemo,useState} from "react";
import {B313_PACK_SHA256,matchColdMaterial,validateB313MaterialPack,type B313MaterialPack,type ReviewedMaterialReceipt,type PipingNetworkSpec} from "@g3d/core-contracts";
type Props={network:PipingNetworkSpec;rigidIds:Set<string>;enabled:boolean;staged:number;onStage:(rows:Record<string,ReviewedMaterialReceipt>)=>void;onClear:()=>void;};
export function PipeStressMaterialPackReview({network,rigidIds,enabled,staged,onStage,onClear}:Props){
 const [pack,setPack]=useState<B313MaterialPack|null>(null),[code,setCode]=useState(""),[temperature,setTemperature]=useState(""),[status,setStatus]=useState(""),[reviewed,setReviewed]=useState(false);
 useEffect(()=>{setCode("");setTemperature("");setReviewed(false);},[network.id]);
 const sourceRows=useMemo(()=>network.segments.filter(s=>!rigidIds.has(s.id)).map(s=>({id:s.id,label:s.label,e:network.structuralSource?.operatingEvidence[s.sourceBinding?.componentId??""]})),[network,rigidIds]);
 if(!network.structuralSource||!sourceRows.some(r=>r.e?.materialNumber!==undefined||r.e?.materialId))return null;
 const temp=temperature.trim()?Number(temperature):NaN,rows=pack&&code==="3"&&Number.isFinite(temp)?sourceRows.map(r=>({...r,match:matchColdMaterial(pack,{number:r.e?.materialNumber,name:r.e?.materialId},temp)})):[];
 const matches=rows.filter(r=>!("reason" in r.match)),held=rows.length-matches.length;
 const loadPack=async()=>{setStatus("Loading source material shard…");try{const response=await fetch(new URL("materials/b313-code-3.json",document.baseURI));if(!response.ok)throw Error("Source material shard unavailable.");const bytes=await response.arrayBuffer();if(!crypto?.subtle)throw Error("Secure source hash verification unavailable.");const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");if(hash!==B313_PACK_SHA256)throw Error("Source material hash mismatch.");setPack(validateB313MaterialPack(JSON.parse(new TextDecoder().decode(bytes))));setStatus("Exact source shard verified (201 records).");}catch(e){setPack(null);setStatus(String(e));}};
 return <details className="rounded border border-slate-600 p-2"><summary>Source material library · explicit cold reference</summary>
  <p>Authorized derived B31.3 numeric code 3 library; exact original number/name, reference values only. No grade substitution, extrapolation, operating-temperature allowables or code edition qualification. Select a named cold W/W+H reference first.</p>
  <label>Source material code <select aria-label="Source material code" value={code} onChange={e=>{setCode(e.target.value);setReviewed(false);}}><option value="">Select explicitly</option><option value="3">3 · B31.3 source library</option></select></label>
  <label className="block">Reviewed cold reference temperature (°C)<input aria-label="Cold material reference temperature" type="number" step="any" value={temperature} onChange={e=>{setTemperature(e.target.value);setReviewed(false);}} className="bg-slate-950 border border-slate-600 p-1"/></label>
  {!pack&&<button type="button" onClick={loadPack}>Load and verify source library</button>} <span>{status}</span>
  {rows.length>0&&<><p>Preview {matches.length}/{rows.length} exact material matches; {held} held.</p><div className="max-h-44 overflow-auto">{rows.map(r=><div key={r.id}>{r.label} · {r.e?.materialNumber??r.e?.materialId??"missing"} → {"reason" in r.match?<span className="text-amber-200">{r.match.reason}</span>:<span>{r.match.receipt.name} · E {(r.match.properties.youngsModulusPa/1e9).toFixed(3)} GPa · ρ {r.match.properties.metalDensityKgM3} kg/m³ · Sc {(r.match.properties.allowableScPa/1e6).toFixed(3)} MPa</span>}</div>)}</div>
   <label className="block"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> Explicitly review source code 3 and this cold reference temperature; source code edition not asserted</label>
   <button type="button" disabled={!enabled||!reviewed||!matches.length} onClick={()=>onStage(Object.fromEntries(matches.flatMap(r=>"reason" in r.match?[]:[[r.id,r.match.receipt]])))}>Stage matched cold material rows</button>
  </>}
  {staged>0&&<p>{staged} source material receipts staged. <button type="button" onClick={()=>{onClear();setReviewed(false);}}>Clear library staging</button></p>}
 </details>;
}
