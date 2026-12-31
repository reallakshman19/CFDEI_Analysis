import {cross3,type OpenFoamCaseSpec,type Vec3} from "@g3d/core-contracts";
import type {Domain} from "./flowProjection";

const inlet=.05,throat=.01667;
const taper=(angle:number)=>(inlet-throat)/2/Math.tan(angle*Math.PI/180);
export const datum=.15+taper(18),insertLength=datum+taper(8)+.2;
export const insertStations=[0,.15,datum,datum+taper(8),insertLength].map((x,i)=>({xM:x,boreM:i===2?throat:inlet}));
export const inputs={
  axial:"Axial cells",section:"Section cells",radial:"Radial cells",rho:"Water · kg/m³",
  nu:"Liquid ν · m²/s",duration:"Duration · s",step:"Max step · s",sat:"Vapour pressure · Pa",interval:"Pressure interval · s",
  air:"Gas · kg/m³",gasNu:"Gas ν · m²/s",tension:"Surface tension · N/m",jg:"Gas flux · m/s",jl:"Water flux · m/s",seed:"Perturbation · m/s"
};
export type CFDKind="insert"|"stratified";
export const settingsFor=(kind:CFDKind):Record<string,string>=>{
 const preset=kind==="insert"?{axial:96,section:4,radial:2,rho:997,nu:1.004e-6,duration:.04,step:.000025,sat:2339,interval:.001}:
 {axial:120,section:4,radial:3,rho:997.1,nu:.00098/997.1,duration:8,step:.002,air:1.18,gasNu:1.83e-5/1.18,tension:.037,jg:4.64,jl:.611,seed:0};
 return Object.fromEntries(Object.entries(preset).map(([key,n])=>[key,String(n)]));
};
export function bindFlow(d:Domain,k:CFDKind,v:Record<string,string>,revision:number){
 if(k!=="insert"&&k!=="stratified")throw Error("Unknown flow case");
 const number=(key:string)=>{
   if(!v[key]?.trim()||!Number.isFinite(+v[key]))throw Error("Check "+key);
   return Number(v[key]);
 };
 const diameter=d.zones[0].d1;
 if(d.zones.some(z=>z.d1!==diameter||z.d2!==diameter))throw Error("Use a uniform host bore for these 3D cases.");
 const insert=k==="insert";
 if(insert&&(d.zones.length!==1||Math.abs(diameter-inlet)>1e-9||Math.abs(d.lengthM-insertLength)>1e-7))
   throw Error("The reviewed insert needs one 50 mm bore span of "+insertLength.toFixed(9)+" m.");
 const regime=v.regime;
 if(insert&&regime!=="bubbly"&&regime!=="reentrant"&&regime!=="liquid")throw Error("Select the venturi regime.");
 const mesh={axialCells:number("axial"),sectionCells:number("section"),radialCells:number("radial"),
   durationS:number("duration"),maxDtS:number("step")};
 const spec:OpenFoamCaseSpec={
   caseName:k+"_"+mesh.axialCells+"_r"+revision,turbulence:"kOmegaSST",solver:insert?"interPhaseChangeFoam":"interFoam",
   domainMode:insert?"cavitation_venturi":"stratified_slug_control",kinematicViscosityM2s:number("nu"),fluidDensityKgM3:number("rho"),
   inletVelocityMs:[insert?(regime==="reentrant"?13.5:13.7)*(throat/inlet)**2:number("jg")+number("jl"),0,0]
 };
 if(insert){
   spec.cavitationVenturi={...mesh,regime:regime as "bubbly"|"reentrant"|"liquid",vapourPressurePa:number("sat"),
     pressureHistoryIntervalS:number("interval")};
 }else spec.stratifiedSlugControl={...mesh,diameterM:diameter,lengthM:d.lengthM,superficialGasMs:number("jg"),
   superficialLiquidMs:number("jl"),gasDensityKgM3:number("air"),gasNuM2s:number("gasNu"),
   surfaceTensionNm:number("tension"),perturbationMs:number("seed")};
 if(v.ramp?.trim()){
   const t=number("ramp");
   if(!(t>0&&t<mesh.durationS))throw Error("Ramp must lie inside the run duration.");
   spec.inletRampS=t;
 }
 let s=0;
 if(v.stations?.trim()){
   const locations=v.stations.split(",").map(x=>x.trim()?Number(x):NaN);
   if(locations.length!==3||locations.some((x,i)=>!(x>0&&x<d.lengthM)||(i>0&&locations[i-1]>=x)))
     throw Error("Specify three increasing interior distances from the inlet in metres.");
   spec.pressurePlanesM=locations.map(x=>x-(insert?datum:0));
 }
 const ranges=d.zones.map(z=>({id:z.id,startM:s,endM:s+=z.lengthM}));
 const up:Vec3=[0,1,0];
 const mapping={network:d.network,revision,kind:k,originM:d.origin,xAxis:d.axis,yAxis:up,zAxis:cross3(d.axis,up),
   inletLocalX:insert?-datum:0,lengthM:d.lengthM,boreM:diameter,
   stations:insert?insertStations:ranges.map(r=>({xM:r.startM,boreM:diameter})).concat([{xM:d.lengthM,boreM:diameter}]),
   patches:{...(insert?{inlet:d.inlet}:{inletWater:d.inlet,inletAir:d.inlet}),outlet:d.outlet,walls:ranges}};
 return {spec,mapping};
}

