import {ASME_MATERIALS_DB,evaluateAsmeMaterialAtTemp,type PipingNetworkSpec as Net,type InstalledLayout} from "@g3d/core-contracts";
export function sourceMaterial(v:Record<string,string>){
 if(!v.grade)return;
 const grade=ASME_MATERIALS_DB.find(g=>g.id===v.grade);
 if(!grade||!v.tempC?.trim()||!Number.isFinite(+v.tempC))throw Error("Select a known grade and temperature.");
 const r=evaluateAsmeMaterialAtTemp(grade.id,+v.tempC);
 const warnings=r.tempWarning??(+v.tempC<grade.rows[0].tempC||+v.tempC>grade.rows.at(-1)!.tempC?"Outside tabulated range, check clamped data.":undefined);
 return {source:"Local ASME material table",grade:grade.id,spec:grade.specName,tempC:+v.tempC,warnings,
   youngsModulusPa:r.youngsModulusPa,metalDensityKgM3:grade.densityKgM3,poissonsRatio:grade.poissonsRatio,
   thermalAlphaPerK:r.alphaMeanPerK,allowableScPa:r.b313ColdScPa,allowableShPa:r.b313HotShPa};
}
export function sourceRecords(net:Net,l:InstalledLayout,v:Record<string,string>){
 const evidence=(id:string)=>v["source:"+id]?.trim()||v.basis?.trim();
 const parts=net.nodes.flatMap(n=>n.installed?[{
   id:n.id,label:n.label,kind:n.kind,dimensions:n.installed,dimensionSource:n.installed.reference,
   source:evidence(n.id),basis:n.kind==="elbow"?"curved tube":"rigid · inclusive mass",
   ports:l.bodies.get(n.id)?.ports
 }]:[]);
 const supports=net.nodes.flatMap(n=>(n.supports??[]).map(s=>({
   id:s.id,node:n.id,host:s.hostSegmentId,law:s.family,source:evidence(s.id),record:s
 })));
 const spans=net.segments.map(s=>({id:s.id,source:s.sectionSource,odMm:s.outerDiameterMm,wallMm:s.wallThicknessMm}));
 const missing=[...parts,...supports,...spans].filter(x=>!x.source?.trim()).map(x=>x.id);
 return {parts,supports,spans,missing,material:sourceMaterial(v)??{source:v.basis,grade:"manual"}};
}

type Entry={axes:number[][];flatSide?:number[];kind:string;odMm:number[];wallMm:number[];sizeMm:number;branchMm?:number;bodyOdMm?:number;
 dimensionRef:string;source:string;massKg:number;cgMm:number[]};
/** Project library rows match an installed part in its ordered face frame. CG is global. */
export function resolveRows(net:Net,l:InstalledLayout,entries:Record<string,Entry>){
 const fields:Record<string,string>={},issues:string[]=[];
 for(const n of net.nodes){
   const part=n.installed,body=l.bodies.get(n.id);
   if(!part||!body||part.kind==="elbow")continue;
   const row=entries[n.id];
   if(!row||row.kind!==part.kind||row.dimensionRef!==part.reference||row.sizeMm!==part.sizeMm||
      JSON.stringify(row.flatSide)!==JSON.stringify(part.flatSide)||
      JSON.stringify(row.axes)!==JSON.stringify(body.ports.map(p=>p.outward))||
      row.branchMm!==part.branchMm||row.bodyOdMm!==part.bodyOdMm||!row.source?.trim()||
      !Number.isFinite(row.massKg)||row.massKg<0||row.cgMm?.length!==3||!row.cgMm.every(Number.isFinite)||
      row.odMm?.length!==body.ports.length||row.wallMm?.length!==body.ports.length||
      body.ports.some((p,i)=>p.odMm!==row.odMm[i]||p.wallMm!==row.wallMm[i])){
     issues.push(n.label+" · check ID, dimensions, mass and source");continue;
   }
   fields["source:"+n.id]=row.source;
   [row.massKg,...row.cgMm].forEach((x,i)=>fields[n.id+":"+i]=String(x));
 }
 return {fields,issues};
}
export function projectRows(net:Net,l:InstalledLayout,v:Record<string,string>){
 return Object.fromEntries(net.nodes.filter(n=>n.installed&&n.kind!=="elbow"&&l.bodies.has(n.id)).map(n=>{
   const p=l.bodies.get(n.id)!.ports,f=n.installed!;
   const num=(i:number)=>v[n.id+":"+i]?.trim()?Number(v[n.id+":"+i]):null;
   return [n.id,{kind:f.kind,sizeMm:f.sizeMm,branchMm:f.branchMm,bodyOdMm:f.bodyOdMm,
     axes:p.map(x=>x.outward),flatSide:f.flatSide,odMm:p.map(x=>x.odMm),wallMm:p.map(x=>x.wallMm),dimensionRef:f.reference,
     massKg:num(0),cgMm:[num(1),num(2),num(3)],source:v["source:"+n.id]?.trim()||v.basis?.trim()}];
 }));
}
