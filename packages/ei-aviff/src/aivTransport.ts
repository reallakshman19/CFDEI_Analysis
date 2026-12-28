import type { PipingNetworkSpec } from "@g3d/core-contracts";
import { assessAivSource, type AivSourceAssessment } from "./aivSourceScreening";

interface Edge {to:string;id:string;len:number;diameter:number;area:number;phase:string}
export interface AivPathState {id:string;db:number;hops:number;distM:number;lOverD:number}
export interface AivDiagnosticTransport {
  sources: Map<string,AivSourceAssessment>;
  routes: Map<string,Map<string,AivPathState>>;
  combined: Map<string,number>;
  warnings: string[];
}

/** Deterministic source-oriented, geometric-distance tree diagnostic. No wave phase,
 * impedance, reflections or validated FVM/FEA. Same physical line split into segments
 * retains cumulative L/D. At a split, outgoing area shares sum to one; when a route
 * reconverges the strongest path is retained, not double-counted as a new source.
 */
export function diagnoseAivTransport(spec:PipingNetworkSpec):AivDiagnosticTransport {
  const nodes = new Map(spec.nodes.map(n=>[n.id,n]));
  const adj=new Map<string,Edge[]>(spec.nodes.map(n=>[n.id,[]]));
  const warnings:string[]=[];
  for(const seg of spec.segments){
    const a=nodes.get(seg.startNodeId),b=nodes.get(seg.endNodeId);
    const d=(seg.outerDiameterMm-2*seg.wallThicknessMm)*.001;
    if(!a || !b || !Number.isFinite(d) || d<=0 || !Number.isFinite(seg.wallThicknessMm) || seg.wallThicknessMm<=0){warnings.push(`AIV route omitted invalid section/endpoint ${seg.id}.`);continue;}
    const len=Math.hypot(...a.positionM.map((x,i)=>x-b.positionM[i]));
    if(!Number.isFinite(len)||len<=0){warnings.push(`AIV route omitted invalid length ${seg.id}.`);continue;}
    const edge={id:seg.id,len,diameter:d,area:Math.PI*d*d/4,phase:seg.fluidPhase};
    adj.get(a.id)!.push({...edge,to:b.id});adj.get(b.id)!.push({...edge,to:a.id});
  }
  for(const a of adj.values())a.sort((x,y)=>x.id.localeCompare(y.id)||x.to.localeCompare(y.to));
  const sources=new Map<string,AivSourceAssessment>(),routes=new Map<string,Map<string,AivPathState>>(),powers=new Map<string,number[]>();
  for(const source of [...spec.nodes].sort((a,b)=>a.id.localeCompare(b.id))){
    const src=source.acousticSource;if(!src)continue;
    const incident=adj.get(source.id)??[];
    const host=src.hostSegmentId?incident.find(e=>e.id===src.hostSegmentId):incident.length===1?incident[0]:undefined;
    if(src.hostSegmentId&&!host){sources.set(source.id,{status:"held",powerDb:null,note:"Explicit host missing or invalid; no substitute."});continue;}
    if(!incident.length){sources.set(source.id,{status:"held",powerDb:null,note:"No valid incident pipe."});continue;}
    if(host?.phase==="liquid"){sources.set(source.id,{status:"held",powerDb:null,note:"Liquid device: gas AIV not applicable; assess cavitation separately."});continue;}
    let sourceResult=assessAivSource(src);
    if((!host||host.phase!=="gas")&&sourceResult.powerDb!==null)sourceResult={...sourceResult,status:"provisional",note:"Source host/phase not uniquely gas; gas-device estimate only."};
    sources.set(source.id,sourceResult);if(sourceResult.powerDb===null)continue;
    const outgoing=(id:string)=>id===source.id&&host ? incident.filter(e=>e.id===host.id) : (adj.get(id)??[]).filter(e=>e.to!==source.id);
    const distances=new Map<string,number>([[source.id,0]]);const settled=new Set<string>();
    const queue=[{id:source.id,d:0}];
    while(queue.length){queue.sort((a,b)=>a.d-b.d||a.id.localeCompare(b.id));const cur=queue.shift()!;if(settled.has(cur.id))continue;settled.add(cur.id);for(const edge of outgoing(cur.id)){const d=cur.d+edge.len;if(d<(distances.get(edge.to)??Infinity)){distances.set(edge.to,d);queue.push({id:edge.to,d});}}}
    const best=new Map<string,AivPathState>([[source.id,{id:source.id,db:sourceResult.powerDb,hops:0,distM:0,lOverD:0}]]);
    for(const [id,d] of [...distances].sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0]))){
      const from=best.get(id);if(!from)continue;
      const edges=outgoing(id).filter(e=>(distances.get(e.to)??-Infinity)>d+1e-10);
      const total=edges.reduce((sum,e)=>sum+e.area,0);
      for(const e of edges){const step=e.len/e.diameter;const loss=.18*step+(edges.length>1?10*Math.log10(total/e.area):0);const db=from.db-loss;const next={id:e.to,db,hops:from.hops+1,distM:from.distM+e.len,lOverD:from.lOverD+step};if(db>(best.get(e.to)?.db??-Infinity))best.set(e.to,next);}
    }
    routes.set(source.id,best);
    for(const [id,r] of best){const a=powers.get(id)??[];a.push(r.db);powers.set(id,a);}
  }
  const combined=new Map<string,number>();
  for(const [id,dbs] of powers){const top=Math.max(...dbs);const sum=dbs.reduce((a,d)=>a+10**((d-top)/10),0);combined.set(id,Number((top+10*Math.log10(sum)).toFixed(2)));}
  return {sources,routes,combined,warnings};
}
