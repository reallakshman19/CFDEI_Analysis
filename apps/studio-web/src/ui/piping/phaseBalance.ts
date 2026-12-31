import type {bindFlow} from "./installedDomain";
type Bound=ReturnType<typeof bindFlow>;
type Point={planePa?:number[];inKgS?:number;outKgS?:number;timeS:number;deltaS:number;waterM3:number;inM3s:number;outM3s:number;waterInM3s:number;waterOutM3s:number;inPa:number;outPa:number};
export type Record3D={digest:string;meshDigest:string;source:string;spec:Bound["spec"];rows:Point[]};
function key(obj:unknown):string{
 return JSON.stringify(obj,(_,o)=>o&&typeof o==="object"&&!Array.isArray(o)?
   Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
}
export function auditPhase({spec,mapping}:Bound,data:Record3D){
 const cfg=(spec.stratifiedSlugControl??spec.cavitationVenturi)!,g=spec.stratifiedSlugControl;
 if(!data.source?.trim()||![data.digest,data.meshDigest].every(v=>/^[0-9a-f]{64}$/i.test(v))||
    key({...data.spec,caseName:""})!==key({...spec,caseName:""}))throw Error("Check run, fluid, time and mesh settings.");
 const rows=data.rows;
 if(!Array.isArray(rows)||rows.length<3)throw Error("Insufficient steps.");
 const first=rows[0],last=rows[rows.length-1];
 if(Math.abs(last.timeS-cfg.durationS)>cfg.maxDtS*.01)
   throw Error("Missing initial or final records.");
 const measured=rows.some(r=>r.inKgS!==undefined||r.outKgS!==undefined);
 let transportIn=0,transportOut=0;
 let peakStepS=0,incoming=0,outgoing=0,liquidIn=0,liquidOut=0;
 const keys:(keyof Point)[]=["timeS","deltaS","waterM3","inM3s","outM3s","waterInM3s","waterOutM3s","inPa","outPa"];
 for(const [i,r] of rows.entries()){
   if(!keys.every(k=>Number.isFinite(r[k]))||r.timeS<0||r.waterM3<0)throw Error("Missing phase or pressure data.");
   if(spec.pressurePlanesM&&(!Array.isArray(r.planePa)||r.planePa.length!==3||!r.planePa.every(Number.isFinite)))
     throw Error("Missing pressure plane.");
   if(measured&&!(Number.isFinite(r.inKgS)&&Number.isFinite(r.outKgS)))throw Error("Incomplete native transport.");
   const dt=r.timeS-(i?rows[i-1].timeS:0);
   if(dt<=0||r.deltaS<=0||Math.abs(dt-r.deltaS)>2e-10*Math.max(r.timeS,r.deltaS))throw Error("Check time order or skipped steps.");
   peakStepS=Math.max(peakStepS,r.deltaS);
   if(!i)continue;
   if(measured){transportIn+=dt*r.inKgS!;transportOut+=dt*r.outKgS!;}
   incoming+=dt*r.inM3s;outgoing+=dt*r.outM3s;liquidIn+=dt*r.waterInM3s;liquidOut+=dt*r.waterOutM3s;
 }
 const rho=spec.fluidDensityKgM3,gas=g?.gasDensityKgM3??.0173;
 const storage=last.waterM3-first.waterM3,duration=last.timeS-first.timeS;
 const mass=(a:number,b:number,s:number,d:number)=>({inKg:a*d,outKg:b*d,storedKg:s*d,netKg:(a-b-s)*d});
 const water=mass(liquidIn,liquidOut,storage,rho),light=mass(incoming-liquidIn,outgoing-liquidOut,-storage,gas);
 // Integrate the prescribed ramp over the same inventory window as measured flow.
 const ramp=spec.inletRampS;
 const areaTime=(t:number)=>!ramp?t:t<ramp?t*t/(2*ramp):t-ramp/2;
 const effectiveDuration=areaTime(last.timeS)-areaTime(first.timeS);
 const design=Math.PI*mapping.boreM**2/4*effectiveDuration;
 const inKg=water.inKg+light.inKg;
 if(inKg<=0||incoming<=0)throw Error("Check signed inlet.");
 const massPct=100*(water.netKg+light.netKg)/inKg;
 const inletPct=100*(incoming/(design*spec.inletVelocityMs[0])-1);
 const liquidPct=100*(liquidIn/(design*(g?.superficialLiquidMs??spec.inletVelocityMs[0]))-1);
 const gasPct=g?100*((incoming-liquidIn)/(design*g.superficialGasMs)-1):undefined;
 const phasePct=g?[100*water.netKg/water.inKg,100*light.netKg/light.inKg]:[];
 const transport=measured&&transportIn>0?{inKg:transportIn,outKg:transportOut,
   massPct:100*(transportIn-transportOut-water.storedKg-light.storedKg)/transportIn,
   outVsBoundaryKg:transportOut-water.outKg-light.outKg}:undefined;
 if(measured&&!transport)throw Error("Review transport flux sign.");
 const review=[transport?.massPct??0,massPct,inletPct,liquidPct,gasPct??0,...phasePct].some(x=>!(Math.abs(x)<=1));
 return {transport,peakStepS,requestedStepS:cfg.maxDtS,water,light,massPct,inletPct,liquidPct,gasPct,phasePct,review,duration,effectiveDuration,
   basis:g?"inlet water and outlet p_rgh Pa":"inlet and outlet p_rgh Pa, g = 0",
   method:"Signed patch phi weighted by boundary liquid fraction. Right endpoints after first inventory. Phase change cancels in total mass. Boundary estimate, not solver alpha flux."};
}
