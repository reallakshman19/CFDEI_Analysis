import {readPressure} from "../../../../../services/openfoam-daemon/probeHistory.mjs";
import type {Vec3} from "@g3d/core-contracts";

function scalar(str:string){
 if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(str)||!Number.isFinite(+str))throw Error("Check numeric input · "+str);
 return +str;
}
export function probeRecovery(raw:string,expected:string,units:string,density:string){
 const coordinates=expected.trim()?expected.trim().split(/\r?\n/).map(row=>{
   const parts=row.trim().split(/[,\s]+/).map(scalar);
   if(parts.length!==3)throw Error("Enter three coordinates per line in requested order");
   return parts as Vec3;
 }):undefined;
 if(units!=="Pa"&&units!=="m²/s²")throw Error("Declare pressure units");
 const scale=units==="Pa"?1:scalar(density);
 if(!(scale>0))throw Error("Enter a positive constant density in kg/m³");
 const samples=readPressure(raw,coordinates);
 const first=samples[0];
 const channels=first.pressuresPa!.map((_,i)=>{
   let min=Infinity,max=-Infinity,mean=0,squares=0;
   samples.forEach((s,k)=>{
     const p=s.pressuresPa![i]*scale;
     const d=p-mean;mean+=d/(k+1);squares+=d*(p-mean);
     min=Math.min(min,p);max=Math.max(max,p);
   });
   if(!Number.isFinite(mean)||!Number.isFinite(squares))throw Error("Pressure conversion overflow");
   return {id:i,positionM:first.locationsM?.[i],minPa:min,maxPa:max,meanPa:mean,rmsFluctuationPa:Math.sqrt(squares/samples.length)};
 });
 return {identity:first.identity,units,densityKgM3:units==="Pa"?undefined:scale,channels,
   history:samples.map(p=>({sample:p.timeS,pressurePa:p.pressuresPa!.map(v=>v*scale)}))};
}

type Frame={time:number;points:Map<string,number[]>};
export const heading="side,frame,time_s,id,fx_N,fy_N,fz_N,x_m,y_m,z_m";
export const momentHeading=heading+",mx_Nm,my_Nm,mz_Nm,rx_rad,ry_rad,rz_rad";
function increments(frames:Map<number,Frame>,start=0){
 const ordered=Array.from({length:frames.size},(_,i)=>frames.get(i));
 if(ordered.length<2||ordered.some(f=>!f))throw Error("Each side needs consecutive frames starting at zero");
 const result:number[]=[];
 for(let i=1;i<ordered.length;i++){
   const a=ordered[i-1]!,b=ordered[i]!;
   if(!(b.time>a.time))throw Error("Check increasing frame times");
   if(a.points.size!==b.points.size)throw Error("Interface point count changed");
   let sum=0;
   for(const [id,x] of a.points){
     const y=b.points.get(id);
     if(!y)throw Error("Missing interface point "+id);
     for(let j=start;j<start+3;j++)sum+=.5*(x[j]+y[j])*(y[j+3]-x[j+3]);
   }
   if(!Number.isFinite(sum))throw Error("Non-finite window work");
   result.push(sum);
 }
 return result;
}
/** Signed increments, same force convention on both sides. No cancellation across windows. */
export function workAudit(raw:string){
 const [header,...rows]=raw.trim().split(/\r?\n/);
 const rotational=header.trim()===momentHeading;
 if(!rotational&&header.trim()!==heading)throw Error("Use the exact SI work header");
 const sides={CFD:new Map<number,Frame>(),FEA:new Map<number,Frame>()};
 for(const line of rows){
   const [side,index,t,id,...nums]=line.split(",").map(s=>s.trim());
   if((side!=="CFD"&&side!=="FEA")||!id||nums.length!==(rotational?12:6)||!/^\d+$/.test(index))throw Error("Check side, index, point ID and vector columns");
   const time=scalar(t),k=+index;
   const f=sides[side].get(k)??{time,points:new Map<string,number[]>()};
   if(time!==f.time||f.points.has(id))throw Error("Duplicate ID or inconsistent frame time");
   f.points.set(id,nums.map(scalar));sides[side].set(k,f);
 }
 const work=(frames:Map<number,Frame>)=>{
   const force=increments(frames);
   const couple=rotational?increments(frames,6):force.map(()=>0);
   return {force,couple,total:force.map((x,i)=>x+couple[i])};
 };
 const fluid=work(sides.CFD),structure=work(sides.FEA);
 const a=fluid.total,b=structure.total;
 if(a.length!==b.length)throw Error("Different work window counts");
 for(const [k,f] of sides.CFD)if(f.time!==sides.FEA.get(k)?.time)throw Error("CFD and FEA clocks differ");
 const windows=a.map((x,i)=>({startS:sides.CFD.get(i)!.time,endS:sides.CFD.get(i+1)!.time,cfdJ:x,feaJ:b[i],
   cfdTranslationJ:fluid.force[i],feaTranslationJ:structure.force[i],
   cfdRotationJ:fluid.couple[i],feaRotationJ:structure.couple[i],
   differenceJ:Math.abs(x-b[i]),opposite:Math.sign(x)*Math.sign(b[i])<0}));
 const abs=(v:number[])=>v.reduce((s,x)=>s+Math.abs(x),0);
 const scaleJ=Math.max(abs(a),abs(b));
 const peak=windows.reduce((v,r)=>Math.max(v,Math.abs(r.cfdJ),Math.abs(r.feaJ)),0);
 const peakError=windows.reduce((v,r)=>Math.max(v,r.differenceJ),0);
 const discrepancyJ=windows.reduce((v,r)=>v+r.differenceJ,0);
 if(!Number.isFinite(scaleJ+discrepancyJ))throw Error("Work scale overflow");
 return {rotational,cfdRotationJ:fluid.couple.reduce((s,t)=>s+t,0),feaRotationJ:structure.couple.reduce((s,t)=>s+t,0),
   scaleJ,discrepancyJ,relative:scaleJ>1e-14?discrepancyJ/scaleJ:null,peakRelative:peak>1e-14?peakError/peak:null,
   cfdJ:a.reduce((s,v)=>s+v,0),feaJ:b.reduce((s,v)=>s+v,0),reversals:windows.filter(w=>w.opposite).length,windows};
}
