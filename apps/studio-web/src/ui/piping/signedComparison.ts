import {solidLocation,type SolidLocation} from "./solidGauge";
export type Recovery="reference"|"curved"|"corner"|"director"|"patch"|"ring";
import {physicalDeck,verifyCoordinates} from "./independentStations";
import type {Tee} from "./toeDistance";
import type {Vec3} from "@g3d/core-contracts";
import {normalized} from "./TeeReference";

type Point=SolidLocation&{side:"header"|"branch";angle:number;offset:number;point:Vec3;outer:Vec3;inner:Vec3};
export type FaceReference={deck:Tee["deck"];axes:"axial-normalCrossAxial";weight:"equal"|"area";
  kind?:"solid"|"shell";method:string;meshHash:string;digest:string;rows:Point[]};

export function compareSigned(level:Tee,file:FaceReference,recovery:Recovery="reference"){
 const signed=level.result.signed;
 if(!signed||!level.deck.rightHand||!file.deck.rightHand||file.axes!=="axial-normalCrossAxial"||
   !["area","equal"].includes(file.weight)||!file.method?.trim()||
   ![file.meshHash,file.digest].every(s=>/^[0-9a-f]{64}$/i.test(s))||
   normalized(physicalDeck(file.deck))!==normalized(physicalDeck(level.deck)))
   throw Error("Check load, geometry, axes and reference method.");
 if(file.kind!==undefined&&file.kind!=="shell"&&file.kind!=="solid")throw Error("Unknown reference type.");
 if(!Array.isArray(file.rows)||file.rows.length!==32)throw Error("Expect 32 signed gauges.");
 const keys=new Set<string>();
 const samples=file.rows.flatMap(a=>{
   const {side,angle,offset}=a,id=[side,angle,offset].join("/");
   if(!["header","branch"].includes(side)||!Number.isFinite(angle)||angle%45!==0||
     ![.4,1].includes(offset)||keys.has(id)||
     ![a.outer,a.inner].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)))
     throw Error("Check face components and unique gauges.");
   keys.add(id);
   const pair=file.rows.filter(p=>p.side===side&&p.angle===angle).sort((l,r)=>l.offset-r.offset);
   verifyCoordinates(level.deck,{side,angle,positionsM:pair.map(p=>p.point),rawMPa:pair.map(p=>Math.hypot(...p.outer))});
   const station=signed.stations.find(x=>x.side===side&&x.angle===angle&&x.offset===offset);
   const native=station?.cylinder;
   if(!native)throw Error("No matching cylinder gauge.");
   const solid=file.kind==="solid";
   if(!solid&&("outerState" in a||"innerState" in a))throw Error("Identify solid references explicitly.");
   const outer=solid?solidLocation(level.deck.mesh,a,"outer"):"shell";
   const inner=solid?solidLocation(level.deck.mesh,a,"inner"):"shell";
   const m=a.outer.map((v,j)=>(v+a.inner[j])/2),b=a.outer.map((v,j)=>(v-a.inner[j])/2);
   const values={membrane:m,bending:b,outer:a.outer,inner:a.inner};
   return (Object.keys(values) as (keyof typeof values)[]).flatMap(field=>values[field].map((ref,k)=>{
     const location=field==="outer"?outer:field==="inner"?inner:
       outer==="buried"||inner==="buried"?"buried":"derived";
     const v=native[field],ui=recovery==="ring"?(side==="branch"?station.ring:station.gradients?.patch)?.[field][k]:recovery==="director"||recovery==="patch"?station.gradients?.[recovery][field][k]:v[recovery==="curved"?"curved":recovery==="corner"?"corner":file.weight==="equal"?"equal":"mean"][k];
     if(ui===undefined||!Number.isFinite(ui))throw Error(station.gradientIssue??"Signed recovery unavailable.");
     const delta=ui-ref,pct=ref===0?null:100*delta/Math.abs(ref);
     return {side,angle,offset,field,component:["AA","TT","AT"][k],ui,ref,delta,pct,
       location,opposite:ui*ref<0,mixed:v.min[k]<0&&v.max[k]>0};
   }));
 });
 const ordered=samples.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
 const direct=ordered.filter(s=>s.location==="surface"||s.location==="shell");
 const buried=ordered.filter(s=>s.location==="buried"&&(s.field==="outer"||s.field==="inner"));
 return {recovery,samples:ordered,exposed:direct.length,buried:buried.length,
   directWithin:direct.filter(x=>x.pct!==null&&Math.abs(x.pct)<=5).length,
   directOpposite:direct.filter(x=>x.opposite).length,opposite:samples.filter(x=>x.opposite).length,
   within:samples.filter(x=>x.pct!==null&&Math.abs(x.pct)<=5).length,
   zero:samples.filter(x=>x.pct===null).length};
}
