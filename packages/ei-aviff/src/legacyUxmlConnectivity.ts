import type { UxmlDiagnostic } from "@g3d/core-contracts";
import { parsePointMm } from "./uxmlExtractors";
import { strVal, type ParsedUxmlDocument, type PointMm } from "./uxmlModel";

export const SNAP_MM = 0.5;
interface AnchorRef { id: string; compId: string; role: string; pt: PointMm }
const distance = (a: PointMm, b: PointMm) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

/** Resolve explicit reciprocal ports first. Co-location can attach an
 * unported CAD fitting centre to a unique already-connected route witness,
 * but never joins two terminal endpoints or independent line identities. */
export function resolveLegacyAnchorConnectivity(doc: ParsedUxmlDocument, diagnostics: UxmlDiagnostic[]) {
  const anchors = new Map<string, AnchorRef>(), parent = new Map<string,string>();
  for (const a of doc.anchors) {
    const pt = parsePointMm(a.point), id = strVal(a.id);
    if (!id || !pt) {
      diagnostics.push({ severity:"warning", code:"INVALID_ANCHOR", recordId:id || undefined, message:"Source anchor missing identity or finite coordinates." });
      continue;
    }
    if (anchors.has(id)) throw new Error(`Duplicate anchor identity ${id}.`);
    anchors.set(id,{id,compId:strVal(a.componentId),role:strVal(a.role),pt}); parent.set(id,id);
  }
  const find = (a: string): string => {
    let r=a;
    while(parent.has(r) && parent.get(r)!==r) r=parent.get(r)!;
    while(a!==r){ const next=parent.get(a)??r;parent.set(a,r);a=next; }
    return r;
  };
  const unite = (a: string,b: string) => {const ra=find(a), rb=find(b);if(ra!==rb)parent.set(ra,rb);};
  const portById = new Map<string,typeof doc.ports[number]>(), portAnchors=new Set<string>();
  for(const port of doc.ports) {
    const id=strVal(port.id), aId=strVal(port.anchorId);
    if(!id)continue;
    if(portById.has(id))throw new Error(`Duplicate port identity ${id}.`);
    portById.set(id,port);portAnchors.add(aId);
  }
  const coordinateTol=SNAP_MM/(doc.unitScaleToM*1000);
  for(const [id,p] of portById) {
    const target=strVal(p.connectsTo);
    if(!target || target==="ENDPOINT")continue;
    const q=portById.get(target);
    if(!q){diagnostics.push({severity:"warning",code:"DANGLING_PORT",recordId:id,message:`Port ${id} references unavailable target ${target}.`});continue;}
    if(strVal(q.connectsTo)!==id){diagnostics.push({severity:"warning",code:"NONRECIPROCAL_PORT",recordId:id,message:`Port ${id} link to ${target} is not reciprocal; no connection inferred.`});continue;}
    const a=anchors.get(strVal(p.anchorId)),b=anchors.get(strVal(q.anchorId));
    if(!a||!b||a.compId!==strVal(p.componentId)||b.compId!==strVal(q.componentId)) {
      diagnostics.push({severity:"warning",code:"PORT_OWNER_MISMATCH",recordId:id,message:`Port ${id} anchor/component ownership is invalid; no connection inferred.`});continue;
    }
    if(distance(a.pt,b.pt)>coordinateTol){
      diagnostics.push({severity:"warning",code:"PORT_POSITION_MISMATCH",recordId:id,message:`Reciprocal port ${id} has a ${(distance(a.pt,b.pt)*doc.unitScaleToM*1000).toFixed(4)} mm gap; no connection inferred.`});continue;
    }
    unite(a.id,b.id);
  }
  const comps=new Map(doc.components.map(c=>[strVal(c.id),c]));
  const scope=(a:AnchorRef):string=>{
    const route=/^route:[^:]+/.exec(a.compId)?.[0];
    const c=comps.get(a.compId);
    return route || strVal(c?.lineKey||c?.pipelineRef) || a.compId;
  };
  const buckets=new Map<string,AnchorRef[]>();
  const key=(s:string,x:number,y:number,z:number)=>JSON.stringify([s,x,y,z]);
  const bucket=(pt:PointMm)=>[Math.floor(pt.x/coordinateTol),Math.floor(pt.y/coordinateTol),Math.floor(pt.z/coordinateTol)] as const;
  for(const a of anchors.values()){
    if(!portAnchors.has(a.id))continue;
    const k=key(scope(a),...bucket(a.pt));const list=buckets.get(k)??[];list.push(a);buckets.set(k,list);
  }
  for(const a of anchors.values()) {
    if(portAnchors.has(a.id)||a.role!=="CP") continue;
    const [x,y,z]=bucket(a.pt), roots=new Map<string,AnchorRef>();
    for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++) for(let dz=-1;dz<=1;dz++) {
      for(const b of buckets.get(key(scope(a),x+dx,y+dy,z+dz))??[]) {
        if(distance(a.pt,b.pt)<=coordinateTol) roots.set(find(b.id),b);
      }
    }
    if(roots.size===1){
      const b=roots.values().next().value!;
      unite(a.id,b.id);diagnostics.push({severity:"info",code:"INFERRED_AUXILIARY_CENTRE",recordId:a.id,message:"Unported fitting centre associated with one uniquely identified coincident route connection; no terminal endpoints merged."});
    } else if(roots.size>1) diagnostics.push({severity:"warning",code:"AMBIGUOUS_AUXILIARY_CENTRE",recordId:a.id,message:"Fitting centre matches distinct coincident route identities; retained separate."});
  }
  return {anchorById:anchors,find};
}
