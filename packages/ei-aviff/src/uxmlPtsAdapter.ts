import type { ParsedUxmlDocument,PointMm,RawRecord } from "./uxmlModel";
import {numOrNull,rec,strVal} from "./uxmlModel";
import type { resolveSectionMm } from "./uxmlExtractors";

type Anchor={id:string;compId:string;role:string;pt:PointMm};
type Diagnostics=ReturnType<typeof import("./uxmlModel").extractDiagnostics>;
export const isPtsAdapter=(doc:ParsedUxmlDocument):boolean=>doc.axes.sourceFormat==="PipeTools 3D Iso Draw"&&doc.adapter.schema==="piping-adapter/v1";
export function logicalAnchors(doc:ParsedUxmlDocument){return new Map(doc.anchors.map(a=>[strVal(a.id),strVal(rec(a.meta).isoEditorNodeId)]));}
export const sameAuthoredPoint=(a:PointMm,b:PointMm,scale:number)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)*scale*1000<=1e-6;
export function ptsPortConflict(logical:Map<string,string>,a:Anchor,b:Anchor,scale:number,diagnostics:Diagnostics,recordId:string):boolean{
  const la=logical.get(a.id),lb=logical.get(b.id);
  if(la&&lb&&la!==lb||!sameAuthoredPoint(a.pt,b.pt,scale)){
    diagnostics.push({severity:"warning",code:"PIPETOOLS_LOGICAL_PORT_CONFLICT",recordId,message:"Reciprocal port conflicts with authored node identity or coordinates; retained both identities for review."});return true;
  }
  return false;
}
export function joinPtsLogicalAnchors(all:Anchor[],logical:Map<string,string>,scale:number,unite:(a:string,b:string)=>void,diagnostics:Diagnostics){
  const byLogical=new Map<string,Anchor>();
  for(const a of all){
    const id=logical.get(a.id);if(!id)continue;
    const previous=byLogical.get(id);
    if(!previous){byLogical.set(id,a);continue;}
    if(sameAuthoredPoint(previous.pt,a.pt,scale))unite(previous.id,a.id);
    else diagnostics.push({severity:"warning",code:"PIPETOOLS_LOGICAL_COORDINATE_CONFLICT",recordId:a.id,message:`Authored node ${id} has inconsistent source coordinates; kept separate.`});
  }
}
export function retainPtsSection(comp:RawRecord,sec:ReturnType<typeof resolveSectionMm>){
  const g=rec(rec(comp.derived).engineeringGeometry),d=rec(rec(comp.derived).dimensions);
  const od=numOrNull(g.odMm??d.odMm),wall=numOrNull(g.wallThicknessMm??d.wallThicknessMm??d.wallMm);
  if(od===null||wall===null||od<=0||wall<=0||2*wall>=od)throw new Error(`PipingTools adapter: explicit section missing/invalid at ${strVal(comp.id)}.`);
  sec.odMm=od;sec.wallMm=wall;sec.schedule=strVal(rec(comp.normalized).schedule||rec(comp.rawAttributes).SCHEDULE)||"Custom";
}
