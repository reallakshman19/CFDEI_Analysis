import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFileSync, statSync} from "node:fs";
import {resolve, extname} from "node:path";
import {chromium} from "playwright";
const dist=resolve("apps/studio-web/dist");
const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".wasm":"application/wasm",".webmanifest":"application/manifest+json",".json":"application/json",".svg":"image/svg+xml"};
const server=createServer((req,res)=>{
  res.setHeader("Cross-Origin-Opener-Policy","same-origin");
  res.setHeader("Cross-Origin-Embedder-Policy","require-corp");
  res.setHeader("Cache-Control","no-store");
  const p=new URL(req.url,"http://localhost").pathname;
  if(p==="/seed"){res.setHeader("Content-Type","text/html");res.end("<title>Seed</title>");return}
  if(/^\/[ab]\/runtime-manifest\.json$/.test(p)){res.setHeader("Content-Type","application/json");res.end('{"live":true}');return}
  const match=p.match(/^\/[ab]\/(.*)$/);
  if(!match){res.writeHead(404);res.end();return}
  const file=resolve(dist,match[1]||"index.html");
  if(!file.startsWith(dist+"/")){res.writeHead(403);res.end();return}
  try{if(!statSync(file).isFile())throw Error("not file");res.setHeader("Content-Type",mime[extname(file)]||"application/octet-stream");res.end(readFileSync(file))}
  catch{res.writeHead(404);res.end()}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
try {
  const context=await browser.newContext();
  const page=await context.newPage();
  await page.goto(origin+"/seed");
  const prefixA="cfdei-analysis:"+encodeURIComponent(origin+"/a/")+":";
  const prefixB="cfdei-analysis:"+encodeURIComponent(origin+"/b/")+":";
  const sentinels=["unrelated-app","g3d-studio-static-v2",prefixA+"old",prefixB+"old"];
  await page.evaluate(async keys=>{for(const key of keys)await caches.open(key)},sentinels);
  await page.goto(origin+"/a/");
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,{},{timeout:60000});
  let keys=await page.evaluate(()=>caches.keys());
  assert(keys.includes("unrelated-app")&&keys.includes("g3d-studio-static-v2")&&!keys.includes(prefixA+"old")&&keys.includes(prefixB+"old"));
  const version=readFileSync(resolve(dist,"sw.js"),"utf8").match(/const version = "([a-f0-9]{64})";/)[1];
  assert(keys.includes(prefixA+version));
  const online=await page.evaluate(async()=>({shell:(await fetch("./")).ok,manifest:(await fetch("./runtime-manifest.json")).ok}));
  assert(online.shell&&online.manifest);
  await page.goto(origin+"/b/");
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,{},{timeout:60000});
  keys=await page.evaluate(()=>caches.keys());
  assert(keys.includes(prefixA+version)&&keys.includes(prefixB+version)&&!keys.includes(prefixB+"old")&&keys.includes("unrelated-app"));
  await context.setOffline(true);
  const offline=await page.evaluate(async()=>{
    const shell=await fetch("./").then(r=>r.ok).catch(()=>false);
    const manifest=await fetch("./runtime-manifest.json").then(r=>r.ok).catch(()=>false);
    return {shell,manifest};
  });
  assert(offline.shell&&!offline.manifest);
  await context.setOffline(false);
  console.log(JSON.stringify({scopeIsolation:true,legacyAndForeignPreserved:true,buildVersion:version,online,offline},null,2));
} finally {await browser.close();server.close()}
