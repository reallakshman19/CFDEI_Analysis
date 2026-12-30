import type {Level} from "./meshStudies";
import {section} from "./assembly";

export function comparisons(levels:Level[]){
 return levels.flatMap((l,i)=>{
   const prev=levels[i-1];
   const row=(quantity:string,value:number,reference:number)=>{
     const delta=reference===0?value===0?0:null:(value/reference-1)*100;
     const errorPct=delta!==null&&Number.isFinite(delta)?delta:null;
     return {grid:l.n,quantity,value,reference,errorPct,review:errorPct===null||Math.abs(errorPct)>2};
   };
   if(l.kind==="beam"&&l.refHz)return [l.refHz,l.refHz*(4.694091132974/1.875104068712)**2].map((f,k)=>
      row("Pair "+(k+1)+" vs EB · Hz",l.result.coldModesHz[2*k],f));
   if(l.kind!=="tee")return [];
   const {mesh:m,internalPressurePa:p}=l.deck;
   const rows=[row("Mean hoop · MPa",l.result.barlowHoopMpa,p/2e6*(m.headerOdMm/m.headerWallMm-1))];
   if(prev?.kind==="tee"){
     for(const k of ["maxHeaderHotspotMpa","maxBranchHotspotMpa","maxVonMisesMpa","maxDispMm"] as const)
       rows.push(row(k+" vs previous",l.result[k],prev.result[k]));
   }
   return rows;
 });
}
export function memberSections(level?:Level){
 if(level?.kind!=="beam")return;
 return level.deck.elements.map(e=>({id:e.id,...section(e,level.deck.metalDensityKgM3)}));
}
