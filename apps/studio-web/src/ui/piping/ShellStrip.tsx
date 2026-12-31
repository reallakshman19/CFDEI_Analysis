import {useEffect,useRef,useState,type MutableRefObject} from "react";
import type {StripJob,StripOptions,StripResult} from "@g3d/core-contracts";
import type {ViewportCanvasHandle} from "../../viewport/ViewportCanvas";
import type {Tee} from "./toeDistance";
import {triggerTextDownload} from "../eiReportExporter";
import {weldDisclosure,weldWarning} from "./weldDisclosure";

const fields=[
 ["harmonics","Fourier harmonics",16],["order","Wall order",5],["reach","Reach × √(R t)",1],
 ["neighbours","Minimum neighbours",24],["tolerance","PCG tolerance",1e-12],["maxSteps","Step limit",600]
] as const;
const initial=Object.fromEntries(fields.map(([key,,value])=>[key,String(value)]));
type Props={level:Tee;view:MutableRefObject<ViewportCanvasHandle|null>;clear:()=>void};
export function ShellStrip({level,view,clear}:Props){
 const {result:r,deck}=level,{signed,shellMotion:motion}=r;
 const [config,edit]=useState(initial),[running,busy]=useState(false);
 const [answer,show]=useState<StripResult>(),[issue,warn]=useState("");
 const [check,compare]=useState<StripResult>();
 const [index,select]=useState(0);
 const current=useRef<Worker>(),painted=useRef(false);
 function cancel(){
   current.current?.terminate();current.current=undefined;busy(false);
 }
 useEffect(()=>{
   show(undefined);compare(undefined);select(0);warn("");busy(false);painted.current=false;
   return ()=>{current.current?.terminate();current.current=undefined;};
 },[r]);
 if(!signed||!motion)return <p>Standalone shear requires graded spacing, bore pressure and relative rotation.</p>;
 const {rotationSolve,iterations,residual}=signed;
 const stations=signed.stations.filter(v=>v.angle%45===0);
 const options=Object.fromEntries(fields.map(([key])=>[key,Number(config[key])])) as StripOptions;
 function reset(){
   cancel();show(undefined);compare(undefined);warn("");select(0);
   if(painted.current)clear();
   painted.current=false;
 }
 const otherOrder=options.order===8?7:options.order+1;
 function run(checkWall=false){
   if(checkWall){cancel();compare(undefined);warn("");}else reset();
   try{
     const worker=new Worker(new URL("../../app/teeStripWorker.ts",import.meta.url),{type:"module"});
     current.current=worker;busy(true);
     worker.onmessage=(e:MessageEvent<{result?:StripResult;error?:string}>)=>{
       if(current.current!==worker)return;
       cancel();(checkWall?compare:show)(e.data.result);warn(e.data.error??"");
     };
     worker.onerror=e=>{
       if(current.current===worker){e.preventDefault();cancel();warn(e.message);}
     };
     const job:StripJob={deck,options:checkWall?{...options,order:otherOrder}:options,motion:motion!,quads:r.quadConnU32,regions:r.elemRegion,
       stations:stations.map(({node,element,side,angle,offset})=>({node,element,side,angle,offset}))};
     worker.postMessage(job);
   }catch(e){cancel();warn(String(e));}
 }
 const rows=answer?.rows.map(v=>{
   const station=stations.find(x=>x.node===v.node&&x.element===v.element);
   const originalMPa=station?.shearTerms?.[v.face].total??null;
   return {...v,originalMPa,opposite:originalMPa!==null&&originalMPa*v.shearMPa<0};
 });
 const row=rows?.[index],paired=check?.rows.find(v=>v.gauge===row?.gauge);
 const delta=paired&&row?paired.shearMPa-row.shearMPa:undefined;
 function paint(face:string){
   clear();painted.current=true;
   const band=rows?.filter(v=>v.face===face).map(({element,shearMPa:value})=>({element,value}));
   view.current?.setShellSubmodel({...r,deformScale:0,band});
 }
 function save(){
   triggerTextDownload("standalone-shear.json",JSON.stringify({
     method:"Fourier strip with shell motion and bore pressure",weldReview:weldDisclosure(level,true),
     deck,options,globalShell:{rotationSolve,iterations,residual},original:"header patch / branch ring",
     ...answer,rows,wallCheck:check?{order:otherOrder,...check}:null
   }),"application/json");
 }
 return <details>
   <summary>Standalone shell recovery</summary>
   <p className="mf-alert">{weldWarning}</p>
   <p>AT shear at 45° intervals. The strip uses shell translations and rotations at two cuts, with pressure on the bore. No solid field is used. Original stresses remain available.</p>
   <details><summary>Strip settings</summary>
     <div className="mf-grid">{fields.map(([key,label])=><label key={key}>{label}
       <input type="number" step="any" aria-label={label} value={config[key]} onChange={e=>{
         reset();edit({...config,[key]:e.target.value});
       }}/>
     </label>)}</div>
     <p>Harmonics 2–48 · wall order 2–8 · neighbours 6–128. Reach uses each pipe’s mean radius and wall. Check sensitivity to the cut locations.</p>
   </details>
   {running?<button onClick={cancel}>Cancel recovery</button>:<button onClick={()=>run()}>Run standalone recovery</button>}
   {issue&&<p className="mf-alert" role="alert">{issue}</p>}
   {answer&&rows&&row&&<>
     <p data-testid="strip-status" role="status">Strip PCG · {answer.iterations} iterations · relative residual {answer.residual.toExponential(3)}<br/>
       {rows.length} surface readings · {answer.buried.length} buried · {rows.filter(v=>v.opposite).length} opposite signs vs original</p>
     {!answer.converged&&<p className="mf-alert">Strip residual exceeds tolerance. These results are unconverged.</p>}
     <p>Header cut {(answer.headerReachM*1000).toFixed(2)} mm · branch cut {(answer.branchReachM*1000).toFixed(2)} mm. Check wall order and cut location. A small residual does not establish stress accuracy.</p>
     <label>Surface gauge<select aria-label="Strip gauge" value={index} onChange={e=>{
       const i=Number(e.target.value);select(i);if(painted.current)paint(rows[i].face);
     }}>{rows.map((v,i)=><option key={v.gauge} value={i}>{v.gauge}{v.opposite?" · sign change":""}</option>)}</select></label>
     <p data-testid="strip-reading">Strip AT {row.shearMPa.toPrecision(7)} MPa<br/>
       Original AT {row.originalMPa?.toPrecision(7)??"unavailable"} MPa<br/>
       ∂T uA {(row.dTuA*1e6).toPrecision(6)} + ∂A uT {(row.dAuT*1e6).toPrecision(6)} µstrain</p>
     {row.opposite&&<p className="mf-alert">Opposite signs. Review both recoveries independently.</p>}
     {!check&&!running&&<button onClick={()=>run(true)}>Compare wall order {otherOrder}</button>}
     {check&&paired&&delta!==undefined&&<p data-testid="wall-check">
       Wall order {otherOrder} · {paired.shearMPa.toPrecision(7)} MPa<br/>
       Change from order {options.order} · {delta.toPrecision(6)} MPa<br/>
       {check.iterations} iterations · residual {check.residual.toExponential(3)}
       {!check.converged&&<strong className="mf-alert"> · Comparison unconverged</strong>}
       {paired.shearMPa*row.shearMPa<0&&<strong className="mf-alert"> · Sign reverses with order</strong>}
     </p>}
     <button onClick={()=>paint(row.face)}>Plot {row.face} strip AT</button>
     <button onClick={()=>{clear();painted.current=false;}}>Clear strip plot</button>
     <p>Red positive · blue negative · grey unsampled. Buried outer points have no free surface.</p>
     <button onClick={save}>Export standalone shear</button>
   </>}
 </details>;
}
