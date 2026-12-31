import {exceptions} from "./model-first-exceptions.mjs";
import {mappedTrial,dualTrial} from "./model-first-ports.mjs";
import {historyTrial} from "./model-first-history.mjs";
import {weldStudy} from "./model-first-weld.mjs";
import {restrainedTrial,service,reopenService,contactTrial,sweepTrial} from "./model-first-service.mjs";
import {foamTrial,phaseTrial} from "./model-first-foam.mjs";
import {pressureStudy,finer} from "./model-first-pressure.mjs";
import {flowTrial} from "./model-first-flow.mjs";
import {solveAssembly,refine,guideSweep} from "./model-first-assembly.mjs";
import {study} from "./model-first-studies.mjs";
import {physical} from "./model-first-physical.mjs";
// Run against the packaged app. No model injection or solver calls outside the UI.
import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const out=resolve(process.env.EVIDENCE_DIR??"model-first-evidence");
await mkdir(out,{recursive:true});
const url=process.env.APP_URL??"http://127.0.0.1:4194/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
const source=resolve("apps/studio-web/tests/fixtures/uxml/WT01_C2.uxml");
const sourceText=await readFile(source,"utf8");
const results=[];
const check=(v,e,tol=1e-7)=>assert.ok(Number.isFinite(v)&&Math.abs(v-e)<=tol*Math.max(1,Math.abs(e)),v+" vs "+e);
async function trial(type,width,rep){
 const id=type+"-"+width+"-"+rep;
 const viewport={width,height:width===1366?768:1080};
 const ctx=await browser.newContext({viewport,...(process.env.RECORD?{recordVideo:{dir:out,size:viewport}}:{})});
 const page=await ctx.newPage(),errors=[],events=[],checks=[];
 await page.addInitScript(()=>{
   window.telemetry={clicks:0,scrolls:0,inputs:0};
   for(const [ev,key] of [["click","clicks"],["scroll","scrolls"],["input","inputs"]])
     document.addEventListener(ev,()=>window.telemetry[key]++,true);
 });
 page.on("pageerror",e=>errors.push(String(e)));
 page.setDefaultTimeout(30000);
 const button=name=>page.getByRole("button",{name,exact:typeof name==="string"}).first();
 const input=label=>page.getByLabel(label,{exact:true}).first();
 async function record(kind,name,fn){
  const t=performance.now();await fn();events.push({kind,name:String(name),ms:performance.now()-t});
 }
 const click=name=>record("button",name,()=>button(name).click());
 const fill=(k,v)=>record("field",k,()=>input(k).fill(String(v)));
 const choose=(k,v)=>record("list",k,()=>input(k).selectOption(v));
 const summary=s=>record("panel",s,()=>page.getByText(s,{exact:true}).first().click());
 const shot=async n=>{if(rep===1||process.env.SHOTS||n==="error")await page.screenshot({path:out+"/"+id+"-"+n+".png"});};
 const download=async (btn,n)=>{
   const [d]=await Promise.all([page.waitForEvent("download"), click(btn)]);
   const path=out+"/"+id+"-"+n;await d.saveAs(path);return readFile(path,"utf8");
 };
 const save=async n=>JSON.parse(await download(/^Save/,n+".g3d.json")).engineering;
 async function session(){
  if(type==="D")await page.addInitScript(()=>{
    // Hold the genuine first worker delivery. Neither inputs nor result are manufactured.
    const post=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(...args){
      if(args[0]?.reviewedSource && !window.releaseStress){
        this.addEventListener("message",e=>{
          const deliver=this.onmessage;
          if(!deliver||!e.data.result)return;
          e.stopImmediatePropagation();
          window.releaseStress=()=>{deliver.call(this,e);return e.data.result.elementStresses[0].susStressMpa;};
        },{capture:true,once:true});
      }
      return post.apply(this,args);
    };
  });
  await page.goto(url);await button("3D Piping").waitFor();
  await click("3D Piping");await input("Pipe section").waitFor();
 }
 async function span(axis,length,part){
  if(part)await choose("Pipe section",part);
  if(axis)await click(axis);
  await fill("Signed length · m",length);await click(/^Add span/);
  await page.locator('.mf-panel input[placeholder="± distance"]').evaluate(el=>{if(el.value!=="")throw Error("Route did not commit");});
 }
 async function solve(L,fixed=false){
  await click("Analysis");
  if(await input("Project material").inputValue()!=="SA_106_B")await choose("Project material","SA_106_B");
  for(const [k,v] of Object.entries({"Material temperature · °C":200,"Pressure · Pa":0,"Contents · kg/m³":18,"ΔT · °C":110,"Lagging · kg/m":4,"Corrosion · mm":0,"Cycle factor":1})){
   if(await input(k).inputValue()!==String(v))await fill(k,v);
  }
  await choose("Liberal allowable","no");
  await record("check","reviewed",()=>page.getByRole("checkbox").check());
  await shot("inputs"+L);
  assert.match(await page.locator(".mf-panel").innerText(),/overrides screening/);
  await click("Transfer to solver");
  if(type==="D"&&L===8){
    await button(/Verify Full Nonlinear/).click();
    await page.waitForFunction(()=>!!window.releaseStress);
    await click("Close");await click("3D Model");await fill("X · m",9);await input("X · m").press("Tab");
    await click("Results");await click("Inspect saved inputs");
    const late=await page.evaluate(()=>window.releaseStress());
    check(late,41.76065739625712);
    const text=await page.getByRole("dialog").innerText();
    assert.match(text,/9.000 m[\s\S]*8.000 m/);assert.doesNotMatch(text,/Live|Rust WASM/);
    await shot("delayed");await click("Close");checks.push({lateMPa:late,historical:true});
    return;
  }
  await record("solve","Rust WASM",async()=>{
   await button(/Verify Full Nonlinear/).click();
   await page.getByText(/· Rust WASM/).first().waitFor();
  });
  const mark=fixed?"fixed":String(L);
  await shot("solved"+mark);
  await summary("Accepted signed case results / CSV");
  await choose("Case","SUS");await choose("Table","stress");
  const csv=await download("Export CSV","SUS-"+mark+".csv");
  const cells=csv.split("\n")[1].replaceAll('"',"").split(",");
  const actual=Number(cells[2]),utilization=Number(cells[5]);
  check(utilization,actual/138);
  // Independent annular section, gravity only, m/N/Pa. Reactions act on pipe.
  const D=.2731,d=D-2*.00927,Z=Math.PI*(D**4-d**4)/(32*D);
  const w=9.80665*(Math.PI/4*(7850*(D**2-d**2)+18*d**2)+4);
  const M=w*L*L/(fixed?12:2),F=w*L/(fixed?2:1);
  check(actual,M/Z/1e6);
  const measured=events.slice();
  await choose("Table","supports");
  const forceCsv=await download("Export CSV","support-"+mark+".csv");
  const rows=forceCsv.trim().split("\n").slice(1).map(l=>l.replaceAll('"',"").split(","));
  assert.equal(rows.length,fixed?2:1);
  rows.forEach((r,i)=>{check(+r[5],F);check(+r[9],i?-M:M);});
  await click("Close");measured.push(events.at(-1));
  checks.push({L,fixed,utilization,handMPa:M/Z/1e6,actualMPa:actual,errorMPa:actual-M/Z/1e6,F,M,actions:measured.length,activeMs:measured.filter(t=>t.kind!=="solve").reduce((s,t)=>s+t.ms,0),solveMs:measured.findLast(t=>t.kind==="solve").ms});
 }
 async function geometry(){
  await page.waitForTimeout(250);
  const info=await page.evaluate(()=>{
    const c=document.querySelector("canvas").getBoundingClientRect();
    return {ratio:c.width*c.height/innerWidth/innerHeight,overflow:document.documentElement.scrollWidth-innerWidth};
  });
  assert.ok(info.ratio>=.70,JSON.stringify(info));assert.equal(info.overflow,0);checks.push(info);
 }
 const run=k=>study(k,{page,click,choose,fill,shot,download,checks});
 async function beam(){
  await choose("Port type","anchor");await span(null,8,"10/40");await geometry();await shot("eight");
  await click("Project");await download("Export network JSON","eight.json");
  await solve(8);
  if(process.env.STUDIES)await run("beam");
  if(process.env.REFINE)await refine("beam",{page,click,choose,fill,download,shot});
  if(process.env.FINER)await finer("beam",{page,click,choose,fill,download,shot,checks});
  await click("3D Model");await fill("X · m",9);await input("X · m").press("Tab");
  await page.getByText(/Historical stress inputs/).waitFor();await click("Results");await click("Inspect saved inputs");
  const historical=page.getByRole("dialog");
  assert.match(await historical.innerText(),/9.000 m[\s\S]*8.000 m/);assert.doesNotMatch(await historical.innerText(),/Live/);
  await shot("historical");await click("Close");await click("3D Model");
  await click("Undo");await page.getByText(/REV .* 8[.]000 m/).waitFor();assert.equal(await input("X · m").inputValue(),"8");
  await click("Redo");await page.getByText(/REV .* 9[.]000 m/).waitFor();assert.equal(await input("X · m").inputValue(),"9");
  const old=await save("stale");await solve(9);
  const next=await save("current");
  assert.equal(old.pipingNetwork.segments[0].id,next.pipeStressSpec.elements[0].id);
  check(next.pipeStressSpec.nodesM[1][0],9);
  check(next.pipeStressSpec.elements[0].pressurePa,0);check(next.pipingNetwork.segments[0].operatingPressurePa,2e6);
  await click("3D Model");await fill("X · m",8);await input("X · m").press("Tab");
  await choose("Port type","anchor");await solve(8,true);
  if(process.env.FINER)await finer("fixed",{page,click,choose,fill,download,shot,checks});
 }
 async function selectNode(i){
  await click(/^Tree/);await click(new RegExp("^"+i+" · "+(i===1?"Origin":"N-"+i+" ")));
 }
 async function branch(){
  if(type==="P"){await fill("Y · m",.8);await input("Y · m").press("Tab");}
  await choose("Port type","anchor");
  if(type==="P"&&process.env.ROUTE_SHEET){
    await summary("Route multiple spans");
    const rows=["Origin,X,4,10/40,tee","N-2,X,2,10/40,reducer","N-3,X,0.8,6/40,flange","N-4,X,0.4,6/40,valve",
      "N-5,X,0.4,6/40,flange","N-6,X,0.4,6/40,guide","N-2,Y,1,4/40,elbow","N-8,Z,1.5,4/40,dead_leg"].join("\n");
    await fill("Route rows",rows);
    await page.getByText("8 spans · 10.5 m",{exact:true}).scrollIntoViewIfNeeded();
    await shot("preview");
    await click("Add reviewed route");
    await button("Tree (9)").waitFor();
    checks.push({pasteRows:8,characters:rows.length});
  }else{
  for(const [len,k,sz] of [[4,"tee","10/40"],[2,"reducer"],[.8,"flange","6/40"],[.4,"valve"],[.4,"flange"],[.4,"guide"]]){
    await span(null,len,sz);await choose("Port type",k);
  }
  await click(/^Tree/);await click(/^2 · N-2/);
  await span("Y",1,"4/40");await choose("Port type","elbow");
  await span("Z",1.5);await choose("Port type","dead_leg");
  }
  await click("ISO");await click("Fit");await geometry();await shot("route");
  if(type==="P"){
    const net=await physical({page,click,choose,fill,summary,shot,download,save,checks,selectNode});
    if(process.env.HISTORY)return historyTrial({page,click,choose,fill,shot,download,save,checks,selectNode,summary},rep);
    const fresh=await browser.newPage({viewport});
    try{
      await fresh.goto(url);await fresh.getByRole("button",{name:"3D Piping",exact:true}).click();
      await fresh.getByRole("button",{name:"Project",exact:true}).click();
      const [fc]=await Promise.all([fresh.waitForEvent("filechooser"),fresh.getByRole("button",{name:"Open project or UXML"}).click()]);
      await fc.setFiles(out+"/"+id+"-installed.g3d.json");
      await fresh.getByRole("button",{name:"Tree (9)",exact:true}).waitFor({timeout:12000});
      await fresh.getByRole("button",{name:"Project",exact:true}).click();
      const [dl]=await Promise.all([fresh.waitForEvent("download"),fresh.getByRole("button",{name:"Export network JSON",exact:true}).click()]);
      await dl.saveAs(out+"/"+id+"-reopened.json");
      assert.deepEqual(JSON.parse(await readFile(await dl.path(),"utf8")),net);
    }finally{await fresh.close();}
    await solveAssembly({page,click,choose,fill,shot,download,save,checks},net);
    if(process.env.SERVICE)await service({page,click,choose,fill,download,shot,save,checks,summary,selectNode});
    if(process.env.PRESSURE)await pressureStudy({page,click,choose,fill,download,save,shot,summary,selectNode,checks},net);
    if(process.env.FINER)await finer("tee",{page,click,choose,fill,download,shot,checks});
    if(process.env.STUDIES)for(const k of ["branch","acoustic","tee"])await run(k);
    if(process.env.REFINE)await refine("tee",{page,click,choose,fill,download,shot});
    return;
  }
  const {pipingNetwork:n}=await save("route");
  const coords=[[0,0,0],[4,0,0],[6,0,0],[6.8,0,0],[7.2,0,0],[7.6,0,0],[8,0,0],[4,1,0],[4,1,1.5]];
  assert.equal(n.nodes.length,9);assert.equal(n.segments.length,8);
  n.nodes.forEach((v,i)=>v.positionM.forEach((x,j)=>check(x,coords[i][j],.000001)));
  assert.deepEqual(n.segments.map(s=>s.outerDiameterMm),[273.1,273.1,168.3,168.3,168.3,168.3,114.3,114.3]);
  await click(/^Tree/);await click(/^1 · 10"/);await fill("Split from start · m",2);await click("Split at station");
  const split=(await save("split")).pipingNetwork;
  assert.equal(split.nodes.length,10);assert.equal(split.segments[0].id,n.segments[0].id);
  await click("Undo");assert.deepEqual((await save("restored")).pipingNetwork,n);
  await click(/^Tree/);await click(/^2 · N-2/);await click("Del");
  const deleted=(await save("deleted")).pipingNetwork;
  assert.equal(deleted.nodes.length,8);assert.equal(deleted.segments.length,5);
  await click("Validate");await page.getByText(/Detached island/).first().waitFor();await shot("detached");
  await click("Undo");assert.deepEqual((await save("undo-tee")).pipingNetwork,n);
  const fresh=await browser.newPage({viewport});
  try{
    await fresh.goto(url);await fresh.getByRole("button",{name:"3D Piping",exact:true}).click();
    await fresh.getByRole("button",{name:"Project",exact:true}).click();
    const [fc]=await Promise.all([fresh.waitForEvent("filechooser"),fresh.getByRole("button",{name:"Open project or UXML"}).click()]);
    await fc.setFiles(out+"/"+id+"-route.g3d.json");
    await fresh.getByRole("button",{name:"Tree (9)",exact:true}).waitFor({timeout:10000});
    await fresh.getByRole("button",{name:"Project",exact:true}).click();
    const [dl]=await Promise.all([fresh.waitForEvent("download"),fresh.getByRole("button",{name:"Export network JSON",exact:true}).click()]);
    await dl.saveAs(out+"/"+id+"-reopen.json");
    assert.deepEqual(JSON.parse(await readFile(await dl.path(),"utf8")),n);
  }catch(e){await fresh.screenshot({path:out+"/"+id+"-reopen-error.png"});throw e;}
  finally{await fresh.close();}
  checks.push({nodes:9,spans:8,coords,splitUndo:true,reopen:true});
 }
 async function connections(){
   await span(null,3,"10/40");
   await summary("Supports & attachments");
   await summary("Gas noise source");
   for(const [k,v] of Object.entries({"Upstream · Pa":2e6,"Downstream · Pa":1e6,"Flow · kg/s":5,"Inlet · K":300,
     "MW · kg/kmol":20,"Cp / Cv":1.3,"Trim · dB":0}))await fill(k,v);
   await click("Attach gas source");await summary("Gas noise source");
   await summary("Small-bore connection");
   for(const [k,v] of Object.entries({"SBC OD":33.4,"SBC wall":3.38,"Reach · m":.35,"Tip · kg":4}))await fill(k,v);
   await click("Attach SBC");await summary("Straight thermowell");
   for(const [k,v] of Object.entries({"Probe OD":22,"Probe bore":8,"Insertion":150}))await fill(k,v);
   await click("Attach thermowell");await shot("attachments");
   const net=(await save("connections")).pipingNetwork;
   const n=net.nodes[1],host=net.segments[0].id;
   assert.equal(n.acousticSource.hostSegmentId,host);assert.equal(n.acousticSource.p1Pa,2e6);
   assert.equal(n.sbc.hostSegmentId,host);assert.equal(n.thermowell.hostSegmentId,host);
   assert.equal(n.sbc.cantileverMassKg,4);assert.equal(n.thermowell.boreMm,8);
   await click("Undo");assert.equal((await save("undo")).pipingNetwork.nodes[1].thermowell,undefined);
   await click("Redo");assert.deepEqual((await save("redo")).pipingNetwork,net);
   await run("channel");
 }
 async function delayed(){
  await choose("Port type","anchor");await span(null,8,"10/40");
  await solve(8);await solve(9);
 }
 async function classAndPorts(){
  await click("Project");await summary("Project line class");
  await choose("Starting section","10/40");await choose("Material grade","SA_106_B");
  await fill("Class temperature · °C",200);await click("Set line class");
  await click("3D Model");await click("+ Route Here");await click("X");
  await fill("Quick length meters",4);await click("Add m");await click("Select");
  await click(/^Tree/);await click(/^2 · N-2/);await span("Z",3);
  await summary("Connect existing ports");await choose("Destination",{label:"Origin"});await click("Connect ports");
  const triangle=(await save("triangle")).pipingNetwork;
  assert.equal(triangle.nodes.length,3);assert.equal(triangle.segments.length,3);
  assert.ok(triangle.segments.every(s=>s.outerDiameterMm===273.1));
  await selectNode(3);await fill("Z · m",0);await input("Z · m").press("Tab");
  await click("Validate");await page.getByText(/Coincident unjoined/).first().waitFor();await shot("coincident");
  await click("Undo");await click("3D Model");
  await click("Expand 3D");await geometry();await shot("expanded");await click("Restore Panels");
  await click(/^Tree/);await click(/^1 · 10"/);await summary("Manual dimensions");
  await fill("OD · mm",240);await fill("Wall · mm",121);await fill("Source and reason","Design override");
  assert.ok(await button("Apply manual dimensions").isDisabled());
  await fill("Wall · mm",8);await click("Apply manual dimensions");await shot("manual");
  const n=(await save("manual")).pipingNetwork;
  assert.equal(n.segments[0].sectionHistory.length,1);
  assert.equal(n.segments[0].sectionSource,"Design override");
  assert.deepEqual(n.segments.map(s=>s.outerDiameterMm),[240,273.1,273.1]);
  await click("Undo");assert.deepEqual((await save("undo")).pipingNetwork,triangle);
  checks.push({classAndHud:true,manual:true,closedLoop:true});
 }
 async function historical(){
  for(const [key,length] of [["original",8],["edited",9]]){
    await click("Project");
    const [file]=await Promise.all([page.waitForEvent("filechooser"),click("Open project or UXML")]);
    await file.setFiles(resolve(process.env.PRIOR_DIR,id+"-"+key+".g3d.json"));
    await page.getByText(new RegExp("REV .* "+length+"[.]000 m")).waitFor();
    await click("Results");await click("Inspect saved inputs");
    const text=await page.getByRole("dialog").innerText();
    assert.ok(text.includes("Model · "+length+".000 m")&&text.includes("Saved beam chords · 8.000 m"));
    assert.doesNotMatch(text,/Live/);await shot(key);await click("Close");
    checks.push({length,unverified:true});
  }
  await solve(9);
 }
 async function interchange(){
  await click("Project");
  const [file]=await Promise.all([page.waitForEvent("filechooser"),click("Open project or UXML")]);
  await file.setFiles(source);
  await page.getByText("Source topology",{exact:true}).waitFor();
  await click("Project");
  const net=JSON.parse(await download("Export network JSON","source.json"));
  assert.equal(net.segments.length,34);
  assert.ok(net.segments.every(s=>!['200"','150"','100"','50"'].includes(s.npsLabel)));
  assert.equal(await download("Export UXML","before.uxml"),sourceText);
  await click("Validate");
  const gap="S-05#2 · guide gap (mm)";
  assert.equal(await input(gap).inputValue(),"3");await fill(gap,7);await input(gap).press("Tab");
  await shot("guide");await click("Project");
  const after=await download("Export UXML","after.uxml");
  const tag=sourceText.split("\n").find(line=>line.includes("S-05:SUPPORT")&&line.includes("&quot;gap&quot;:3,"));
  assert.ok(tag);
  const wanted=sourceText.replace(tag,tag.replace("&quot;gap&quot;:3,","&quot;gap&quot;:7,"));
  // Semantically compare JSON. Numeric formatting in the one edited record may change.
  const parse=s=>JSON.parse(s.match(/data="([^"]+)"/)[1].replaceAll("&quot;",'"').replaceAll("&amp;","&"));
  const output=after.split("\n").find(l=>l.includes("S-05:SUPPORT")&&l.includes("&quot;gap&quot;:7,"));
  assert.ok(output);assert.deepEqual(parse(output),parse(tag.replace("&quot;gap&quot;:3,","&quot;gap&quot;:7,")));
  assert.ok(after.replace(output,tag)===sourceText);
  const [again]=await Promise.all([page.waitForEvent("filechooser"),click("Open project or UXML")]);
  await again.setFiles(out+"/"+id+"-after.uxml");
  await page.getByText("Source topology",{exact:true}).waitFor();
  await click("Project");const reloaded=JSON.parse(await download("Export network JSON","reimport.json"));
  const laws=reloaded.nodes.flatMap(n=>n.supports??[]);
  assert.equal(reloaded.structuralSource.supports.length,11);
  assert.deepEqual(reloaded.structuralSource.supports.map(x=>x.id),net.structuralSource.supports.map(x=>x.id));
  assert.equal(new Set(laws.map(r=>r.id)).size,12);
  assert.equal(laws.find(r=>r.id==="S-05#2").gapMm,7);
  checks.push({sourceIds:11,laws:12,originalExact:true,editedGap:7,expectedTextExact:wanted===after,spans:net.segments.length,nominal:[...new Set(net.segments.map(s=>s.npsLabel))]});
 }
 try{
  await session();
  await ({V:()=>exceptions({page,click,choose,fill,shot,download,summary,checks},out),M:()=>mappedTrial({page,click,choose,fill,shot,download,save,selectNode,span,summary,checks},rep),U:()=>dualTrial({page,click,choose,fill,shot,download,save,selectNode,span,summary,checks},rep),Z:()=>restrainedTrial({page,click,choose,fill,download,shot,checks,selectNode,summary},out),X:()=>sweepTrial({page,click,choose,fill,download,shot,checks},out),Y:()=>weldStudy({page,click,choose,fill,download,shot,summary,checks},out),N:()=>contactTrial({page,click,choose,fill,download,shot,checks},out),I:()=>phaseTrial({page,click,choose,fill,download,shot,summary,checks},out),K:()=>reopenService({page,click,paths:()=>finer("tee",{page,click,choose,fill,download,shot,checks})},out+"/P-1366-1-with-inputs.g3d.json"),J:()=>reopenService({page,click,choose,fill,download,shot,save,checks,summary,selectNode},out+"/P-1366-1-with-inputs.g3d.json"),H:()=>foamTrial({page,click,choose,fill,summary,shot,download,save,checks,span},out,id),G:()=>guideSweep({page,click,choose,fill,download,shot,checks},out+"/P-1366-1-with-inputs.g3d.json"),Q:()=>flowTrial({page,click,choose,fill,summary,shot,download,save,checks,span,selectNode}),A:beam,C:connections,B:branch,P:branch,W:interchange,F:historical,D:delayed,T:classAndPorts}[type])();
  assert.deepEqual(errors,[]);console.log("PASS",id,JSON.stringify(checks).slice(0,330));
 }catch(e){
  console.log(e.stack?.slice(-850));errors.push(String(e).slice(0,700));await shot("error");console.log("FAIL",id,errors);process.exitCode=1;
 }finally{
  const r={id,width,rep,events,checks,errors,telemetry:await page.evaluate(()=>window.telemetry).catch(()=>null)};results.push(r);
  await writeFile(out+"/"+id+".json",JSON.stringify(r,null,2));const v=page.video();await ctx.close();
  if(v){await v.saveAs(out+"/"+id+".webm");await v.delete();}
 }
}
try{
 for(const key of process.argv.slice(2)){
   const [type,width,rep]=key.split("-");await trial(type,Number(width),Number(rep));
 }
}finally{await browser.close();}
