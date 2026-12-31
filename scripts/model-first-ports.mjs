import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
async function run({page,click,download},name){
 await page.getByRole("checkbox",{name:/I reviewed the service/}).check();
 await click("Run service combinations");
 await page.getByRole("button",{name:"Export service matrix"}).waitFor({timeout:600000});
 const rows=JSON.parse(await download("Export service matrix",name+".json")).rows;
 for(const r of rows){
   assert.ok(r.service,r.issue);
   assert.ok(r.loads.pressure.maxNodeErrorN<1e-5);
   assert.ok(Math.max(r.service.check.forcePct,r.service.check.momentPct)<1);
 }
 return rows;
}
export async function mappedTrial(ui,rep){
 const {page,click,choose,fill,shot,download,save,selectNode,span,summary,checks}=ui;
 const [x,y]=["XY","YZ","ZX"][rep-1];
 await choose("Port type","anchor");await span(x,2,"10/40");await choose("Port type","tee");
 await span(x,2);await selectNode(2);await span(y,1,"4/40");await choose("Port type","dead_leg");
 await summary("Dimension multiple fittings");await fill("Fitting rows","N-2,tee,250,200");
 await fill("Schedule reference","Installed SI control");await click("Apply fitting schedule");
 await click("ISO");await click("Fit");await save("installed");
 await click("Analysis");await choose("Study type","assembly");
 await fill("Load & mass reference","Cap moment control");await fill("N-2 Mass kg",46);
 await choose("Assembly study","service");await choose("Pressure transfer","cut");
 await page.getByLabel("External N-3").check();await choose("Service boundaries","both");
 await choose("Load path","combined");await fill("Temperature rises · K","0,110");
 await page.locator("summary").filter({hasText:"Tee end actions"}).click();
 await page.getByLabel("Target tee").selectOption({index:1});
 await page.getByLabel("Positive X span").selectOption({index:2});
 const dir=process.env.SHELL_DIR;
 for(const file of (await readdir(dir)).filter(s=>s.endsWith(".json")).sort()){
   const p=JSON.parse(await readFile(dir+"/"+file,"utf8"));
   const tag=file.split("actions-")[1].slice(0,-5);
   await page.getByLabel("End action JSON").setInputFiles(dir+"/"+file);
   await page.getByText(new RegExp("local M "+p.deck.branchMomentNm.join(" / "))).waitFor();
   await fill("Source revision and load case",file);
   const receipt=JSON.parse(await download("Export mapped actions","map-"+tag+".json"));
   assert.equal(receipt.caseRef,file);
   if(tag.endsWith("500_0_0")&&!tag.includes("--")){
     await fill("Gauges · MPa",p.deck.internalPressurePa/1e6);
     await page.getByLabel(/Apply reviewed action/).check();await shot("mapping");
     const a=await run(ui,"applied-"+tag);assert.equal(a.length,4);
     await choose("Service case","3");await page.getByText(/Mapped tee ·/).scrollIntoViewIfNeeded();await shot("ledger");
     await click("Service inputs");
     const summary=page.locator("summary").filter({hasText:"Tee end actions"});
     if(!await page.getByLabel("Target tee").isVisible())await summary.click();
   }
   checks.push(tag);
 }
 assert.equal(checks.length,18);
}
export async function dualTrial(ui,rep){
 const {page,click,choose,fill,span,save,summary,shot,checks}=ui;
 const n=[1,2,4][rep-1];
 await choose("Port type","anchor");
 for(const i of [1,2]){
   await span("X",2,"6/40");
   await summary("Supports & attachments");
   await choose("Local up","+Y");await fill("Rest gap · mm",i===1?.1:.3);
   await fill("Gap · mm",.5);await fill("Stiffness · N/mm",1200);await click("Bind rest + guide");
 }
 await click("ISO");await click("Fit");await click("Analysis");await choose("Study type","assembly");
 await fill("Load & mass reference","4 m cantilever, two independent rest pairs");
 await choose("Assembly study","service");await choose("Pressure transfer","closed");
 await fill("Gauges · MPa","0,1");await fill("Temperature rises · K","0,20");
 await choose("Load path","history");await page.getByLabel("Sweep port").selectOption({label:"N-3"});
 await fill("Scale factors","0.5,0.75,1,1.25,1.5,2");await fill("Rest friction μ",.25);
 await fill("Tangential stiffness · N/mm",2000);
 const points=[[0,0],[20000,-800],[-20000,-800],[0,3000],[0,-800],[20000,-800],[0,0]];
 const rows=["0,0,0"];
 for(let i=1;i<points.length;i++)for(let j=1;j<=n;j++){
   rows.push([...points[i].map((x,k)=>x*j/n+points[i-1][k]*(1-j/n)),0].join(","));
 }
 await fill("Fx, Fy, Fz per step · N",rows.join("\n"));
 await click("Store assembly inputs");await save("dual");await click("Analysis");await choose("Study type","assembly");
 const a=await run(ui,"dual");assert.equal(a.length,24*rows.length);
 await choose("Service case",String(3*n));await page.getByText("Committed contact state").scrollIntoViewIfNeeded();await shot("contacts");
 checks.push({n,count:a.length});
}
