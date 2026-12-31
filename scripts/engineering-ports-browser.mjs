// Replay against the packaged application, entirely through its visible controls.
import {chromium} from "playwright";
import assert from "node:assert/strict";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {resolve} from "node:path";
const root=resolve(process.env.EVIDENCE_DIR??"ports-evidence");
await mkdir(root,{recursive:true});
const url=process.env.APP_URL??"http://127.0.0.1:4194/";
const width=Number(process.env.VIEW_WIDTH??1366);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
let page;
const errors=[],observed={width,errors};
const btn=name=>page.getByRole("button",{name,exact:typeof name==="string"}).first();
const click=name=>btn(name).click();
const input=name=>page.getByLabel(name,{exact:true}).first();
const fill=(key,v)=>input(key).fill(String(v));
const select=(key,v)=>page.getByRole("combobox",{name:key,exact:true}).first().selectOption(v);
const shot=async name=>{await page.waitForTimeout(300);await page.screenshot({path:root+"/"+name+".png",timeout:30000});};
const open=async()=>{
 page=await browser.newPage({viewport:{width,height:width>1600?1080:768}});
 page.setDefaultTimeout(30000);
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto(url);await click("3D Piping");
};
async function download(button,name){
 const [dl]=await Promise.all([page.waitForEvent("download"),click(button)]);
 await dl.saveAs(root+"/"+name);return JSON.parse(await readFile(root+"/"+name,"utf8"));
}
const dropdown=async name=>{
 const summary=page.locator("summary").filter({hasText:name}).first();
 if(await summary.locator("..").getAttribute("open")===null)await summary.click();
};
const study=async id=>select("Study type",id);
try{
 await open();await click("Project");await click("New blank line");await click("3D Model");
 await select("Pipe section","4/40");await select("Port type","anchor");
 await dropdown("Route assemblies");
 await fill("Assembly name","Valve run");await fill("Assembly source","Hand review · operating mass inclusive");
 await fill("Route command","+X 2 V:200:180:12.5:2:3:4 3 !G:1:+Y:0:2:1000 R:250 +Z 2");
 await click("Save route template");await download("Export route JSON","valve-route.json");
 await btn("Place assembly").scrollIntoViewIfNeeded();await shot("preview");await click("Place assembly");
 await click("Validate");await page.getByText("2 installed parts · 0 geometry warnings",{exact:true}).waitFor();
 await click("Project");const geom=await download("Export installed geometry","placed.json");
 assert.equal(geom.supports.length,3);
 const project=await download(/^Save/,"assembly.g3d.json");const net=project.engineering.pipingNetwork;
 assert.equal(net.routeTemplates.length,1);assert.equal(net.nodes.length,5);
 assert.deepEqual(net.nodes.at(-1).positionM,[3.1,0,0]);
 await page.close();await open();await click("Project");
 const [chooser]=await Promise.all([page.waitForEvent("filechooser"),click("Open project or UXML")]);
 await chooser.setFiles(root+"/assembly.g3d.json");await btn("Tree (5)").waitFor();await click("Project");
 const reopened=await download("Export network JSON","reopened.json");assert.deepEqual(reopened,net);
 await click("Analysis");await study("assembly");await fill("Load & mass reference","Known masses for dimensional check");
 await select("OCC load port",net.nodes[3].id);
 const deck=await download("Export assembly deck","assembly-inputs.json");
 assert.deepEqual(deck.deck.rigidBodies.map(b=>b.massKg),[12.5]);
 assert.deepEqual(deck.deck.rigidBodies[0].cogM,[2.002,.003,.004]);
 observed.laws=deck.deck.supports.map(s=>s.kind);
 await click("3D Model");await click(/^Tree/);await click(/J-5 \/ guide/);await dropdown("Move support on run");
 await fill("New station · m","1.3");await click("Move support");await click("Project");
 const moved=await download("Export network JSON","moved.json");
 assert.ok(Math.abs(moved.nodes.at(-1).positionM[0]-3.4)<1e-9);observed.support=moved.nodes.at(-1).supports[0].sourceAttrs;
 await click("Undo");const restored=await download("Export network JSON","restored.json");assert.deepEqual(restored,net);
 await click("3D Model");await dropdown("Route assemblies");await select("Assembly start",net.nodes[3].id);
 await click("Use Valve run");await click("Place assembly");await btn("Tree (9)").waitFor();await click("Fit");
 await click("Project");const twice=await download("Export network JSON","twice.json");
 assert.equal(new Set(twice.nodes.map(n=>n.id)).size,9);observed.copies=twice.nodes.filter(n=>n.kind==="valve").length;
 await click("Validate");await shot("twice");
 await click("Analysis");await study("screen");await select("Calculation","fip_t26");await select("Main span",net.segments[0].id);
 await fill("Case and source","Hand check · separate closed gas branch");await page.getByText(/I reviewed one closed gas branch/).click();
 for(const [k,v] of Object.entries({viscosity_pa_s:.00002,diameter_m:.05,length_m:1,end_correction_factor:.4}))await fill(k,v);
 await select("Sweep variable","length_m");await fill("2–12 distinct values","1,2,4");await click("Run sweep");
 const sweep=await download("Export inputs and results","sweep.json");
 observed.hz=sweep.runs.map(t=>t.result.values.acoustic_hz);assert.deepEqual(observed.hz,[86.52,43.26,21.63]);await shot("sweep");
 await fill("2–12 distinct values","1,1");await click("Run sweep");await page.getByText(/Use 2–12 distinct/).waitFor();
 await study("probeData");await select("File pressure units","Pa");await select("Sample axis","Time (s)");
 const data="# Probe 0 (0 0 0)\n# Probe 1 (0 1 0)\n# Probe 2 (0 2 0)\n# Probe 3 (0 3 0)\n# Time 0 1 2 3\n0 10 20 30 40\n1 12 22 32 42";
 await fill("Requested XYZ · m, one per line","0 0 0\n0 1 0\n0 2 0\n0 3 0");await fill("Probe data",data);
 const probes=await download("Export input and review","four.json");
 observed.means=probes.data.channels.map(c=>c.meanPa);assert.deepEqual(observed.means,[11,21,31,41]);
 await fill("Probe data",data.replace("32 42","32 NaN"));await page.getByText(/Non-finite or invalid/).waitFor();
 if(process.env.PRESSURE_FILE){
   await select("Sample axis","Steady iteration");await select("File pressure units","m²/s²");await fill("Constant density · kg/m³","1000");
   await fill("Requested XYZ · m, one per line","0.0544 0.0056 0\n0.06 0.1 0");
   await input("Load pressure history").setInputFiles(resolve(process.env.PRESSURE_FILE));
   await page.getByText(/191 samples/).waitFor();
   const native=await download("Export input and review","native.json");
   assert.equal(native.data.identity,"matched");observed.actual=native.data.channels;await shot("pressure");
 }
 await study("workCheck");
 const rows=["side,frame,time_s,id,fx_N,fy_N,fz_N,x_m,y_m,z_m"];
 for(const [side,values] of [["CFD",[0,.0008,.002]],["FEA",[0,.001,.002]]])
   values.forEach((x,i)=>rows.push([side,i,i/2,"p",1,0,0,x,0,0].join(",")));
 await fill("Source reference","Signed equal-total counterexample");await fill("Paired work rows",rows.join("\n"));
 const work=await download("Export input and review","paired-work.json");observed.discrepancy=work.data.relative;
 assert.ok(Math.abs(observed.discrepancy-.2)<1e-12);await shot("work");
 await study("registry");await select("Reference series","BEAM-STEPPED");await select("Quantity","deflection");
 const comparison=await download("Export comparison","stepped.json");assert.equal(comparison.table.length,3);
 assert.ok(comparison.table.every(v=>v.value<0));await shot("series");
 const registry=await download("Export all 45 records","registry.json");
 observed.registry=registry.groups.flatMap(g=>g.rows).length;assert.equal(observed.registry,45);
 assert.deepEqual(errors,[]);await writeFile(root+"/verified.json",JSON.stringify(observed,null,2));
 console.log("Verified",observed);
}catch(err){
 console.error(err.message);console.error((await page.locator(".mf-panel").first().innerText().catch(()=>"")).slice(-1200));
 await shot("failure");throw err;
}finally{await browser.close()}
