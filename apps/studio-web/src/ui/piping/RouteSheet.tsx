import {useMemo,useState} from "react";
import type {PipingNetworkSpec as Net,PipeScheduleInfo,Vec3} from "@g3d/core-contracts";
import {changeKind,route,section,type RouteSection} from "./modelCommands";

type Process=Pick<RouteSection,"operatingPressurePa"|"fluidDensityKgM3"|"fluidVelocityMs"|"speedOfSoundMs"|"supportClass"|"fluidPhase">;
type Props={net:Net;rows:readonly PipeScheduleInfo[];process:Process;apply:(net:Net,id:string,label:string)=>void};
const kinds=["free","anchor","guide","tee","elbow","reducer","valve","flange","dead_leg"] as const;

export function routeSheet({net,rows,process}:Omit<Props,"apply">,text:string){
 const additions=[];
 let draft=net;
 for(const [i,line] of text.trim().split(/\r?\n/).entries()){
   const [label,axis,metres,code,type,...excess]=line.split(/[,\t]/).map(x=>x.trim());
   const start=draft.nodes.filter(n=>n.label===label);
   const [nps,sch,...tail]=(code??"").split("/");
   const part=section(rows,nps,sch),kind=kinds.find(k=>k===type);
   const j=["X","Y","Z"].indexOf(axis?.toUpperCase());
   const prefix="Row "+(i+1)+" · ";
   if(start.length!==1)throw Error(prefix+"Enter one existing start label.");
   if(j<0||!metres||!Number.isFinite(+metres))throw Error(prefix+"Check the axis and signed length.");
   if(!part||tail.length)throw Error(prefix+"Choose an available NPS/schedule.");
   if(!kind||excess.length)throw Error(prefix+"Check the end type and column count.");
   const host=draft.segments.find(s=>s.endNodeId===start[0].id)??draft.segments.find(s=>s.startNodeId===start[0].id);
   const {fluidPhase,fluidDensityKgM3,fluidVelocityMs,speedOfSoundMs,operatingPressurePa,supportClass}=host??process;
   const d:Vec3=[0,0,0];d[j]=+metres;
   try{
     const next=route(draft,start[0].id,d,{...part,fluidPhase,fluidDensityKgM3,fluidVelocityMs,speedOfSoundMs,operatingPressurePa,supportClass});
     draft=changeKind(next.net,next.id,kind);
     if(!draft.lineClass?.nps)draft={...draft,lineClass:{...draft.lineClass,nps,schedule:sch}};
     const end=draft.nodes.at(-1)!;
     if(draft.nodes.some(n=>n!==end&&n.label===end.label))throw Error("Duplicate generated label "+end.label);
     additions.push({end,code,from:label,length:Math.abs(+metres)});
   }catch(e){throw Error(prefix+String(e));}
 }
 return {draft,additions};
}

export function RouteSheet({net,rows,process,apply}:Props){
 const [text,edit]=useState("");
 const result=useMemo(()=>{
   if(!text.trim())return;
   try{return routeSheet({net,rows,process},text);}catch(e){return {error:String(e)};}
 },[net,rows,process,text]);
 return <details>
   <summary>Route multiple spans</summary>
   <p>Paste five columns separated by commas or tabs. Use the start label, axis, signed length in metres, NPS/schedule and end type. Branch from any listed port.</p>
   <small>{kinds.join(" · ")}</small>
   <label>Route rows<textarea value={text} onChange={e=>edit(e.target.value)} rows={6} spellCheck={false}
     placeholder="Origin,X,4,10/40,tee"/></label>
   {result&&("error" in result?<p role="alert" className="mf-alert">{result.error}</p>:<>
     <strong>{result.additions.length} spans · {+result.additions.reduce((n,a)=>n+a.length,0).toFixed(6)} m</strong>
     <div className="mf-route-list">{result.additions.map(({end,code,from})=><p key={end.id}>{from} → {end.label} · {end.kind} · {code}<br/>{end.positionM.join(" / ")} m</p>)}</div>
     <p>Inherits host process settings. Dimension the fittings and bind guide laws after routing.</p>
     <button className="mf-primary" onClick={()=>{
       apply(result.draft,result.additions.at(-1)!.end.id,"Route multiple spans");edit("");
     }}>Add reviewed route</button>
   </>)}
 </details>;
}
