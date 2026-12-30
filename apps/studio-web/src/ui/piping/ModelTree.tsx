import {useMemo,useState} from "react";
import type {PipingNetworkSpec} from "@g3d/core-contracts";
const cache=new WeakMap<PipingNetworkSpec,IndexRow[]>();
type IndexRow={kind:"node"|"segment";id:string;text:string;searchable:string};
function index(net:PipingNetworkSpec){
  const existing=cache.get(net);
  if(existing)return existing;
  const rows=[
    ...net.nodes.map((n,i)=>({kind:"node" as const,id:n.id,text:(i+1)+" · "+n.label+" / "+n.kind})),
    ...net.segments.map((s,i)=>({kind:"segment" as const,id:s.id,text:(i+1)+" · "+(s.label.startsWith(s.npsLabel)?s.label:s.npsLabel+" · "+s.label)}))
  ].map(r=>({...r,searchable:(r.text+" "+r.id).toLowerCase()}));
  cache.set(net,rows);
  return rows;
}
export function ModelTree({net,pick}:{net:PipingNetworkSpec;pick:(kind:"node"|"segment",id:string)=>void}){
  const [q,search]=useState(""),[page,setPage]=useState(0);
  const list=useMemo(()=>{
    const rows=index(net),needle=q.toLowerCase();
    return needle?rows.filter(r=>r.searchable.includes(needle)):rows;
  },[net,q]);
  const start=Math.min(page,Math.max(0,Math.ceil(list.length/60)-1))*60;
  return <>
    <input aria-label="Find model item" placeholder="Find port, span or ID" value={q} onChange={e=>{search(e.target.value);setPage(0);}}/>
    <p>{list.length} items · {net.segments.length} spans</p>
    {list.length>60&&<div className="mf-grid">
      <button disabled={!start} onClick={()=>setPage(start/60-1)}>Previous</button>
      <button disabled={start+60>=list.length} onClick={()=>setPage(start/60+1)}>Next</button>
    </div>}
    {list.slice(start,start+60).map(row=><button key={row.id} className="mf-item" title={row.id}
      onClick={()=>pick(row.kind,row.id)}>{row.text}</button>)}
  </>;
}