type Binding=ReturnType<typeof bindFlow>;
export type Observation={
 evidence:string;digest:string;meshDigest:string;durationS:number;maxDtS:number;rho:number;nu:number;
 vapourPressurePa?:number;intervalS?:number;gas?:number;gasNu?:number;tension?:number;seed?:number;pressureBasis?:string;kind:CFDKind;boreM:number;lengthM:number;axialCells:number;sectionCells:number;radialCells:number;
 regime?:string;throatM?:number;throatStationM?:number;jg?:number;jl?:number;
 pressure?:{xM:number;patch:string;timeS:number[];pPa:number[]}[];
 volume?:{inM3s:number;outM3s:number;storageM3s:number}
};
export function correlate(binding:Binding,o:Observation){
 const {spec,mapping:m}=binding;
 const cfg=(spec.cavitationVenturi??spec.stratifiedSlugControl)!;
 const near=(a:number,b:number)=>Number.isFinite(a)&&Math.abs(a-b)<=1e-7;
 const matches=(a:number,b:number)=>Number.isFinite(a)&&Math.abs(a-b)<=1e-9*Math.max(Math.abs(b),1e-10);
 if(!matches(o.rho,spec.fluidDensityKgM3)||!matches(o.nu,spec.kinematicViscosityM2s)||
    !matches(o.maxDtS,cfg.maxDtS)||!matches(o.durationS,cfg.durationS))
   throw Error("Source material or time controls differ.");
 if(o.kind!==m.kind||!o.evidence?.trim()||!(/^[0-9a-f]{64}$/i.test(o.digest))||
    !near(o.boreM,m.boreM)||!near(o.lengthM,m.lengthM)||cfg.axialCells!==o.axialCells||cfg.sectionCells!==o.sectionCells||cfg.radialCells!==o.radialCells)
   throw Error("Source, digest, geometry or mesh differs from the installed case.");
 if(spec.cavitationVenturi){
   if(o.pressureBasis!=="absolute Pa"||!matches(o.vapourPressurePa!,spec.cavitationVenturi.vapourPressurePa)||
      !matches(o.intervalS!,spec.cavitationVenturi.pressureHistoryIntervalS!)||o.regime!==spec.cavitationVenturi.regime||!near(o.throatM!,throat)||!near(o.throatStationM!,datum)||!o.pressure?.length)
     throw Error("Check the insert and pressure regime.");
   const traces=o.pressure.map(p=>{
     if(!Number.isFinite(p.xM)||p.patch!=="walls"||!(p.xM>=0&&p.xM<=m.lengthM)||!Array.isArray(p.timeS)||!Array.isArray(p.pPa)||
        p.pPa.length<2||p.timeS.length!==p.pPa.length||!p.pPa.every(Number.isFinite)||
        p.timeS.some((t,i)=>!Number.isFinite(t)||t<0||t>cfg.durationS+1e-9||(i>0&&t<=p.timeS[i-1])))
       throw Error("Check wall station, increasing seconds and pressure in Pa.");
     return {...p,span:m.patches.walls[0].id,meanPa:p.pPa.reduce((a,b)=>a+b,0)/p.pPa.length};
   });
   return {traces};
 }
 const s=spec.stratifiedSlugControl!,q=o.volume;
 if(!matches(o.gas!,s.gasDensityKgM3)||!matches(o.gasNu!,s.gasNuM2s)||
    !matches(o.tension!,s.surfaceTensionNm)||!matches(o.seed!,s.perturbationMs)||!near(o.jg!,s.superficialGasMs)||!near(o.jl!,s.superficialLiquidMs)||!q||
    ![q.inM3s,q.outM3s,q.storageM3s].every(Number.isFinite)||q.inM3s<=0)throw Error("Check phase flux and volume data.");
 const design=Math.PI*m.boreM**2/4*(s.superficialGasMs+s.superficialLiquidMs);
 return {inletDeviationPct:100*(q.inM3s/design-1),volumeResidualPct:100*(q.inM3s-q.outM3s-q.storageM3s)/q.inM3s};
}

/** Reduced reference with the installed inlet, sections and velocity basis. */
export function referencePath(model:Domain,b:Binding){
 const {mapping:m,spec}=b;
 if(spec.stratifiedSlugControl)return model;
 const zones=m.stations.slice(1).map((end,i)=>{
   const start=m.stations[i];
   return {id:model.walls[0],lengthM:end.xM-start.xM,d1:start.boreM,d2:end.boreM};
 });
 return {...model,zones};
}
