import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";import {spawn} from "node:child_process";
import {mkdtempSync,mkdirSync,writeFileSync} from "node:fs";import {join,resolve} from "node:path";
import {packDirectoryToTar} from "../services/openfoam-daemon/tarExtractor.mjs";
const root=mkdtempSync(join(process.env.OPENFOAM_TEST_ROOT||process.cwd(),"daemon-http-")),token=randomBytes(32).toString("base64url"),port=20000+Math.floor(Math.random()*20000),base="http://127.0.0.1:"+port;
mkdirSync(join(root,"case","system"),{recursive:true});writeFileSync(join(root,"case","system","controlDict"),"// benign mock-only witness\n");
const tar=packDirectoryToTar(join(root,"case"),"case"),origin="http://127.0.0.1:4213",headers={"X-Daemon-Token":token,Origin:origin},child=spawn(process.execPath,[resolve("services/openfoam-daemon/server.mjs"),"--mock"],{windowsHide:true,env:{...process.env,OPENFOAM_DAEMON_TOKEN:token,OPENFOAM_DAEMON_PORT:String(port),OPENFOAM_DAEMON_HOST:"127.0.0.1",OPENFOAM_DAEMON_ORIGINS:origin,OPENFOAM_WORK_ROOT:join(root,"jobs"),OPENFOAM_DAEMON_TRUSTED_SHA256:""},stdio:["ignore","pipe","pipe"]});
let log="";child.stdout.on("data",c=>log+=c);child.stderr.on("data",c=>log+=c);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 let healthy=false;for(let i=0;i<50;i++){try{const r=await fetch(base+"/api/health",{headers});if(r.ok){healthy=true;break}}catch{}await sleep(100)}assert(healthy,"local daemon did not start");
 assert.equal((await fetch(base+"/api/health")).status,401);
 assert.equal((await fetch(base+"/api/health",{headers:{...headers,Origin:"https://untrusted.invalid"}})).status,403);
 const submit=(patch)=>fetch(base+"/api/jobs",{method:"POST",headers:{...headers,"X-Case-Name":"mockcase","X-Solver":"simpleFoam","X-Num-Procs":"1","X-Mock-Mode":"1",...patch,"Content-Type":"application/x-tar"},body:tar});
 assert.equal((await submit({"X-Mock-Mode":"0"})).status,503);
 assert.equal((await submit({"X-Num-Procs":"1.5"})).status,400);
 const r=await submit({});assert.equal(r.status,201);const job=await r.json();assert.equal(job.mode,"mock");assert.match(job.caseSha256,/^[0-9a-f]{64}$/);assert.equal((await submit({})).status,429);
 const unauthorized=await fetch(base+"/api/jobs/"+job.jobId+"/archive");assert.equal(unauthorized.status,401);
 const stream=await fetch(base+"/api/jobs/"+job.jobId+"/stream",{headers});assert.equal(stream.status,200);const s=await stream.text();assert.match(s,/"stage":"completed"/);
 const receipt=await (await fetch(base+"/api/jobs/"+job.jobId,{headers})).json();assert.equal(receipt.mode,"mock");assert.equal(receipt.stage,"completed");
 const a=await fetch(base+"/api/jobs/"+job.jobId+"/archive",{headers});assert.equal(a.status,200);assert.ok((await a.arrayBuffer()).byteLength>1024);
 console.log(JSON.stringify({passed:true,scope:"real request refused; explicit mock actual HTTP/SSE, authenticated archive, origin and token refusal, resource gate",mode:receipt.mode,caseSha256:receipt.caseSha256}));
}finally{child.kill();await sleep(150);}
