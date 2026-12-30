import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const raw=readFileSync(new URL("../apps/studio-web/public/sw.js",import.meta.url),"utf8");
const fixed=raw.replace("__CFDEI_DIST_VERSION__", "a".repeat(64));
let network=false, requests=0, networkCache=null;
const storage=new Map();
const caches={
  keys:async()=>[...storage.keys()],
  delete:async key=>storage.delete(key),
  open:async key=>{
    if(!storage.has(key)) storage.set(key,new Map());
    const data=storage.get(key);
    return {addAll:async reqs=>reqs.forEach(r=>data.set(r.url,{id:"installed:"+r.url})),
      match:async r=>data.get(r.url??r),put:async(r,v)=>data.set(r.url??r,v)};
  }
};
function worker(script,scope) {
  const h={};let claimed=false;
  const ctx={URL,Request,caches,self:{registration:{scope},location:{origin:new URL(scope).origin},
    addEventListener:(t,f)=>h[t]=f,skipWaiting:async()=>{},clients:{claim:async()=>{claimed=true}}},
    fetch:async(req,options)=>{requests++;networkCache=options?.cache;if(!network)throw Error("offline");
      return {id:"live:"+req.url,ok:true,type:"basic",redirected:false,clone(){return this}};}};
  vm.runInNewContext(script,ctx);
  const event=async(type,request)=>{let p;h[type]({request,waitUntil:x=>p=x,respondWith:x=>p=x});return await p};
  return {event,claimed:()=>claimed};
}
const origin="http://127.0.0.1:4199", scope=origin+"/a/", b=origin+"/b/";
const aPrefix="cfdei-analysis:"+encodeURIComponent(scope)+":", bPrefix="cfdei-analysis:"+encodeURIComponent(b)+":";
const aKey=aPrefix+"a".repeat(64), bKey=bPrefix+"a".repeat(64);
await caches.open("unrelated");await caches.open("g3d-studio-static-v2");await caches.open(aPrefix+"old");
await caches.open(bPrefix+"old");
const w=worker(fixed,scope);await w.event("install");await w.event("activate");
assert(w.claimed());assert(storage.has("unrelated"));assert(storage.has("g3d-studio-static-v2"));
assert(!storage.has(aPrefix+"old"));assert(storage.has(bPrefix+"old"));assert(storage.has(aKey));
const w2=worker(fixed,b);await w2.event("install");await w2.event("activate");
assert(storage.has(aKey)&&storage.has(bKey)&&!storage.has(bPrefix+"old")&&storage.has("unrelated"));
assert.equal(await w.event("fetch",new Request(b+"assets/index-12345678.js")),undefined);
assert.equal(await w.event("fetch",new Request(scope+"api/status")),undefined);
assert.equal(await w.event("fetch",new Request(scope+"runtime-manifest.json")),undefined);
assert.equal(await w.event("fetch",new Request(scope+"assets/index-12345678.js?other=1")),undefined);
assert.equal(await w.event("fetch",new Request(scope,{cache:"no-store"})),undefined);
assert.equal((await w.event("fetch",new Request(scope))).id,"installed:"+scope);
network=true;
assert.equal((await w.event("fetch",new Request(scope))).id,"live:"+scope);assert.equal(networkCache,"no-store");
network=false;assert.equal((await w.event("fetch",new Request(scope))).id,"installed:"+scope);
network=true;const uri=scope+"assets/solver-AbCd1234.wasm";
assert.equal((await w.event("fetch",new Request(uri))).id,"live:"+uri);
network=false;const count=requests;assert.equal((await w.event("fetch",new Request(uri))).id,"live:"+uri);
assert.equal(requests,count);
await assert.rejects(worker(raw,scope).event("install"),/Unversioned CFDEI build/);
console.log("CFDEI scoped worker contract: PASS (activation, two scopes, legacy cache, fresh shell, offline exact shell, immutable asset, bypass, unversioned rejection)");
