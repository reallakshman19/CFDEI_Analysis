import {weldDisclosure} from "./weldDisclosure";
import {physicalDeck,verifyCoordinates,type StationPair} from "./independentStations";
import {useRef,useState} from "react";
import {toeDistance,type Tee} from "./toeDistance";
import {triggerTextDownload} from "../eiReportExporter";


type Sample=StationPair&{angle:number;side:"header"|"branch";s04:number;s10:number;mpa:number};
type Signed={point:number;element:number;facetAxes:number[][];membraneMPa:number[];outerBendingMPa:number[]};
type Reference={independent?:boolean;meshHash?:string;points?:number;faces?:number;signed?:Signed[];basis?:"mesh-edges";deck:Tee["deck"];method:string;digest:string;rows:Sample[]};
export const normalized=(value:unknown)=>JSON.stringify(value,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?
 Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);

export function compareTee(l:Tee,file:Reference){
 const other=file.independent===true;
 if(other&&(!/^[0-9a-f]{64}$/i.test(file.meshHash??"")||file.signed||file.basis!=="mesh-edges"||
   ![file.points,file.faces,file.deck.mesh.nCirc].every(n=>Number.isSafeInteger(n)&&n!>0)))
   throw Error("Check independent mesh and sampling basis.");
 const key=(d:Tee["deck"])=>normalized(other?physicalDeck(d):d);
 if(!file.method?.trim()||!(/^[0-9a-f]{64}$/i.test(file.digest))||key(l.deck)!==key(file.deck))
   throw Error("Check source, shell geometry, material and pressure.");
 if(file.basis!==undefined&&file.basis!=="mesh-edges")throw Error("Unknown sampling basis.");
 const distances=toeDistance(l);
 if(file.signed){
   const vector=(v:number[])=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
   if(file.signed.length!==16||new Set(file.signed.map(s=>s.point)).size!==16||
      file.signed.some(s=>!Number.isInteger(s.element)||s.element<0||s.element>=l.result.quadCount||
      !Array.from(l.result.quadConnU32.slice(4*s.element,4*s.element+4)).includes(s.point)||
      !vector(s.membraneMPa)||!vector(s.outerBendingMPa)||s.facetAxes.length!==3||!s.facetAxes.every(vector)))
     throw Error("Reference facet or signed stress is missing.");
 }
 const seen=new Set<string>();
 if(file.rows.length!==16)throw Error("Supply eight angles per side.");
 return file.rows.map(sample=>{
   const {side,angle,s04,s10,mpa}=sample;
   if(other)verifyCoordinates(l.deck,sample);
   const id=side+" "+angle;
   const h=l.result.polarHotspots.find(x=>Math.abs(x.angleDeg-angle)<1e-5);
   if(!h||!["header","branch"].includes(side)||seen.has(id)||![angle,s04,s10,mpa].every(Number.isFinite)||
      angle<0||angle>=360||angle%45||s04<0||s10<0||mpa<=0)throw Error("Check position or stress at "+id);
   seen.add(id);
   if(Math.abs(mpa-Math.max(s04,1.67*s04-.67*s10))>1e-4*Math.max(1,mpa))throw Error("Check hotspot extrapolation at "+id);
   const measured=distances.find(x=>x.side===side&&Math.abs(x.angle-angle)<1e-5)!;
   const [ui04,ui10,ui]=file.basis==="mesh-edges"?[measured.s04,measured.s10,measured.mpa]:side==="header"?[h.header04tMpa,h.header10tMpa,h.headerHotspotMpa]:
     [h.branch04tMpa,h.branch10tMpa,h.branchHotspotMpa];
   if(![ui04,ui10,ui].every(Number.isFinite))throw Error("Missing shell samples.");
   const stationErrors=[s04,s10].map((s,i)=>s>0?100*((i?ui10:ui04)/s-1):null);
   return {angle,side,s04,s10,mpa,measured,stationErrors,rawMPa:sample.rawMPa,ui04,ui10,ui,errorPct:100*(ui-mpa)/mpa};
 });
}

