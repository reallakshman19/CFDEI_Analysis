import type {PipingNetworkSpec as Net} from "@g3d/core-contracts";
import type {assembly} from "./assembly";
import type {pressureReceipt} from "./thrust";
import {vector} from "./LoadReview";
export function ReactionLedger({net,pick,data,receipt=data.pressure}:{net:Net;pick:(id:string)=>void;data:ReturnType<typeof assembly>;receipt?:ReturnType<typeof pressureReceipt>}){
 const {actions}=data;
 if(!receipt)return null;
 const caps=receipt.owners.filter(f=>f.location==="terminal");
 return <details open>
   <summary>Pressure ownership · {caps.length} terminals</summary>
   {caps.map(f=><button key={f.port} onClick={()=>pick(f.port)} title={f.port}>
      {net.nodes.find(n=>n.id===f.port)?.label??f.port} · {f.owner}<br/>{vector(f.forceN)} N
    </button>)}
   <p>Axial faces · {receipt.owners.length} · maximum nodal discrepancy {receipt.maxNodeErrorN.toExponential(2)} N</p>
   <p>Including external closures · {vector(receipt.closureN)} N · {vector(receipt.closureNm)} N m</p>
   {(receipt.nativePressure||receipt.maxNodeErrorN>1e-5)&&<p className="mf-alert">Review possible duplicated pressure.</p>}
   {actions&&<><strong>Mapped tee · {actions.caseRef}</strong>
     {actions.ports.map(p=><p key={p.id} title={p.id}>{net.nodes.find(n=>n.id===actions.tee)?.label} · {p.side===1?"+X":"−X"} · {net.segments.find(s=>s.id===p.span)?.label}<br/>{vector(p.forceN)} N · {vector(p.momentNm)} N m</p>)}
     <p>Rigid equivalent · {actions.errorN.toExponential(2)} N · {actions.errorNm.toExponential(2)} N m difference. No extra cap.</p></>}
 </details>;
}
