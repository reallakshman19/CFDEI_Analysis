import {useState} from "react";
import {auditPriorColdEvidence,canonicalPriorEvidenceJson,type PriorEvidenceInventory} from "@g3d/core-contracts";
const digest=async(bytes:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
export function PipeStressPriorEvidencePanel(){
 const [source,setSource]=useState<File|null>(null),[receipt,setReceipt]=useState<File|null>(null),[result,setResult]=useState<PriorEvidenceInventory|null>(null),[message,setMessage]=useState(""),[confirmed,setConfirmed]=useState(false);
 const verify=async()=>{setResult(null);setConfirmed(false);setMessage("Checking original byte and canonical review digests…");try{if(!source||!receipt)throw Error("Select original CII and prior review JSON.");const raw=JSON.parse(await receipt.text());const canonical=canonicalPriorEvidenceJson(raw.input);const sourceHash=await digest(await source.arrayBuffer());const inputHash=await digest(new TextEncoder().encode(canonical).buffer);setResult(auditPriorColdEvidence(raw,sourceHash,inputHash));setMessage("Read-only reference inventory completed.");}catch(e){setMessage(String(e));}};
 const invalidate=()=>{setResult(null);setConfirmed(false);setMessage("");};
 return <details className="rounded border border-slate-600 p-2"><summary>Prior reviewed benchmark evidence · read-only reconciliation</summary>
  <p>Select the exact original CII and its earlier reviewed canonical input JSON. All bytes stay local. Hash matching establishes file correspondence, not independent authenticity or release approval. Does not replace or repair the current UXML drawing.</p>
  <label className="block">Original CII file <input aria-label="Prior benchmark original CII" type="file" accept=".cii" onChange={e=>{setSource(e.target.files?.[0]??null);invalidate();}}/></label>
  <label className="block">Prior reviewed canonical JSON <input aria-label="Prior benchmark canonical JSON" type="file" accept=".json" onChange={e=>{setReceipt(e.target.files?.[0]??null);invalidate();}}/></label>
  <button type="button" disabled={!source||!receipt} onClick={verify}>Verify prior benchmark evidence</button><p>{message}</p>
  {result&&<><p className={result.verifiedCustody?"text-sky-200":"text-amber-200"}>{result.verifiedCustody?"SOURCE DIGESTS MATCH · numerical benchmark HOLD":"SOURCE EVIDENCE HOLD"}</p>
   <p>{result.caseFormula??"Unknown formula"} · {result.nodeCount} nodes · {result.memberCount} members · {Object.entries(result.counts).map(([k,v])=>k+" "+v).join(" · ")} · {result.arcFormulation} arcs</p>
   <p>{result.anchors} anchors · {result.contacts} contacts ({result.idealContacts} ideal / {result.finiteContacts} finite) · {result.positiveFriction} positive friction · {result.bilinearLaws} bilinear laws · {result.rigidLinks} CNode links · {result.zeroMasks} zero masks</p>
   {!!result.issues.length&&<ul>{result.issues.map(x=><li className="text-amber-200" key={x}>{x}</li>)}</ul>}
   <p>Remaining exact benchmark capability gates:</p><ul>{result.capabilityHolds.map(x=><li className="text-amber-200" key={x}>{x}</li>)}</ul>
   <label className="block"><input type="checkbox" disabled={!result.verifiedCustody} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I recognize this as the prior reviewed cold reference, not a licensed operating-case report</label>
   {confirmed&&<p>Reviewed reference identity recorded for this session. No solve, source mutation or release authorized.</p>}
  </>}
 </details>;
}
