import {compareSigned,type Recovery} from "./signedComparison";
import {recoverSolid} from "./hexRecovery";
import type {Tee} from "./toeDistance";

type Field=Parameters<typeof recoverSolid>[1];
export function pairedGauge(level:Tee,first:Field,second:Field,method:Recovery,zeroMPa=1e-9){
 if(!Number.isFinite(zeroMPa)||zeroMPa<0)throw Error("Enter a nonnegative resolution in MPa");
 if(first.meshHash===second.meshHash||JSON.stringify(first.cells)===JSON.stringify(second.cells))throw Error("Supply two different meshes and displacement fields.");
 const reference=recoverSolid(level,first),other=recoverSolid(level,second);
 const result=compareSigned(level,reference,method);
 const check=compareSigned(level,other,method);
 const shear=(r:typeof result)=>r.samples.filter(x=>x.component==="AT"&&x.location==="surface"&&
   (x.field==="outer"||x.field==="inner"));
 const key=(s:typeof result.samples[number])=>[s.side,s.angle,s.offset,s.field].join("/");
 const paired=new Map(shear(check).map(s=>[key(s),s]));
 const rows=shear(result).map(s=>{
   const t=paired.get(key(s));
   if(!t)throw Error("Meshes must share the same exposed gauges.");
   const scale=Math.max(Math.abs(t.ref),Math.abs(s.ref));
   const nearZero=Math.max(scale,Math.abs(s.ui))<=zeroMPa;
   const station=level.result.signed?.stations.find(v=>v.angle===s.angle&&v.side===s.side&&v.offset===s.offset);
   const terms=method==="ring"?station?.shearTerms?.[s.field==="outer"?"outer":"inner"]:undefined;
   const pct=scale>zeroMPa?100*Math.abs(t.ref-s.ref)/scale:null;
   const stable=pct!==null&&pct<=5&&s.ref*t.ref>0;
   return {gauge:key(s),terms,nearZero,rawOpposite:s.opposite,shell:s.ui,first:s.ref,second:t.ref,pct,solidMPa:stable?s.ref:null,
     shellConflict:s.opposite&&!nearZero,stable};
 });
 if(rows.length!==paired.size||!rows.length)throw Error("Check exposure and face identity.");
 return {reference,result,solidReview:{headerPatches:level.result.signed?.stations.filter(s=>s.headerPatch).map(s=>({
     angle:s.angle,offset:s.offset,node:s.node,...s.headerPatch
   })),zeroMPa,method:"HEX20 AT · first field with second-mesh check, MPa",rows,
   checkMesh:other.meshHash,checkDigest:other.digest,primaryMesh:reference.meshHash,primaryDigest:reference.digest}};
}

/** Compare disjoint coarse and fine pairs. Keep the raw shell and both
 * comparisons even when a coarse sign differs. Never extrapolate a pass. */
export function seriesGauge(level:Tee,fields:Field[],method:Recovery,zeroMPa:number){
 if(fields.length!==4)throw Error("Four displacement fields required.");
 function count(field:Field){
   const n=field.deck.mesh.nCirc;
   if(typeof n!=="number"||!Number.isInteger(n)||n<=0)throw Error("Missing or invalid sector count.");
   return n;
 }
 const sorted=fields.slice().sort((a,b)=>count(b)-count(a));
 const sectors=sorted.map(count);
 if(new Set(sectors).size!==4||
    new Set(sorted.map(f=>f.meshHash)).size!==4||new Set(sorted.map(f=>JSON.stringify(f.cells))).size!==4)
   throw Error("Check sector counts and distinct meshes.");
 const fine=pairedGauge(level,sorted[0],sorted[1],method,zeroMPa);
 const coarse=pairedGauge(level,sorted[2],sorted[3],method,zeroMPa);
 const previous=new Map(coarse.solidReview.rows.map(r=>[r.gauge,r]));
 const rows=fine.solidReview.rows.map(r=>{
   const p=previous.get(r.gauge);
   if(!p)throw Error("Missing coarse gauge "+r.gauge);
   const values=[r.first,r.second,p.first,p.second];
   const nearZero=p.nearZero&&r.nearZero;
   const consistent=values.every(x=>Math.abs(x)>zeroMPa&&Math.sign(x)===Math.sign(r.first));
   const stable=r.stable&&consistent;
   return {...r,nearZero,shellConflict:r.rawOpposite&&!nearZero,stable,solidMPa:stable?r.first:null,
     trend:{values,consistent,coarsePct:p.pct,finePct:r.pct}};
 });
 return {...fine,solidReview:{...fine.solidReview,rows,sectors,method:"HEX20 AT · finest with four-mesh sign check, MPa",
   meshes:sorted.map(f=>({hash:f.meshHash,digest:f.digest}))}};
}
