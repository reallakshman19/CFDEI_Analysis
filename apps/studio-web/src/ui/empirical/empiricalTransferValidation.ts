import type {EmpiricalFieldMap,EmpiricalWorkspaceTabId,PipingNetworkSpec,PipingNodeSpec,PipingSegmentSpec} from "@g3d/core-contracts";
import {canvasSourceProtected} from "../piping/pipingCanvasActions";

export type TransferMethod=Exclude<EmpiricalWorkspaceTabId,"benchmarks">;
export type AttachmentKind="deadLeg"|"sbc"|"thermowell";
export type TransferIssue={code:string;message:string;severity:"HOLD"|"REVIEW"};
export type TransferIntent={mode:"insert"|"update";method:TransferMethod;inputs:EmpiricalFieldMap;hostId?:string;nodeId?:string;attachmentId?:string;revision?:number;linkedRevision?:number};
export type TransferPlan={status:"READY"|"REVIEW"|"HOLD"|"NO_CHANGE";issues:TransferIssue[];intent:TransferIntent;sourceKey:string;proposalKey?:string;network?:PipingNetworkSpec;summary:string};
export const attachmentKind=(method:TransferMethod):AttachmentKind|undefined=>method==="fip_t26"?"deadLeg":method==="sbc"?"sbc":method==="thermowell_ei_t4"||method==="thermowell_ptc193"?"thermowell":undefined;
export function attachmentCandidates(net:PipingNetworkSpec,host:PipingSegmentSpec,kind:AttachmentKind){
 return net.nodes.filter(n=>{const a=n[kind];return !!a&&(a.hostSegmentId?a.hostSegmentId===host.id:n.id===host.startNodeId||n.id===host.endNodeId);});
}
export function resolveAttachment(net:PipingNetworkSpec,host:PipingSegmentSpec,method:TransferMethod,attachmentId?:string):{node?:PipingNodeSpec;issue?:string}{
 const kind=attachmentKind(method);if(!kind)return {};
 const matches=attachmentCandidates(net,host,kind);
 if(attachmentId){const node=matches.find(n=>n.id===attachmentId);return node?{node}:{issue:"The bound attachment was deleted or retargeted. Re-link explicitly."};}
 if(matches.length!==1)return {issue:matches.length?"Multiple attachments match this host. Select a unique attachment/host before transferring.":"No matching attachment on the selected host."};
 return {node:matches[0]};
}
export const numberInput=(i:EmpiricalFieldMap,k:string):number|undefined=>{
 const v=i[k];if(v===undefined||v===null||v===""||typeof v==="boolean"||typeof v==="string"&&!v.trim())return undefined;
 const n=Number(v);return Number.isFinite(n)?n:undefined;
};
export const positive=(...v:(number|undefined)[])=>v.every(n=>typeof n==="number"&&Number.isFinite(n)&&n>0);
export const transferKey=(source:PipingNetworkSpec,revision?:number)=>JSON.stringify([revision??null,source]);
export function transferIntentKey(i:TransferIntent){return JSON.stringify(i);}
export function acceptTransfer(plan:TransferPlan,net:PipingNetworkSpec,now:TransferIntent,reviewed=false){
 if(plan.sourceKey!==transferKey(net,now.revision)||transferIntentKey(now)!==transferIntentKey(plan.intent))return {accepted:false,reason:"Source model, revision, target or input changed. Re-run transfer review."};
 if(plan.status==="HOLD"||!plan.network)return {accepted:false,reason:plan.summary};
 if(plan.proposalKey!==JSON.stringify(plan.network))return {accepted:false,reason:"Proposed transfer changed. Re-run review."};
 if(plan.status==="REVIEW"&&!reviewed)return {accepted:false,reason:"Review the explicit template assumptions before committing."};
 return {accepted:true,network:plan.status==="NO_CHANGE"?net:structuredClone(plan.network),summary:plan.summary};
}
export function validateTransfer(net:PipingNetworkSpec, intent:TransferIntent){
 const issues:TransferIssue[]=[];const hold=(code:string,message:string)=>issues.push({code,message,severity:"HOLD"});const review=(code:string,message:string)=>issues.push({code,message,severity:"REVIEW"});
 if(canvasSourceProtected(net))hold("PROTECTED","Imported/source-bound model is protected. Create an explicit authoring copy; no transfer applied.");
 if(intent.mode==="update"&&intent.linkedRevision!==undefined&&intent.linkedRevision!==intent.revision)hold("STALE","3D model revision changed. Refresh the linked study first.");
 const host=intent.hostId?net.segments.find(s=>s.id===intent.hostId):net.segments.length===1?net.segments[0]:undefined;
 if(intent.hostId&&!host)hold("HOST","Selected host no longer exists.");
 if(intent.mode==="update"&&!host)hold("HOST","Select one exact host segment.");
 if(host&&(!net.nodes.some(n=>n.id===host.startNodeId)||!net.nodes.some(n=>n.id===host.endNodeId)||host.startNodeId===host.endNodeId))hold("HOST","Selected host is disconnected.");
 let node=intent.nodeId?net.nodes.find(n=>n.id===intent.nodeId):undefined;
 if(intent.mode==="insert"){
  if(intent.nodeId&&!node)hold("NODE","Selected insertion node no longer exists.");
  if(!node&&!intent.nodeId&&net.nodes.length===1)node=net.nodes[0];
  if(!node&&net.nodes.length>1)hold("NODE","Select an exact insertion node; no automatic attachment.");
  if(node&&(!node.positionM.every(Number.isFinite)))hold("NODE","Selected node position is invalid.");
 }
 const kind=attachmentKind(intent.method);
 let attachment:PipingNodeSpec|undefined;
 if(kind){
  if(!host)hold("HOST","Select the mainline host for this attachment.");
  else if(intent.mode==="update"){
   const r=resolveAttachment(net,host,intent.method,intent.attachmentId);attachment=r.node;if(r.issue)hold("ATTACHMENT",r.issue);
  }else{
   if(!node||node.id!==host.startNodeId&&node.id!==host.endNodeId)hold("ATTACHMENT","Select an endpoint on the exact host for this attachment.");
   else if(node[kind])hold("ATTACHMENT","An attachment already exists at this node. Link and update it instead.");
  }
 }
 return {issues,hold,review,host,node,attachment,kind};
}