export function TeeReference({level}:{level:Tee}){
 const [report,set]=useState<{file:Reference;rows:ReturnType<typeof compareTee>;level:Tee}>(),[issue,say]=useState("");
 let paths:ReturnType<typeof toeDistance>=[],warning="";
 try{paths=toeDistance(level);}catch(e){warning=String(e);}
 const deviation=100*Math.max(...paths.flatMap(p=>[Math.abs(p.ring04/.4-1),Math.abs(p.ring10-1)]));
 const ticket=useRef(0);
 const read=async(f:File)=>{
   const id=++ticket.current;set(undefined);say("");
   try{
     const file=JSON.parse(await f.text());
     if(id===ticket.current)set({file,level,rows:compareTee(level,file)});
   }catch(e){if(id===ticket.current)say(String(e));}
 };
 const rows=report?.level===level?report.rows:undefined;
 return <>
   {paths.length>0&&<p className={deviation>1?"mf-alert":"mf-note"}>
     {level.deck.stationLayout??"Original"} · maximum station error {deviation.toPrecision(4)}% over {paths.length*2} positions.
     {deviation>1&&" Review mesh spacing before using stresses."}
     {level.deck.stationLayout==="graded"&&" Header diagonals are sensitive to drilling stiffness. Compare independent results before use."}
   </p>}
   {warning?<p>{warning}</p>:<details>
     <summary>Measured weld paths · {paths.length} samples</summary>
     <p>Ring positions in wall thicknesses. MPa interpolated along facet edges at 0.4t and 1.0t. Coarse intervals and the shared toe node can bias interpolation. No fatigue qualification.</p>
     <button onClick={()=>triggerTextDownload("distances.json",JSON.stringify({weldReview:weldDisclosure(level),deck:level.deck,paths}),"application/json")}>Export measured paths</button>
     {paths.map(p=><p key={p.side+p.angle}>{p.side} {+p.angle.toFixed(2)}° · {p.ring04.toFixed(3)}t / {p.ring10.toFixed(3)}t<br/>
       {p.s04.toFixed(2)} / {p.s10.toFixed(2)} → {p.mpa.toFixed(2)} MPa</p>)}
   </details>}
   <details>
   <summary>Compare independent shell paths</summary>
   <p>Template uses mesh-edge interpolation at 0.4t and 1.0t every 45° in MPa. Files without a basis compare raw ring values only. Check the reference digest separately. This comparison does not establish mesh convergence.</p>
   <button onClick={()=>triggerTextDownload("shell-input.json",JSON.stringify({weldReview:weldDisclosure(level),basis:"mesh-edges",deck:level.deck,method:"",digest:"",
     rows:["header","branch"].flatMap(side=>Array.from({length:8},(_,i)=>({angle:i*45,side,s04:null,s10:null,mpa:null})))}),"application/json")}>Reference template</button>
   <label>Shell reference JSON<input type="file" accept=".json" onChange={e=>{
     const file=e.target.files?.[0];if(file)void read(file);e.target.value="";
   }}/></label>
   <p role="status">{issue}</p>
   {rows&&report&&<>
    <p>{report.file.basis?"Interpolated":"Raw rings"} · {report.file.method} · {rows.filter(r=>Math.abs(r.errorPct)<=5).length}/16 within 5% · hotspot MPa</p>
    {report.file.independent&&<details open>
      <summary>Independent mesh · {report.file.points} nodes · {report.file.faces} faces</summary>
      <p>{rows.flatMap(r=>r.stationErrors).filter(x=>x!=null&&Math.abs(x)<=5).length}/32 station values within 5% · coordinates checked to 1%</p>
      <p>0.4t / 1.0t · corner MPa on reference mesh · change from reconstructed reference to UI</p>
      {rows.map(r=><p key={r.side+r.angle}>{r.side} {r.angle}° · {r.rawMPa?.map(v=>v.toFixed(2)).join(" / ")} · {r.stationErrors.map(v=>v==null?"n/a":v.toFixed(2)+"%").join(" / ")}</p>)}
    </details>}
    <button onClick={()=>triggerTextDownload("paths.json",JSON.stringify({weldReview:weldDisclosure(level),deck:level.deck,reference:report.file,rows}),"application/json")}>Export path comparison</button>
    {report.file.signed&&<details>
      <summary>Signed reference components · MPa</summary>
      <p>Local xx / yy / xy, per reference facet. Plus-face bending adds to membrane. The solver returns equivalent stress only.</p>
      {report.file.signed.map(s=><p key={s.point}>Element {s.element} · node {s.point} (zero-based)<br/>
        Membrane {s.membraneMPa.map(x=>x.toFixed(2)).join(" / ")}<br/>
        Bending {s.outerBendingMPa.map(x=>x.toFixed(2)).join(" / ")}</p>)}
    </details>}
    <table><thead><tr><th>Path</th><th>UI</th><th>Ref</th><th>Δ %</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.side+r.angle}><td>{r.side[0].toUpperCase()} {r.angle}°</td>
      <td>{r.ui.toFixed(2)}</td><td>{r.mpa.toFixed(2)}</td><td>{r.errorPct.toFixed(2)}{Math.abs(r.errorPct)>5?" ⚠":""}</td></tr>)}</tbody></table>
   </>}
 </details></>;
}
