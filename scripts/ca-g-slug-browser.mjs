import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
const out=resolve(process.env.CA_G_SLUG_BROWSER_OUTPUT||"slug-browser-evidence");
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
await ctx.addInitScript(()=>Object.defineProperty(window,"showSaveFilePicker",{value:undefined,configurable:true}));
const page=await ctx.newPage();page.setDefaultTimeout(60000);
const errors=[];page.on("pageerror",e=>errors.push(String(e)));
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL||"http://127.0.0.1:4194/",{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();
 await page.getByRole("banner").getByRole("button",{name:"+ Blank",exact:true}).click();
 await page.getByRole("button",{name:/OpenFOAM \(V3\)|Live CFD \(V3\)/}).first().click();
 const foam=page.getByRole("dialog",{name:/Vertical 3 Live WSL2 OpenFOAM CFD Daemon/});await foam.waitFor();
 await foam.getByLabel("Case name",{exact:true}).fill("slug_fine");
 await foam.getByLabel("Domain Topology",{exact:true}).selectOption("stratified_slug_control");
 const panel=foam.getByRole("region",{name:"Natural stratified slug generation candidate"});await panel.waitFor();
 assert.equal(await panel.getByLabel("Slug test ID (m)").inputValue(),"0.078");
 assert.equal(await panel.getByLabel("Liquid superficial velocity (m/s)").inputValue(),"0.611");
 assert.equal(await panel.getByLabel("Gas superficial velocity (m/s)").inputValue(),"4.64");
 assert(await foam.getByRole("button",{name:/Submit & Solve in WSL2/}).isDisabled());
 assert(await foam.getByLabel("OpenFOAM Solver").isDisabled());
 await panel.getByLabel("Slug maximum step (s)").fill(".001");
 await panel.getByLabel("Slug maximum step (s)").fill(".002");
 const ev=page.waitForEvent("download");
 await foam.getByRole("button",{name:".tar",exact:true}).click();
 const file=await ev, path=await file.path();
 const members=execFileSync("tar",["-tf",path],{encoding:"utf8"}).split("\n");
 const get=s=>execFileSync("tar",["-xOf",path,members.find(m=>m.endsWith(s))],{encoding:"utf8"});
 const evidence=JSON.parse(get("slugGenerationReference.json"));
 assert.equal(evidence.initialization,"FLAT_LAYER_NO_PLUG");
 assert.equal(evidence.geometry.lengthM,8);
 assert.equal(evidence.source.measurementDurationS,300);
 assert.equal(evidence.source.observations[0].approxFrequencyHz,.4);
 assert(get("system/blockMeshDict").includes("inletWater"));
 assert(get("0/alpha.water").includes("inletAir {type fixedValue; value uniform 0;}"));
 assert(get("Allrun").includes("setFields"));
 assert(get("system/controlDict").includes("station6"));
 const expectedRoot=process.env.CA_G_SLUG_EXPECTED;
 if(expectedRoot){
  const root=resolve(expectedRoot,"slug_fine");
  for(const p of ["system/blockMeshDict","system/controlDict","system/fvSchemes","system/fvSolution","system/setFieldsDict","0/U","0/alpha.water","0/p_rgh","constant/transportProperties","slugGenerationReference.json","Allrun"])
   assert.equal(get(p),await readFile(resolve(root,p),"utf8"),"browser/model deck mismatch: "+p);
 }
 await panel.scrollIntoViewIfNeeded();
 await page.screenshot({path:resolve(out,"stratified-slug-export.png"),fullPage:true});
 await writeFile(resolve(out,"slug_fine-ui.tar"),await readFile(path));
 assert.deepEqual(errors,[]);
 await writeFile(resolve(out,"browser-receipt.json"),JSON.stringify({sourceAuthoredFromBlank:true,downloadedReference:evidence,exactQualifiedInputDeck:!!expectedRoot,daemonSolveHeld:true,pageErrors:errors},null,2));
}finally{await browser.close();}
