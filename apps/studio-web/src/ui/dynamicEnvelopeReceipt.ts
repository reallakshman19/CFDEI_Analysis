import type { AcousticNetworkSpec, AcousticNetworkResult, SurgeNetworkSpec, SurgeNetworkResult } from "@g3d/core-contracts";

/** Raw, non-structural screening result. No invented geometry, load mapping or approval. */
export function buildDynamicEnvelopeReceipt(kind:"acoustic"|"surge",input:AcousticNetworkSpec|SurgeNetworkSpec,result:AcousticNetworkResult|SurgeNetworkResult,runtime:"TypeScript"|"Rust WASM") {
 return { schema:"g3d/dynamic-envelope-v1", kind, runtime, method:kind==="acoustic"?"Reduced-order complex acoustic network":"Reduced-order hydraulic MOC",
  disposition:"HOLD_STRUCTURAL_TRANSFER", limitations:kind==="acoustic"?"Independent peak frequencies; phase-resolved simultaneous structural loads not established.":"Independent peak times; simultaneous structural loads not established.",
  input:structuredClone(input),result:structuredClone(result) } as const;
}
export function downloadDynamicEnvelope(kind:"acoustic"|"surge",input:AcousticNetworkSpec|SurgeNetworkSpec,result:AcousticNetworkResult|SurgeNetworkResult,runtime:"TypeScript"|"Rust WASM") {
 const receipt=buildDynamicEnvelopeReceipt(kind,input,result,runtime);
 const url=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)+"\n"],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download=`${kind}-screening-envelope.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
