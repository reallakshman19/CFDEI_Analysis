import type { Vec3 } from "@g3d/core-contracts";
export const fieldClass="w-full min-w-0 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono";
export const buttonClass="rounded border border-slate-600 bg-slate-800 px-2 py-1 text-slate-200 disabled:opacity-40";
export function DraftNumber({label,value,change,optional=false}:{label:string;value:number|undefined;change:(n:number|undefined)=>void;optional?:boolean}){
 return <label className="min-w-0 text-slate-300">{label}<input aria-label={label} type="number" step="any" value={Number.isFinite(value)?value:""} onChange={e=>change(e.target.value===""?(optional?undefined:NaN):Number(e.target.value))} className={fieldClass}/></label>;
}
export function DraftVector({label,value,change}:{label:string;value:Vec3;change:(v:Vec3)=>void}){
 return <div className="grid grid-cols-3 gap-1">{["X","Y","Z"].map((a,j)=><DraftNumber key={a} label={`${label} ${a}`} value={value[j]} change={v=>change(value.map((x,k)=>k===j?v!:x) as Vec3)}/>)}</div>;
}
export function DraftSelect({label,value,items,change}:{label:string;value:string;items:{value:string;label:string}[];change:(v:string)=>void}){
 return <label className="min-w-0 text-slate-300">{label}<select aria-label={label} value={value} onChange={e=>change(e.target.value)} className={fieldClass}>{items.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
export function nextDraftId(prefix:string,ids:string[]){let i=1;while(ids.includes(prefix+i))i++;return prefix+i;}
export function exportEngineeringJson(data:unknown,name:string){const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
export function EngineeringTopology({nodes,reaches}:{nodes:{id:string;position:Vec3;kind?:string}[];reaches:{id:string;startNode:number;endNode:number;rigid?:boolean}[]}){
 const w=560,h=158,pad=32;const pts=nodes.map(n=>[n.position[0]-.57*n.position[2],-n.position[1]+.33*n.position[0]+.33*n.position[2]]);const valid=pts.filter(p=>p.every(Number.isFinite));
 if(!valid.length)return <div className="rounded border border-slate-700 p-4 text-slate-400">Add nodes to begin the network.</div>;
 const xs=valid.map(p=>p[0]),ys=valid.map(p=>p[1]),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys),scale=Math.min((w-2*pad)/Math.max(1e-6,x1-x0),(h-2*pad)/Math.max(1e-6,y1-y0));
 const pos=pts.map(([x,y])=>[w/2+(x-(x0+x1)/2)*scale,h/2+(y-(y0+y1)/2)*scale]);const good=(i:number)=>pos[i]?.every(Number.isFinite);
 return <div className="rounded border border-slate-700 bg-slate-950 p-2"><div className="text-[11px] text-slate-300">Editable topology (XYZ schematic, not a mesh)</div><svg role="img" aria-label="Engineering network topology schematic" viewBox={`0 0 ${w} ${h}`} className="w-full">{reaches.map((r,i)=>{if(!good(r.startNode)||!good(r.endNode))return null;const [a,b]=pos[r.startNode],[c,d]=pos[r.endNode];return <g key={i}><line x1={a} y1={b} x2={c} y2={d} stroke={r.rigid?"#fbbf24":"#64748b"} strokeDasharray={r.rigid?"4 3":undefined} strokeWidth={r.rigid?2:3}/><text x={(a+c)/2} y={(b+d)/2-6} fontSize={10} textAnchor="middle" fill="#cbd5e1">{r.id}</text></g>;})}{nodes.map((n,i)=>{if(!good(i))return null;const [x,y]=pos[i];return <g key={i}><circle cx={x} cy={y} r={5} fill={n.kind?"#38bdf8":"#cbd5e1"}/><title>{n.id}: {n.kind??"node"}, {n.position.join(", ")} m</title><text x={x} y={y+15} fill="#e2e8f0" fontSize={10} textAnchor="middle">{n.id}{n.kind?` · ${n.kind}`:""}</text></g>;})}</svg></div>;
}

// A receipt restores only finite, explicitly declared numeric inputs; historical
// results are never adopted. Domain validation remains in the native solver.
export function ReceiptInput<T extends object>({label,template,onOpen,onError,disabled=false}:{label:string;template:T;onOpen:(input:T)=>void;onError:(message:string)=>void;disabled?:boolean}){
 const parse=(value:unknown,shape:unknown):unknown=>{
  if(typeof shape==="number"){if(typeof value!=="number"||!Number.isFinite(value))throw Error("Missing or invalid numeric receipt input.");return value;}
  if(typeof shape==="string"){if(value!==shape)throw Error("Receipt input mode differs.");return value;}
  if(!shape||typeof shape!=="object"||!value||typeof value!=="object")throw Error("Invalid receipt inputs.");
  return Object.fromEntries(Object.entries(shape).map(([k,v])=>[k,parse((value as Record<string,unknown>)[k],v)]));
 };
 return <label className="block text-slate-300">{label}<input aria-label={label} disabled={disabled} type="file" accept=".json,application/json" className="block w-full" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{if(f.size>20_000_000)throw Error("Receipt exceeds 20 MB.");const data=JSON.parse(await f.text());onOpen(parse(data.input,template) as T);onError("");}catch(err){onError(String(err));}finally{e.target.value="";}}}/></label>;
}
