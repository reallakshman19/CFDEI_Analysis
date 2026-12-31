import {useState} from "react";
import {createAcceptedPipeReferenceReceipt,type NonlinearPipeStressSpec,type NonlinearPipeStressResult} from "@g3d/core-contracts";
import {triggerTextDownload} from "./eiReportExporter";
export function PipeStressReferenceReceipt({spec,result}:{spec:NonlinearPipeStressSpec;result:NonlinearPipeStressResult}){
 const [error,setError]=useState("");
 const save=async()=>{setError("");try{const receipt=await createAcceptedPipeReferenceReceipt(spec,result,async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,"0")).join(""));triggerTextDownload("pipe-stress-accepted-reference.json",JSON.stringify(receipt,null,2),"application/json");}catch(e){setError(String(e));}};
 return <div><button type="button" onClick={save} className="rounded bg-sky-800 px-2 py-1">Export accepted reference JSON (local)</button><p className="text-[10px]">Exact reviewed source input, signed results, accepted increments and SHA-256; not an engineering release.</p>{error&&<p role="alert">{error}</p>}</div>;
}
