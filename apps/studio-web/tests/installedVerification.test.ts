import {describe,it,expect} from "vitest";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {monitored} from "../src/app/phaseMonitors";
import {bindFlow,insertLength,settingsFor} from "../src/ui/piping/installedDomain";
import {auditPhase} from "../src/ui/piping/phaseBalance";
import {createHash} from "node:crypto";

describe("installed phase monitoring",()=>{
 for(const kind of ["insert","stratified"] as const){
   const insert=kind==="insert",d1=insert?.05:.078,lengthM=insert?insertLength:8;
   for(const half of [false,true])for(const axial of insert?[64,72,80]:[80,96,120]){
     const mode=process.env.RAMP_STUDY;
     const residence=mode==="residence";
     // Nominal volume / inlet flow = 0.283547 s and 1.523519 s respectively.
     // Use three complete residence times and two explicit adaptive step ceilings.
     const dt=insert?(residence?.00004:.00001):.002;
     const ramp=mode==="1"||mode==="short-ramp";
     const extended=mode==="1"||mode==="long-step";
     const tag=kind+"-"+axial+(half?"-half":"");
     it(tag,()=>{
       const bound=bindFlow({network:tag,origin:[0,0,0],axis:[1,0,0],inlet:"start",outlet:"end",walls:["run"],
         lengthM,zones:[{id:"run",lengthM,d1,d2:d1}]},kind,
         {...settingsFor(kind),regime:"bubbly",axial:String(axial),section:"8",radial:"2",stations:insert?".125,.205,.32":"1.57,3.93,6.27",step:String(dt/(half?2:1)),
          ...(residence&&insert?{interval:".01"}:{}),
          duration:residence?(insert?".86":"4.6"):extended?(insert?".04":"2"):(insert?".02":"1"),ramp:ramp?(insert?".01":".5"):""},1);
       const bundle=monitored(bound.spec);
       const ctl=bundle.files.find(f=>f.path==="system/controlDict")!.content;
       for(const p of insert?["inlet","outlet"]:["inletWater","inletAir","outlet"]){
         for(const key of ["flow_","pressure_","water_"])expect(ctl).toContain(key+p+" {");
       }
       expect(ctl).toContain("volIntegrate");
       if(ramp){
         const u=bundle.files.find(f=>f.path==="0/U")!.content;
         expect(u.match(/uniformValue table/g)).toHaveLength(insert?1:2);
         expect(u).toContain("internalField uniform (0 0 0)");
       }
       expect(ctl.match(/cross_\d+ /g)).toHaveLength(3);
       expect(bound.spec.pressurePlanesM).toHaveLength(3);
       const output=process.env.INSTALLED_FLOW_DIR;
       if(!output)return;
       const root=join(output,tag);
       if(process.env.READ_INSTALLED===tag){
         const data=JSON.parse(readFileSync(join(root,"phase-series.json"),"utf8"));
         const mesh=bundle.files.find(f=>f.path==="system/blockMeshDict")!;
         expect(data.meshDigest).toBe(createHash("sha256").update(mesh.content).digest("hex"));
         const audit=auditPhase(bound,data);
         console.log(tag,JSON.stringify(audit));
         writeFileSync(join(root,"audit.json"),JSON.stringify(audit,null,2));
         return;
       }
       if(process.env.READ_INSTALLED)return;
       for(const f of bundle.files){
         const dest=join(root,f.path);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,f.content);
       }
       writeFileSync(join(root,"installed-boundaries.json"),JSON.stringify({...bound.mapping,spec:bound.spec,cellEstimate:bundle.cellEstimate}));
     });
   }
 }
});
