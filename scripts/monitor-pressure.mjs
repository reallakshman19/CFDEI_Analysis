// OpenFOAM v2512 pressure controls on the generated plane channel. Two real restarts per width.
import {spawn} from "node:child_process";
import {resolve,join} from "node:path";
import {cpSync,existsSync,readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {pressureUpdate,readPressure} from "../services/openfoam-daemon/probeHistory.mjs";
import assert from "node:assert/strict";
const root=resolve(process.argv[2]),image=process.argv[3];
assert.match(image,/^opencfd\/openfoam-default@sha256:[a-f0-9]{64}$/);
const results=[];
for(const width of [2,4,8]){
 const dir=join(root,"probe-"+width);
 mkdirSync(dir,{recursive:true});
 for(const path of ["0","constant","system"])cpSync(join(root,"plane_poiseuille_16",path),join(dir,path),{recursive:true});
 const cfg=join(dir,"system/controlDict"),initial=readFileSync(cfg,"utf8");
 const xyz=Array.from({length:width},(_,i)=>[.125+i*.2,.046875,.005]);
 let all=[];
 for(const start of [0,20,40]){
   const end=start+20;
   writeFileSync(cfg,initial.replace("startTime 0;","startTime "+start+";").replace("endTime 2000;","endTime "+end+";")
     .replace("writeInterval 2000;","writeInterval 20;")+
    '\nfunctions { acousticProbes { type probes; libs ("libsampling.so"); fields (p); writeControl timeStep; writeInterval 1; probeLocations ('+
    xyz.map(p=>"("+p.join(" ")+")").join(" ")+'); } }\n');
   const path=join(dir,"postProcessing/acousticProbes",String(start),"p");
   const accepted=[];
   let polls=0,log="";
   const poll=finished=>{
     if(!existsSync(path)&&!finished)return;
     const data=readFileSync(path,"utf8");
     const next=pressureUpdate(accepted,data,xyz,finished);
     if(next.length&&!finished)polls++;
     accepted.push(...next);
   };
   const child=spawn("docker",["run","--rm","--network","none","--user",process.getuid()+":"+process.getgid(),
    "--entrypoint","/bin/bash","-v",dir+":/case:rw","-w","/case",image,"-c",
    "source /usr/lib/openfoam/openfoam2512/etc/bashrc; set -e; "+(start?"":"blockMesh; ")+"simpleFoam"]);
   child.stdout.on("data",b=>log+=b);child.stderr.on("data",b=>log+=b);
   const timer=setInterval(()=>{try{poll(false)}catch{/* Retry the complete file on exit. */}},5);
   const code=await new Promise((ok,fail)=>{child.on("error",fail);child.on("close",ok)});
   clearInterval(timer);writeFileSync(join(dir,"log-"+start),log);
   assert.equal(code,0,log.slice(-900));poll(true);
   assert.deepEqual(accepted,readPressure(readFileSync(path,"utf8"),xyz));
   // A fresh time directory may begin with the last accepted sample or its successor.
   const next=accepted[0].timeS===start&&start?pressureUpdate(all,readFileSync(path,"utf8"),xyz,true):accepted;
   for(const p of next){assert.equal(p.timeS,all.length+1);assert.equal(p.pressuresPa.length,width);all.push(p)}
   assert.equal(all.length,end);
   const record={width,start,end,polls,samples:next.length,total:all.length};
   console.log("PROBE_MONITOR",JSON.stringify(record));results.push(record);
 }
}
writeFileSync(join(root,"probe-monitor.json"),JSON.stringify(results,null,2));
