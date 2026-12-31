import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {resolve} from "node:path";
import {chromium} from "playwright";
const out=resolve(process.env.CA_H045_BROWSER_OUTPUT||"h045-browser");await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
await ctx.addInitScript(()=>Object.defineProperty(window,"showSaveFilePicker",{value:undefined,configurable:true}));
const p=await ctx.newPage();p.setDefaultTimeout(150000);const errors=[];p.on("pageerror",e=>errors.push(String(e)));
const ev={routes:[],exports:[],errors};
const close=async modal=>{await modal.getByRole("button",{name:"Close",exact:true}).click();await p.getByText("Nodes: 1 · Segs: 0",{exact:true}).waitFor()};
async function download(modal,name,pathEnd){
 const wait=p.waitForEvent("download");
 await modal.getByRole("button",{name:"Download OpenFOAM Case (.tar)",exact:true}).click();
 const d=await wait;const path=await d.path(),members=execFileSync("tar",["-tf",path],{encoding:"utf8"}).split("\n");
 const ref=JSON.parse(execFileSync("tar",["-xOf",path,members.find(m=>m.endsWith(pathEnd))],{encoding:"utf8"}));
 await writeFile(resolve(out,name+".tar"),await readFile(path));ev.exports.push(ref);return ref;
}
try{
 await p.goto(process.env.PIPE_STRESS_BROWSER_URL||"http://127.0.0.1:4194/",{waitUntil:"networkidle"});
 await p.getByRole("button",{name:"Piping (EI)",exact:true}).click();
 await p.getByRole("banner").getByRole("button",{name:"+ Blank",exact:true}).click();
 await p.getByText("Nodes: 1 · Segs: 0",{exact:true}).waitFor();
 await p.getByText("EI mechanism coverage · prototype",{exact:true}).click();
 const cov=p.getByRole("region",{name:"EI mechanism coverage"});
 assert.equal(await cov.getByRole("article").count(),10);
 await cov.getByText(/No overall EI compliance or safety PASS/).waitFor();
 await p.screenshot({path:resolve(out,"coverage-from-blank.png")});
 await cov.getByRole("button",{name:"Open venturi 3D FVM case",exact:true}).click();
 let modal=p.getByRole("dialog",{name:"M5 CFD Preview and OpenFOAM Exporter"});
 await modal.getByRole("region",{name:"3D venturi cavitation FVM"}).waitFor();
 const venturi=await download(modal,"venturi","venturiBenchmark.json");assert(venturi.regime==="bubbly");ev.routes.push("venturi FVM");await close(modal);
 await cov.getByRole("button",{name:"Open natural slug 3D FVM case",exact:true}).click();
 modal=p.getByRole("dialog",{name:"M5 CFD Preview and OpenFOAM Exporter"});
 const slug=modal.getByRole("region",{name:"Natural stratified slug generation candidate"});
 await slug.getByLabel("Independent slug source").selectOption("MOHMMED_81D_MIDDLE");
 const s=await download(modal,"mohmmed","slugGenerationReference.json");assert.equal(s.sourceMatchedReportedInputs,true);assert.equal(s.sourceMatchedPrimitiveInputs,false);assert.equal(s.source.observations[0].stationM,5.994);
 if(process.env.CA_H_ACTUAL_RECEIPT){
  const section=modal.getByLabel("Imported multiphase benchmark receipt",{exact:true});await section.locator("summary").click();
  await section.getByLabel("Import multiphase benchmark receipt").setInputFiles(process.env.CA_H_ACTUAL_RECEIPT);
  await section.getByText(/PHYSICAL QUALIFICATION HELD/).waitFor();
  await section.getByLabel("Imported benchmark case").selectOption({label:"fine_seed"});
  await section.getByText(/2 matched fast fronts/).first().waitFor();
  ev.actualPriorReceiptImported=true;await p.screenshot({path:resolve(out,"actual-slug-receipt.png")});
  if(process.env.CA_H02_ACTUAL_RECEIPT){
   await section.getByLabel("Import multiphase benchmark receipt").setInputFiles(process.env.CA_H02_ACTUAL_RECEIPT);
   await section.getByText(/HOLD_PHYSICAL_MOHMMED_81D/).waitFor();
   assert.equal(await section.getByText(/0 matched fronts; no matched length proxy/).count(),3);
   await section.getByText(/Measured 0.67184 · signed error -100%/).first().waitFor();
   ev.actualH02CoarseReceiptImported=true;await p.screenshot({path:resolve(out,"actual-h02-coarse-receipt.png")});
  }
 }
 ev.routes.push("natural FVM and receipt");await close(modal);
 await cov.getByRole("button",{name:"Open wet modal / signed response controls",exact:true}).click();
 modal=p.getByRole("dialog",{name:/M3 Pulsation/});
 await modal.getByRole("region",{name:"Reviewed distributed surface traction"}).waitFor();
 const wet=modal.getByLabel("Wet straight-pipe modal control",{exact:true});
 await wet.locator("summary").click();
 await wet.getByLabel("Axial elements").fill("60");await wet.getByLabel("Investigate objective drilling / stable low-mode candidate (opt-in)").check();
 await wet.getByLabel("Returned bending families").selectOption("2");
 await wet.getByLabel("Reviewed fully filled straight-pipe mass and dimensions").check();
 await wet.getByRole("button",{name:"Solve wet and dry straight pipe"}).click();
 await wet.getByText("HOLD_GENERAL_FSI_AND_PHYSICAL_DAMPING",{exact:true}).waitFor({timeout:150000});
 const dl=p.waitForEvent("download");await wet.getByRole("button",{name:"Download wet modal receipt"}).click();
 const r=JSON.parse(await readFile(await(await dl).path(),"utf8"));
 assert.equal(r.settings.modalFamilies,2);assert.equal(r.dryModesHz.length,4);assert.equal(r.wetModesHz.length,4);
 assert.equal(r.shellStatus,"WITHIN_ANALYTIC_CONTROL");assert.equal(r.beam.status,"WITHIN_ANALYTIC_CONTROL");
 assert.equal(r.objectiveEigenspace.globalModeCount,"HOLD_NOT_CERTIFIED");assert(r.limitations.some(x=>x.includes("first two bending-family controls only")));
 for(const f of [...r.objectiveEigenspace.dry,...r.objectiveEigenspace.wet]){assert.equal(f.status,"WITHIN_CENTERLINE_PAIR_CONTROL");assert(f.principalCosSquared[1]>=.99);}
 await writeFile(resolve(out,"wet-four-mode-receipt.json"),JSON.stringify(r,null,2));
 await p.screenshot({path:resolve(out,"wet-two-families.png")});
 await wet.getByLabel("Axial elements").fill("80");assert(await wet.getByRole("button",{name:"Download wet modal receipt"}).count()===0);
 ev.routes.push("objective modal both families and stale invalidation");await close(modal);
 await cov.getByRole("button",{name:"Open signed CFD–FEA transfer",exact:true}).click();
 modal=p.getByRole("dialog",{name:/M3 Pulsation/});const tr=modal.getByRole("region",{name:"Reviewed distributed surface traction"});
 await tr.getByRole("button",{name:"Load offset-face hand benchmark",exact:true}).click();
 await tr.getByLabel(/Reviewed complete patch, signed SI forces/).check();
 await tr.getByRole("button",{name:"Transfer reviewed surface traction",exact:true}).click();
 const trdl=p.waitForEvent("download");await tr.getByRole("button",{name:"Download surface traction receipt",exact:true}).click();
 const t=JSON.parse(await readFile(await(await trdl).path(),"utf8"));
 assert(t.referenceForceErrorPct<1e-8&&t.referenceMomentErrorPct<1e-8&&t.virtualWorkResidualRelative<1e-10);
 await writeFile(resolve(out,"signed-transfer-receipt.json"),JSON.stringify(t,null,2));
 ev.routes.push("signed surface traction/independent hand equilibrium");await close(modal);
 assert.deepEqual(errors,[]);
 await writeFile(resolve(out,"browser-receipt.json"),JSON.stringify({...ev,blankPipingModelPreserved:true,physicalAuthority:"HOLD"},null,2));
}finally{await browser.close()}
