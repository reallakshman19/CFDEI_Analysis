import {useMemo,useState} from "react";
import type {PipingNetworkSpec} from "@g3d/core-contracts";
const cache=new WeakMap<PipingNetworkSpec,{rows:IndexRow[];byId:Map<string,IndexRow[]>}>();
type IndexRow={kind:"node"|"segment";id:string;text:string;searchable:string};
function index(net:PipingNetworkSpec){
  const existing=cache.get(net);
  if(existing)return existing;
  const rows=[
    ...net.nodes.map((n,i)=>({kind:"node" as const,id:n.id,text:(i+1)+" · "+n.label+" / "+n.kind})),
    ...net.segments.map((s,i)=>({kind:"segment" as const,id:s.id,text:(i+1)+" · "+(s.label.startsWith(s.npsLabel)?s.label:s.npsLabel+" · "+s.label)}))
  ].map(r=>({...r,searchable:(r.text+" "+r.id).toLowerCase()}));
  const byId=new Map<string,IndexRow[]>();
  for(const row of rows){
    const existing=byId.get(row.id);
    if(existing)existing.push(row);else byId.set(row.id,[row]);
  }
  const value={rows,byId};
  cache.set(net,value);
  return value;
}
export function ModelTree({net,pick}:{net:PipingNetworkSpec;pick:(kind:"node"|"segment",id:string)=>void}){
  const [q,search]=useState(""),[page,setPage]=useState(0);
  const list=useMemo(()=>{
    const {rows,byId}=index(net),needle=q.toLowerCase();
    if(q.startsWith("="))return byId.get(q.slice(1))??[];
    return needle?rows.filter(r=>r.searchable.includes(needle)):rows;
  },[net,q]);
  const start=Math.min(page,Math.max(0,Math.ceil(list.length/60)-1))*60;
  return <>
    <input aria-label="Find model item" placeholder="Port, span or =exact ID" value={q} onChange={e=>{search(e.target.value);setPage(0);}}/>
    <p>{list.length} items · {net.segments.length} spans</p>
    {list.length>60&&<div className="mf-grid">
      <button disabled={!start} onClick={()=>setPage(start/60-1)}>Previous</button>
      <button disabled={start+60>=list.length} onClick={()=>setPage(start/60+1)}>Next</button>
    </div>}
    {list.slice(start,start+60).map(row=><button key={row.kind+"/"+row.id} className="mf-item" title={row.id}
      onClick={()=>pick(row.kind,row.id)}>{row.text}</button>)}
  </>;
}

// Keep direct navigation mounted while inspecting consecutive spans.
// No full list or text filter is needed for an exact identifier.
export function DirectFinder({net,pick}:{net:PipingNetworkSpec;pick:(kind:"node"|"segment",id:string)=>void}){
 const [key,edit]=useState("");
 const hits=key?index(net).byId.get(key)??[]:[];
 return <div className="mf-finder">
   <label>Jump to ID<input aria-label="Jump to ID" type="search" spellCheck={false} value={key}
     onChange={e=>edit(e.target.value)}
     onKeyDown={e=>{if(e.key==="Enter"&&hits.length===1){e.preventDefault();pick(hits[0].kind,hits[0].id);e.currentTarget.select();}}}/></label>
   {key&&!hits.length&&<small>No exact match · use Tree for text search</small>}
   {hits.map(row=><button key={row.kind+row.id} className="mf-item" title={row.id}
      onClick={()=>pick(row.kind,row.id)}>{row.text}</button>)}
 </div>;
}
