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
   const fixed=fixedReference(l);
   if(fixed)return [row("Midpoint vs EB · mm",1000*fixed.observed,1000*fixed.eb),
     row("Midpoint with shear · mm",1000*fixed.observed,1000*fixed.total)];
   if(l.kind!=="tee")return [];
   const {mesh:m,internalPressurePa:p}=l.deck;
   const rows=[row("Mean hoop · MPa",l.result.barlowHoopMpa,p/2e6*(m.headerOdMm/m.headerWallMm-1))];
   if(prev?.kind==="tee"){
     // Compare coincident polar stations as well as peaks, which can move between grids.
     const prior=new Map(prev.result.polarHotspots.map(q=>[q.angleDeg,q]));
     for(const k of ["headerHotspotMpa","branchHotspotMpa"] as const){
       const path=l.result.polarHotspots.flatMap(q=>{
         const ref=prior.get(q.angleDeg);
         return ref?[row(k+" at "+q.angleDeg+"° vs previous",q[k],ref[k])]:[];
       });
       const worst=path.sort((a,b)=>Math.abs(b.errorPct??Infinity)-Math.abs(a.errorPct??Infinity))[0];
       if(worst)rows.push(...(worst.review?path.filter(a=>a.review):[worst]));
     }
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

/** Uniform fixed span, load normal to the +X axis. Compare the same midpoint station. */
export function fixedReference(level:Level){
 if(level.kind!=="beam")return;
 const {deck:d,result:r,n}=level;
 if(n%2||d.elements.length!==n||d.supports.length!==2||!d.supports.every(s=>s.kind==="anchor")||
    new Set(d.supports.map(s=>s.nodeIndex)).size!==2||d.supports.some(s=>s.nodeIndex>1))return;
 const a=d.nodesM[0],b=d.nodesM[1],L=Math.abs(b[0]-a[0]),e=d.elements[0];
 if(!(L>0)||a[1]!==b[1]||a[2]!==b[2]||e.corrosionAllowanceMm||e.pressurePa)return;
 const i=d.elements[n/2-1].endNode;
 const observed=r.caseResults?.find(c=>c.caseId==="SUS")?.nodeDofs[i][1];
 if(observed==null)return;
 const {areaM2:A,inertiaM4:I,gravityNYperM:w}=section(e,d.metalDensityKgM3);
 const E=d.youngsModulusPa,nu=d.poissonsRatio,G=E/(2*(1+nu));
 const m=1-2*e.wallThicknessMm/e.outerDiameterMm;
 const k=6*(1+nu)/(7+6*nu+(20+12*nu)/(m+1/m)**2);
 const eb=w*L**4/(384*E*I),shear=w*L**2/(8*k*G*A);
 return {observed,eb,shear,total:eb+shear};
}
