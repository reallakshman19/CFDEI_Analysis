import {InstalledFlow} from "./InstalledFlow";
import {useMemo,useState} from "react";
import {triggerTextDownload} from "../eiReportExporter";
import type {StudyProps} from "./studyProps";
import {domain,evaluateFlow,flowFields,flowSettings,type Params,type FlowKind} from "./flowProjection";
import {levels} from "./studyProjection";

const descriptions={
 venturi:"Inviscid, incompressible section averages. Wall losses, cavitation and 3D fields unavailable.",
 laminar:"Steady fully developed Newtonian flow. Radial finite volumes, no slip. No entrance effects or turbulence.",
 slug:"Prescribed periodic inlet void fraction. Axial upwind drift flux, constant mixture flux. No slug formation, phase change or 3D fields."
};
const fmt=(n:number)=>Number(n.toPrecision(6));
export function FlowPanel({state,layout,commit}:StudyProps){
 const [k,choose]=useState<FlowKind>("venturi"),[grid,refine]=useState("16,32,64");
 const [values,edit]=useState(()=>Object.fromEntries(Object.entries(flowSettings).map(([a,b])=>[a,String(b[1])])));
 const [message,say]=useState(""),[rows,display]=useState<ReturnType<typeof evaluateFlow>[]>([]);
 const [idx,pick]=useState(2);
 const {model,error}=useMemo(()=>{
   try{return {model:domain(state.pipingNetwork!,layout)};}catch(e){return {error:String(e)};}
 },[layout,state.pipingNetwork]);
 const inputs=Object.fromEntries(flowFields[k].map(key=>[key,values[key]?.trim()?Number(values[key]):NaN])) as Params;
 const reset=()=>{display([]);say("");};
 const run=()=>{
   reset();
   try{
     if(!model)throw Error(error);
     const result=levels(grid).map(n=>evaluateFlow(model,k,n,inputs));
     display(result);pick(2);
   }catch(e){say(String(e));}
 };
 const r=rows[idx];
 const points=r?.field.map(a=>"deltaPa" in a?a.deltaPa:"speedMs" in a?a.speedMs:a.voidFraction)??[];
 const low=points.reduce((a,b)=>Math.min(a,b),Infinity),high=points.reduce((a,b)=>Math.max(a,b),-Infinity);
 const axis=k==="laminar"?"Radius · wall to axis":"Distance · inlet to outlet";
 const x=r?.field.map(a=>"radiusM" in a?1-a.radiusM/(model!.zones[0].d1/2):a.xM/model!.lengthM);
 return <>
   <h3>Installed flow path</h3>
   {model&&<InstalledFlow model={model} revision={state.pipingRevision??0} stored={state.pipingNetwork?.installedFlowInputs}
     store={installedFlowInputs=>commit({...state.pipingNetwork!,installedFlowInputs},"Store installed CFD inputs")}/> }
   <label>Control<select aria-label="Flow control" value={k} onChange={e=>{reset();choose(e.target.value as FlowKind);}}>
     <option value="venturi">Venturi · continuity and energy</option>
     <option value="slug">Slug transport · drift flux</option>
     <option value="laminar">Circular pipe · laminar</option>
   </select></label>
   <p className="mf-note">Reduced model · {descriptions[k]}</p>
   {model?<p>Inlet {model.inlet}<br/>Outlet {model.outlet}<br/>{model.walls.length} wall zones · {fmt(model.lengthM)} m</p>:<p>{error}</p>}
   <label>{k==="laminar"?"Radial cells":k==="slug"?"Axial cells":"Divisions per zone"}
     <input aria-label="Flow grids" value={grid} onChange={e=>{reset();refine(e.target.value);}}/></label>
   <div className="mf-grid">{flowFields[k].map(key=><label key={key}>{flowSettings[key][0]}
     <input type="number" step="any" value={values[key]} onChange={e=>{reset();edit({...values,[key]:e.target.value});}}/>
   </label>)}</div>
   <button className="mf-primary" onClick={run}>Calculate flow</button><p role="status">{message}</p>
   {rows.map((a,i)=><button key={i} aria-pressed={i===idx} onClick={()=>pick(i)}>Grid {a.n} · {fmt(a.inKgS)} → {fmt(a.outKgS)} kg/s</button>)}
   {r&&<>
     <p>Mass residual · {fmt((r.inKgS-r.outKgS-(r.storageKgS??0))*100/r.inKgS)}% {k==="slug"&&"including storage"}</p>
     {r.throat&&<p>Throat {fmt(r.throat.speedMs)} m/s · Δp {fmt(r.throat.deltaPa)} Pa</p>}
     {r.frontMs!=null&&<p>Front {fmt(r.frontMs)} m/s · mean gas fraction {fmt(r.voidFraction!)} · {fmt(r.frequencyHz!)} Hz · storage {fmt(r.storageKgS!)} kg/s</p>}
     {r.Re!=null&&<p>Re {fmt(r.Re)} {r.Re>2300?"· review laminar assumption":""} · Δp {fmt(r.deltaPa!)} Pa · shear {fmt(r.shearPa!)} Pa</p>}
     <p>{k==="slug"?"Void fraction":k==="laminar"?"Axial velocity · m/s":"Relative pressure · Pa"} · {fmt(low)} to {fmt(high)}</p>
     <svg viewBox="0 0 300 86" aria-label="Flow profile" width="100%"><polyline fill="none" stroke="#5ad5c5" strokeWidth="2"
       points={points.map((y,i)=>(2+296*x![i])+","+(82-78*(y-low)/(high-low||1))).join(" ")}/></svg>
     <p>{axis}</p>
     <button onClick={()=>triggerTextDownload(k+".json",JSON.stringify({revision:state.pipingRevision,scope:descriptions[k],model,inputs,levels:rows}),"application/json")}>Export flow JSON</button>
   </>}
 </>;
}
