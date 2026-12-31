import {times,type Vec3} from "@g3d/core-contracts";
import {combinations} from "./serviceCases";
export type Step={step:number;factor:number;port:string;forceN:Vec3};
export type Scenario=ReturnType<typeof combinations>[number]&{point?:Step};

export function serviceSteps(v:Record<string,string>):Scenario[]{
 const cases=combinations(v);
 if(v.servicePath!=="sweep"&&v.servicePath!=="history")return cases;
 if(!v.sequencePort)throw Error("Choose the sweep port.");
 const numbers=(line:string)=>line.split(",").map(s=>s.trim()?Number(s):NaN);
 const loads=(v.sequence??"").trim().split(/\r?\n/).map(numbers);
 const factors=numbers(v.sequenceFactors??"");
 if(loads.length<2||loads.some(a=>a.length!==3||!a.every(Number.isFinite))||
   !factors.every(Number.isFinite)||new Set(factors).size!==factors.length)
   throw Error("Use one Fx,Fy,Fz triple per step and distinct scale factors.");
 return cases.flatMap(c=>factors.flatMap(factor=>loads.map((force,i)=>({
   ...c,point:{step:i+1,factor,port:v.sequencePort,forceN:times(force as Vec3,factor)}
 }))));
}
