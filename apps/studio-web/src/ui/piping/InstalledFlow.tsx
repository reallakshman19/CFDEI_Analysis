import {residenceScale} from "./residenceStudy";
import {PhaseAudit} from "./PhaseAudit";
import {useRef,useState} from "react";
import {bindFlow,referencePath,correlate,inputs,insertLength,settingsFor,type Observation,type CFDKind} from "./installedDomain";
import {evaluateFlow,flowSettings,type Params,type Domain} from "./flowProjection";
import {triggerTextDownload} from "../eiReportExporter";

function History({times,values}:{times:number[];values:number[]}){
 const low=values.reduce((a,b)=>Math.min(a,b)),high=values.reduce((a,b)=>Math.max(a,b));
 return <>
   <svg aria-label="Wall pressure history" viewBox="0 0 300 76" width="100%">
     <polyline fill="none" stroke="#53d9cc" strokeWidth="2" points={values.map((y,i)=>
       (2+296*(times[i]-times[0])/(times.at(-1)!-times[0]))+","+(73-70*(y-low)/(high-low||1))).join(" ")}/>
   </svg>
   <p>{times[0]}–{times.at(-1)} s · {low.toFixed(1)} to {high.toFixed(1)} Pa</p>
 </>;
}
const extra=["c0","drift","period","amplitude"] as const;
type Props={model:Domain;revision:number;stored?:Record<string,string>;store:(v:Record<string,string>)=>void};
export function InstalledFlow({model,revision,stored,store}:Props){
 const [v,set]=useState<Record<string,string>>(stored??{kind:""}),[msg,say]=useState("");
 const [source,accept]=useState<Observation>();
 const [cycles,setCycles]=useState("");
 const current=useRef(0);
 const k=v.kind as CFDKind;
 const insert=k==="insert";
 const change=(next:Record<string,string>)=>{current.current++;set(next);say("");accept(undefined);};
 const edit=(key:string,text:string)=>change({...v,[key]:text});
 const binding=()=>bindFlow(model,k,v,revision);
 const sizeRun=()=>{
   try{
     const n=Number(cycles);
     if(!(n>0&&Number.isFinite(n)))throw Error("Enter a positive number of residence times.");
     const scale=residenceScale(binding());
     const interval=Number(insert?v.interval:v.step);
     const target=n*scale.seconds+Number(v.ramp||0);
     const duration=Math.ceil(target/interval)*interval;
     if(!(interval>0&&Number.isFinite(duration)))throw Error("Check the time interval.");
     change({...v,duration:String(duration)});
     say("Nominal residence "+scale.seconds.toPrecision(6)+" s. Duration includes the ramp and rounds up to the next interval."+
       (insert&&duration/interval>129?" Increase the pressure interval to limit output to 129 intervals.":""));
   }catch(e){say(String(e));}
 };
 const download=async()=>{
   const ticket=++current.current;
   try{
     const {spec,mapping}=binding();
     const {exportFlow}=await import("../../app/installedFoam");
     if(ticket!==current.current)return;
     const cells=exportFlow(spec,mapping);
     say(cells+" cells · exported with installed-boundaries.json");
   }catch(e){if(ticket===current.current)say(String(e));}
 };
 const read=async(file:File)=>{
   const ticket=++current.current;accept(undefined);
   try{
     const data:Observation=JSON.parse(await file.text());
     if(ticket!==current.current)return;
     const bound=binding();correlate(bound,data);
     const {compareMesh}=await import("../../app/installedFoam");
     await compareMesh(bound.spec,data.meshDigest);
     if(ticket!==current.current)return;
     accept(data);say("Mesh matched · "+data.evidence);
   }catch(e){if(ticket===current.current)say(String(e));}
 };
 const reference=()=>{
   try{
     const b=binding(),s=b.spec,g=s.stratifiedSlugControl;
     const path=referencePath(model,b);
     const opts:Params={rho:s.fluidDensityKgM3,speed:s.inletVelocityMs[0],mu:s.kinematicViscosityM2s*s.fluidDensityKgM3,
       gas:+v.air,jg:+v.jg,jl:+v.jl,c0:+v.c0,drift:+v.drift,period:+v.period,amplitude:+v.amplitude,time:+v.duration};
     if(g&&extra.some(key=>!v[key]?.trim()))throw Error("Review drift and transport settings.");
     const row=evaluateFlow(path,g?"slug":"venturi",+v.axial,opts);
     const residual=100*(row.inKgS-row.outKgS-(row.storageKgS??0))/row.inKgS;
     const scope=g?"Prescribed drift flux, includes inventory":"Ideal single-phase Bernoulli, divisions per zone";
     const inputs=g?opts:{rho:opts.rho,speed:opts.speed};
     triggerTextDownload("reduced.json",JSON.stringify({scope,path,inputs,row,residual}),"application/json");
     say("Reduced mass residual "+residual.toPrecision(4)+"% · "+scope);
   }catch(e){say(String(e));}
 };
 const result=source&&correlate(binding(),source);
 return <details>
   <summary>3D flow · OpenFOAM</summary>
   <p>Export in the local flow frame with global Y up. This separate solver setup replaces the reduced-flow inputs. Run externally and compare a source record below.</p>
   <label>Topology<select aria-label="3D flow case" value={v.kind} onChange={e=>{
     const kind=e.target.value as CFDKind;
     change(kind?{kind,regime:"bubbly",...settingsFor(kind)}:{kind:""});
   }}>
     <option value="">Choose geometry</option><option value="insert">Venturi insert · 50 / 16.67 mm</option>
     <option value="stratified">Stratified circular pipe</option>
   </select></label>
   {k&&<>
     {insert?<><p>Hydraulic insert only. Host length {insertLength.toFixed(9)} m, contraction 18°, diffuser 8°. No structural mass inferred.</p>
       <label>Throat / absolute outlet<select value={v.regime} onChange={e=>edit("regime",e.target.value)}>
         <option value="bubbly">13.7 m/s · 40 kPa</option><option value="reentrant">13.5 m/s · 90 kPa</option>
         <option value="liquid">13.7 m/s · 300 kPa</option>
       </select></label></>:<p>Stratified half-section inlets. No imposed slug or slip correlation.</p>}
     <div className="mf-grid">{Object.keys(settingsFor(k)).map(key=><label key={key}>{inputs[key as keyof typeof inputs]}
       <input type="number" step="any" aria-label={"CFD "+key} value={v[key]??""} onChange={e=>edit(key,e.target.value)}/>
     </label>)}</div>
     {!insert&&2*Math.max(+v.jg,+v.jl)*+v.step*+v.axial/model.lengthM>.5&&<p className="mf-alert">Inlet Courant number exceeds 0.5. Set maximum step to {Math.floor(2.5e8*model.lengthM/(+v.axial*Math.max(+v.jg,+v.jl)))/1e9} s or less.</p>}
     <p>Local +X · {model.axis.join(" / ")}<br/>{insert?"inlet":"inletAir + inletWater"} → {model.inlet}<br/>outlet → {model.outlet}<br/>walls · {model.walls.length} host spans</p>
     <label>Linear inlet ramp · s<input aria-label="Inlet ramp" type="number" step="any" placeholder="Blank keeps original inlet"
       value={v.ramp??""} onChange={e=>edit("ramp",e.target.value)}/></label>
     {v.ramp?.trim()&&<p>OpenFOAM starts at rest and ramps both inlet velocities to their specified values. Reduced and empirical checks use the plateau only.</p>}
     <label>Pressure stations from inlet · m<input aria-label="Pressure stations" value={v.stations??""}
       placeholder="Three distances, optional" onChange={e=>edit("stations",e.target.value)}/></label>
     <details>
       <summary>Size the run by residence time</summary>
       <label>Residence times after ramp<input type="number" step="any" value={cycles} onChange={e=>{setCycles(e.target.value);say("");}}/></label>
       <button onClick={sizeRun}>Calculate duration</button>
       <p>Uses installed volume and design flow. Check station drift in the imported histories.</p>
     </details>
     <button onClick={()=>store(v)}>Store CFD inputs</button>
     <button onClick={download}>Export OpenFOAM TAR</button>
     <details><summary>Reduced mass check</summary>
       <p>Same section and inlet settings. {insert?"Ideal single-phase flow, axial divisions per zone.":"Prescribed drift transport over the specified duration with inventory."} This does not measure external solver mass balance.</p>
       {!insert&&<div className="mf-grid">{extra.map(key=><label key={key}>{flowSettings[key][0]}
         <input type="number" step="any" aria-label={"Reference "+key} value={v[key]??""} onChange={e=>edit(key,e.target.value)}/>
       </label>)}</div>}
       <button onClick={reference}>Export reduced check</button>
     </details>
     <details><summary>External record format</summary>
       <p>Use SI. Record the archive digest and exact UTF-8 blockMeshDict digest as SHA-256. The template includes current conditions and no measured results.</p>
       <button onClick={()=>{
         try{
           const {mapping:m,spec}=binding(),c=(spec.cavitationVenturi??spec.stratifiedSlugControl)!;
           const g=spec.stratifiedSlugControl;
           triggerTextDownload("external-record.json",JSON.stringify({kind:k,evidence:"",digest:"",meshDigest:"",
             lengthM:m.lengthM,boreM:m.boreM,axialCells:c.axialCells,sectionCells:c.sectionCells,radialCells:c.radialCells,
             durationS:c.durationS,maxDtS:c.maxDtS,rho:spec.fluidDensityKgM3,nu:spec.kinematicViscosityM2s,
             ...g?{gas:g.gasDensityKgM3,gasNu:g.gasNuM2s,tension:g.surfaceTensionNm,seed:g.perturbationMs,jg:g.superficialGasMs,jl:g.superficialLiquidMs,
               volume:{inM3s:null,outM3s:null,storageM3s:null}}:
             {regime:v.regime,vapourPressurePa:+v.sat,intervalS:+v.interval,throatM:m.stations[2].boreM,throatStationM:m.stations[2].xM,
               pressureBasis:"absolute Pa",pressure:[{patch:"walls",xM:null,timeS:[],pPa:[]}]}
           },null,2),"application/json");
         }catch(e){say(String(e));}
       }}>Download input template</button>
     </details>
     <PhaseAudit key={JSON.stringify([revision,v])} binding={binding}/>
     <label>External history JSON<input type="file" accept=".json" onChange={e=>{
       const file=e.target.files?.[0];if(file)void read(file);e.target.value="";
     }}/></label>
     <p role="status">{msg}</p>
     {result&&<>
       <p>Mesh SHA-256 matched. Verify the source archive separately. Field coverage remains subject to review.</p>
       {result.traces?.map((p,i)=><div key={i}><strong>Wall at {p.xM.toFixed(5)} m · {p.meanPa.toFixed(1)} Pa absolute mean</strong>
         <History times={p.timeS} values={p.pPa}/></div>)}
       {result.volumeResidualPct!==undefined&&<p>Volume residual {result.volumeResidualPct.toPrecision(5)}%. Inlet vs circular area {result.inletDeviationPct.toFixed(3)}%. Phase mass and pressure are unavailable from volume flux alone.</p>}
       <button onClick={()=>triggerTextDownload("correlation.json",JSON.stringify({...binding(),source,result}),"application/json")}>Export correlation</button>
     </>}
   </>}
 </details>;
}
