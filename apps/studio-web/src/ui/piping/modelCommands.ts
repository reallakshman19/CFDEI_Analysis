import {deadLegTracksHostGeometry} from "@g3d/core-contracts";
import type {PipingNetworkSpec as Net,PipingSegmentSpec as Span,PipeScheduleInfo,PipingNodeKind,Vec3} from "@g3d/core-contracts";
import {canvasSourceProtected} from "./pipingCanvasActions";
import {remapSplitNetworkHosts} from "./segmentHostRemap";
import {extrudePipeRun,connectExistingNodes} from "./aivFivNetworkOps";

export const newId = (type:string) => type+"_"+crypto.randomUUID();
export function emptyNetwork():Net {
  return {id:newId("net"),name:"Untitled piping",nodes:[{
    id:newId("node"),label:"Origin",kind:"free",positionM:[0,0,0]
  }],segments:[]};
}
export function section(rows:readonly PipeScheduleInfo[],nps:string,schedule:string) {
  const row=rows.find(r=>r.nps===nps);
  const wall=row?.wallsMm[schedule];
  return row && typeof wall==="number" && wall>0 ? {
    npsLabel:nps+'"', schedule, outerDiameterMm:row.odMm,wallThicknessMm:wall,
    sectionSource:"Local ASME B36.10M / B36.19M • NPS "+nps+" Sch "+schedule
  }:undefined;
}
export function resection(net:Net,id:string,change:Partial<Span>):Net {
  const span=net.segments.find(s=>s.id===id);
  if(!span||canvasSourceProtected(net))return net;
  const next={...span,...change};
  if(next.npsLabel!==span.npsLabel && span.label.startsWith(span.npsLabel+" "))
    next.label=next.npsLabel+span.label.slice(span.npsLabel.length);
  if(next.outerDiameterMm!==span.outerDiameterMm||next.wallThicknessMm!==span.wallThicknessMm||
      next.sectionSource!==span.sectionSource||next.schedule!==span.schedule){
    const entry=(span.sectionSource??span.npsLabel+" Sch "+span.schedule)+" · "+span.outerDiameterMm+" × "+span.wallThicknessMm+" mm";
    next.sectionHistory=[...span.sectionHistory??[],entry];
  }
  const nodes=net.nodes.map(n=>{
    if(n.id!==span.endNodeId)return n;
    const deadLeg=n.deadLeg?.hostSegmentId===span.id&&deadLegTracksHostGeometry(n.deadLeg)
      ? {...n.deadLeg,branchIdMm:next.outerDiameterMm-2*next.wallThicknessMm}:n.deadLeg;
    return {...n,branchOdMm:next.outerDiameterMm,deadLeg};
  });
  return {...net,nodes,segments:net.segments.map(s=>s.id===id?next:s)};
}

export function changeKind(net:Net,id:string,kind:PipingNodeKind):Net {
  if(canvasSourceProtected(net))return net;
  return {...net,nodes:net.nodes.map(n=>{
    if(n.id!==id)return n;
    if(kind===n.kind)return n;
    const paired=n.supports?.find(s=>s.localGuide);
    const keepPair=paired&&kind!=="anchor"&&kind!=="guide"&&n.kind!=="guide";
    const attachments=keepPair?n.supports:n.supports?.filter(s=>s.id!==n.id+"_rest"&&!["ANCHOR","GUIDE"].includes(s.family));
    const supports=kind==="anchor"||kind==="guide"
      ? [...(attachments??[]),{id:n.id+"_"+kind,family:kind.toUpperCase(),tag:n.label}]:attachments;
    const host=net.segments.find(s=>s.endNodeId===id);
    const from=net.nodes.find(a=>a.id===host?.startNodeId);
    const deadLeg=kind==="dead_leg"&&host&&from?{
      lengthM:Math.hypot(...n.positionM.map((v,i)=>v-from.positionM[i])),
      branchIdMm:host.outerDiameterMm-2*host.wallThicknessMm,
      chamferedEntrance:n.deadLeg?.chamferedEntrance??false,hostSegmentId:host.id
    }:undefined;
    return {...n,kind,installed:kind===n.kind?n.installed:undefined,deadLeg,supports:supports?.length?supports:undefined};
  })};
}

