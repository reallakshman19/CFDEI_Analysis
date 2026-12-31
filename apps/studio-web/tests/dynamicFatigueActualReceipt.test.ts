import {it,expect} from "vitest";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {evaluateDynamicGaugeFatigue} from "../../../packages/solver-fea/src/dynamicGaugeFatigue";
import type {SurfaceTractionDynamicResult} from "@g3d/core-contracts";
it("actual WASM signed weld-line history with same exact gauges, independent four-point ranges",()=>{
 const root=process.env.CA_E_OUTPUT;if(!root)return;
 const d=resolve(root,"weldline"),read=(name:string)=>JSON.parse(readFileSync(resolve(d,name),"utf8"));
 const h=read("history.json"),s=read("settings.json"),out=read("wasm-response.json");
 const r:SurfaceTractionDynamicResult={...out,history:h,settings:s,sourceDtS:h.frames[1].timeS-h.frames[0].timeS,sourceConservation:[],limitations:["synthetic exact fixture"]};
 const result=evaluateDynamicGaugeFatigue(r,read("gauge-settings.json"));
 const a=result.toeHistory.map(x=>x.stressMpa).filter((v,i,array)=>i===0||v!==array[i-1]);
 const x=a.filter((v,i)=>i===0||i===a.length-1||(v-a[i-1])*(a[i+1]-v)<0);
 // Independent four-point rule: remove interior pair only if bounded on both sides; retain open residual half cycles.
 const cycles:{range:number;count:number}[]=[];let changed=true;
 while(changed){changed=false;for(let i=0;i+3<x.length;i++){const A=Math.abs(x[i+1]-x[i]),B=Math.abs(x[i+2]-x[i+1]),C=Math.abs(x[i+3]-x[i+2]);if(B<=A&&B<=C){cycles.push({range:B,count:1});x.splice(i+1,2);changed=true;break}}}
 for(let i=1;i<x.length;i++)cycles.push({range:Math.abs(x[i]-x[i-1]),count:.5});
 const z=result.settings,damage=cycles.reduce((a,x)=>a+x.count/z.referenceCycles*(x.range/z.referenceRangeMpa)**z.slope,0),count=cycles.reduce((a,x)=>a+x.count,0);
 expect(damage).toBeCloseTo(result.fatigue.totalDamage,12);expect(count).toBeCloseTo(result.fatigue.blockResults[0].cycles,12);
 writeFileSync(resolve(d,"fatigue-comparison.json"),JSON.stringify({method:"independent four-point open record",observedDamage:result.fatigue.totalDamage,referenceDamage:damage,cycleCount:count,cycles,toeHistory:result.toeHistory,status:result.status},null,2));
});
