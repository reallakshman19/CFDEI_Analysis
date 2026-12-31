import {compareSigned,type Recovery} from "./signedComparison";
import {recoverSolid} from "./hexRecovery";
import type {Tee} from "./toeDistance";

type Field=Parameters<typeof recoverSolid>[1];
export function pairedGauge(level:Tee,first:Field,second:Field,method:Recovery){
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
   const pct=scale>1e-9?100*Math.abs(t.ref-s.ref)/scale:null;
   const stable=pct!==null&&pct<=5&&s.ref*t.ref>0;
   return {gauge:key(s),shell:s.ui,first:s.ref,second:t.ref,pct,solidMPa:stable?s.ref:null,
     shellConflict:s.opposite,stable};
 });
 if(rows.length!==paired.size||!rows.length)throw Error("Check exposure and face identity.");
 return {reference,result,solidReview:{method:"HEX20 AT · first field with second-mesh check, MPa",rows,
   checkMesh:other.meshHash,checkDigest:other.digest,primaryMesh:reference.meshHash,primaryDigest:reference.digest}};
}