export function splitSpan(net:Net,id:string,station:number) {
  const s=net.segments.find(s=>s.id===id);
  if(!s||canvasSourceProtected(net)||s.componentClass&&s.componentClass!=="PIPE")throw Error("Select an authored straight pipe.");
  if(s.componentGraphic?.subtype==="FLANGE_MATE")throw Error("Face mate has no clear pipe span to split.");
  if(net.nodes.some(n=>[n.sbc,n.thermowell,n.deadLeg,n.acousticSource].some(a=>a?.hostSegmentId===id)))
    throw Error("Review engineering attachment host before splitting this span.");
  const a=net.nodes.find(n=>n.id===s.startNodeId)!, b=net.nodes.find(n=>n.id===s.endNodeId)!;
  const d=b.positionM.map((v,i)=>v-a.positionM[i]), len=Math.hypot(...d);
  if(!Number.isFinite(station)||station<=0||station>=len)throw Error("Station must lie inside the span.");
  const point=a.positionM.map((v,i)=>v+d[i]*station/len) as Vec3;
  const node={id:newId("node"),kind:"free" as const,label:"J-"+(net.nodes.length+1),positionM:point};
  const head={...s,endNodeId:node.id},tail={...s,id:newId("span"),startNodeId:node.id,label:s.label+" / 2"};
  return {net:{...net,nodes:[...remapSplitNetworkHosts(net.nodes,b.id,s.id,tail.id),node],segments:net.segments.flatMap(q=>q.id===id?[head,tail]:[q])},id:node.id};
}
export type RouteSection = Pick<Span,"npsLabel"|"outerDiameterMm"|"wallThicknessMm"|"schedule"|"sectionSource"|
  "fluidPhase"|"fluidViscosityPaS"|"operatingPressurePa"|"fluidDensityKgM3"|"fluidVelocityMs"|"speedOfSoundMs"|"supportClass">;
export function route(net:Net,from:string,d:Vec3,part:RouteSection,to?:string) {
  if(canvasSourceProtected(net))throw Error("Source topology is read-only. Start an authored model.");
  if(to && net.segments.some(s=>[s.startNodeId,s.endNodeId].includes(from)&&[s.startNodeId,s.endNodeId].includes(to)))
    throw Error("These ports are already connected.");
  const start=net.nodes.find(n=>n.id===from),target=net.nodes.find(n=>n.id===to);
  if(!start||to&&!target)throw Error("Choose a start port and an existing destination.");
  if(target && (target.id===from||Math.hypot(...target.positionM.map((v,i)=>v-start.positionM[i]))<1e-6))
    throw Error("Coincident ports cannot define a span.");
  if(!to&&net.nodes.some(n=>n.id!==from&&n.positionM.every((x,i)=>Math.abs(x-start.positionM[i]-d[i])<0.0005)))
    throw Error("A port already exists here. Use Connect existing ports.");
  const result=to?connectExistingNodes(net,from,to,part):extrudePipeRun(net,{
    ...part,fromNodeId:from,preserveDimensions:true,deltaM:d,endKind:"free",endLabel:"N-"+(net.nodes.length+1)
  });
  const last=result.network.segments.find(s=>s.id===result.newSegmentId)!;
  const segments=result.network.segments.map(s=>s.id===last.id?{...s,sectionSource:part.sectionSource}:s);
  return {net:{...result.network,segments},id:last.endNodeId};
}
type Law = {kind?:string;gap?:number;additionalRestraints?:Law[]};
export function setGuideGap(net:Net,id:string,gap:number):Net {
  if(!net.structuralSource || String(net.structuralSource.units.length).toUpperCase()!=="MM" || !Number.isFinite(gap)||gap<0)
    throw Error("A millimetre source and nonnegative gap are required.");
  const next=structuredClone(net);
  const records=next.nodes.flatMap(n=>n.supports??[]).filter(t=>t.id===id);
  const laws:Law[]=[];
  for(const row of next.structuralSource!.supports){
    const key=String(row.componentId||row.id);
    const law=row.restraint as Law|undefined;
    if(!law)continue;
    [law,...law.additionalRestraints??[]].forEach((q,i)=>{
      if((i?key+"#"+(i+1):key)===id && q.kind==="GUIDE")laws.push(q);
    });
  }
  if(records.length!==1||laws.length!==1||records[0].family!=="GUIDE"||records[0].gapMm!==laws[0].gap)
    throw Error("Guide source is ambiguous or differs from the projection.");
  records[0].gapMm=gap;
  laws[0].gap=gap;
  records[0].sourceAttrs={...records[0].sourceAttrs,gap};
  const parts=id.match(/^(.*)#([0-9]+)$/);
  if(parts){
    const parent=next.nodes.flatMap(n=>n.supports??[]).find(s=>s.id===parts[1]);
    const child=(parent?.sourceAttrs as Law|undefined)?.additionalRestraints?.[Number(parts[2])-2];
    if(child?.kind==="GUIDE")child.gap=gap;
  }
  return next;
}
