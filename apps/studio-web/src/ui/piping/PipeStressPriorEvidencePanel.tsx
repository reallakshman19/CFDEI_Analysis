import {useMemo,useRef,useState} from "react";
import {auditPriorColdEvidence,canonicalPriorEvidenceJson,verifyPriorColdSchedule,type PriorEvidenceInventory,type PriorColdScheduleReceipt,preparePriorColdProjection,buildPriorColdMechanicalSpec,type PriorColdMechanicalProjection} from "@g3d/core-contracts";
const digest=async(bytes:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
const digestText=(s:string)=>digest(new TextEncoder().encode(s).buffer);
export function PipeStressPriorEvidencePanel({onTransfer}:{onTransfer?:(projection:PriorColdMechanicalProjection,schedule:PriorColdScheduleReceipt)=>void}){
 const [source,setSource]=useState<File|null>(null),[receipt,setReceipt]=useState<File|null>(null),[result,setResult]=useState<PriorEvidenceInventory|null>(null),[message,setMessage]=useState(""),[confirmed,setConfirmed]=useState(false),[projection,setProjection]=useState<PriorColdMechanicalProjection|null>(null),[evidence,setEvidence]=useState<unknown>(null);
 const [readyToTransfer,setReadyToTransfer]=useState(false);
 const [externalSchedule,setExternalSchedule]=useState<File|null>(null),[peer,setPeer]=useState<File|null>(null),[schedule,setSchedule]=useState<PriorColdScheduleReceipt|null>(null),[scheduleMessage,setScheduleMessage]=useState("");
 const generation=useRef(0),scheduleGeneration=useRef(0);
 const verify=async()=>{const g=++generation.current;scheduleGeneration.current++;setResult(null);setProjection(null);setEvidence(null);setSchedule(null);setConfirmed(false);setReadyToTransfer(false);setMessage("Checking original byte and canonical review digests…");try{if(!source||!receipt)throw Error("Select original CII and prior review JSON.");const raw=JSON.parse(await receipt.text()),canonical=canonicalPriorEvidenceJson(raw.input),sourceHash=await digest(await source.arrayBuffer()),inputHash=await digestText(canonical);if(g!==generation.current)return;setResult(auditPriorColdEvidence(raw,sourceHash,inputHash));setEvidence(raw);setMessage("Read-only reference inventory completed.");}catch(e){if(g===generation.current)setMessage(String(e));}};
 const invalidate=()=>{generation.current++;scheduleGeneration.current++;setResult(null);setConfirmed(false);setReadyToTransfer(false);setMessage("");setEvidence(null);setProjection(null);setSchedule(null);setScheduleMessage("");};
 const preview=()=>{setProjection(null);setReadyToTransfer(false);try{if(!result||!confirmed)throw Error("Recognize the prior reviewed identity first.");setProjection(preparePriorColdProjection(evidence,result));setMessage("Read-only exact mechanical projection prepared. Original drawing untouched.");}catch(e){setMessage(String(e));}};
 const mechanicalInput=useMemo(()=>projection&&schedule?buildPriorColdMechanicalSpec(projection,schedule,"DOUBLE_DOUBLE_SPARSE_REFERENCE"):null,[projection,schedule]);
 const invalidateSchedule=()=>{scheduleGeneration.current++;setReadyToTransfer(false);setSchedule(null);setScheduleMessage("");};
 const checkSchedule=async()=>{const gen=++scheduleGeneration.current;setReadyToTransfer(false);setSchedule(null);setScheduleMessage("Checking exact paired prior case receipts…");try{if(!result||!confirmed||!peer)throw Error("Select matching peer receipt and recognize the original case.");const a=externalSchedule?JSON.parse(await externalSchedule.text()):undefined,b=JSON.parse(await peer.text());const s=await verifyPriorColdSchedule(evidence,a,b,result,digestText);if(gen===scheduleGeneration.current)setSchedule(s);if(gen===scheduleGeneration.current)setScheduleMessage("Prior accepted fractions and source identity reconciled.");}catch(e){if(gen===scheduleGeneration.current)setScheduleMessage(String(e));}};
 return <details className="rounded border border-slate-600 p-2"><summary>Prior reviewed benchmark evidence · read-only reconciliation</summary>
  <p>Select the exact original CII and its earlier reviewed canonical input JSON. All bytes stay local. Hash matching establishes file correspondence, not independent authenticity or release approval. Does not replace or repair the current UXML drawing.</p>
  <label className="block">Original CII file <input aria-label="Prior benchmark original CII" type="file" accept=".cii" onChange={e=>{setSource(e.target.files?.[0]??null);invalidate();}}/></label>
  <label className="block">Prior reviewed canonical JSON <input aria-label="Prior benchmark canonical JSON" type="file" accept=".json" onChange={e=>{setReceipt(e.target.files?.[0]??null);invalidate();}}/></label>
  <button type="button" disabled={!source||!receipt} onClick={verify}>Verify prior benchmark evidence</button><p>{message}</p>
  {result&&<><p className={result.verifiedCustody?"text-sky-200":"text-amber-200"}>{result.verifiedCustody?"SOURCE DIGESTS MATCH · numerical benchmark HOLD":"SOURCE EVIDENCE HOLD"}</p>
   <p>{result.caseFormula??"Unknown formula"} · {result.nodeCount} nodes · {result.memberCount} members · {Object.entries(result.counts).map(([k,v])=>k+" "+v).join(" · ")} · {result.arcFormulation} arcs</p>
   <p>{result.anchors} anchors · {result.contacts} contacts ({result.idealContacts} ideal / {result.finiteContacts} finite) · {result.positiveFriction} positive friction · {result.bilinearLaws} bilinear laws · {result.rigidLinks} CNode links · {result.zeroMasks} zero masks</p>
   {!!result.issues.length&&<ul>{result.issues.map(x=><li className="text-amber-200" key={x}>{x}</li>)}</ul>}
   <label className="block"><input type="checkbox" disabled={!result.verifiedCustody} checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setProjection(null);invalidateSchedule();}}/> I recognize this as the prior reviewed cold reference, not a licensed operating-case report</label>
   {confirmed&&<><p>Reviewed reference identity recorded for this session. No solve, source mutation or release authorized.</p>
    <button type="button" onClick={preview}>Preview prior mechanical projection</button>
    {projection&&<section aria-label="Prior mechanical projection" className="rounded border border-sky-700 p-2"><h4>Exact prior source projection · +Z mm → +Y m</h4>
     <p>{projection.sourceMembers} original physical members → {projection.nodesM.length} projected nodes · {projection.elements.length} elastic elements · {projection.rigidBodies.length} physical rigid bodies · {projection.arcChildren} bend chords · {projection.kinematicLinks.length} kinematic-only links</p>
     <p>Source projected mass {projection.massKg.toFixed(9)} kg; rigid bodies {projection.rigidMassKg.toFixed(9)} kg; {projection.supports.length} support laws/masks/anchors/hangers.</p>
     <p>Exact original E, ν and density retained. Thermal expansion and allowables are not supplied by this prior cold reference; they are not inferred from the library. No B31.3 code assessment.</p>
     {!!projection.warnings.length&&<details><summary>{projection.warnings.length} diagnostic material warnings</summary><ul className="max-h-32 overflow-auto">{projection.warnings.map(w=><li key={w}>{w}</li>)}</ul></details>}
     <details><summary>Exact source member identities ({projection.sourceMemberIds.length})</summary><ul className="max-h-32 overflow-auto">{projection.sourceMemberIds.map(id=><li key={id}>{id}</li>)}</ul></details>
    </section>}
    <details><summary>Review prior accepted case schedule (optional external receipt)</summary>
     <p>Use the external original source result if the canonical evidence only contains the baseline input. Select the identical paired result receipt. No source values or fractions are inferred.</p>
     <label className="block">External prior source result <input aria-label="Prior separate source result" type="file" accept=".json" onChange={e=>{setExternalSchedule(e.target.files?.[0]??null);invalidateSchedule();}}/></label>
     <label className="block">Paired prior result <input aria-label="Prior paired result" type="file" accept=".json" onChange={e=>{setPeer(e.target.files?.[0]??null);invalidateSchedule();}}/></label>
     <button type="button" disabled={!peer} onClick={checkSchedule}>Verify paired prior load schedule</button><p>{scheduleMessage}</p>
     {mechanicalInput&&<p role="status">Exact mechanical-only input ready: {Object.keys(mechanicalInput.mechanicalReferenceMaterialByElement??{}).length} source property sets; no alpha or code allowables supplied. Explicit Rust-only high precision reference available for review; no automatic solve.</p>}
     {mechanicalInput&&onTransfer&&<><label className="block"><input type="checkbox" aria-label="Accept exact high precision source reference" checked={readyToTransfer} onChange={e=>setReadyToTransfer(e.target.checked)}/> Accept this exact original cold mechanical projection and prior load schedule; no code assessment, no hidden repair or fallback.</label><button type="button" disabled={!readyToTransfer} onClick={()=>onTransfer(projection!,schedule!)}>Transfer prior high precision reference to solver</button></>}
     {schedule&&<p>{schedule.caseId} · {schedule.fractions.length} accepted prior fractions: {schedule.fractions.join(", ")} · {schedule.integrityBasis}</p>}
    </details>
   </>}
   <p>Remaining exact benchmark capability gates:</p><ul>{(projection?["Explicit high precision source transfer; no fabricated material allowables.","Industrial precision and original signed reaction, displacement, stress comparison not yet qualified."]:result.capabilityHolds).map(x=><li className="text-amber-200" key={x}>{x}</li>)}</ul>
  </>}
 </details>;
}
