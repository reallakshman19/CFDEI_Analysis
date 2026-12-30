import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
const root=resolve(process.argv[2]),out=resolve("ca-e-browser-evidence");await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});page.setDefaultTimeout(120000);const errors=[];page.on("pageerror",e=>errors.push(String(e)));
async function download(p,name){const dl=page.waitForEvent("download");await p.getByRole("button",{name,exact:true}).click();return JSON.parse(await readFile(await(await dl).path(),"utf8"))}
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL,{waitUntil:"networkidle"});await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();await page.getByRole("button",{name:"Surge / TMM",exact:true}).click();
 const modal=page.getByRole("dialog",{name:/M3 Pulsation/});await modal.getByRole("button",{name:"Surface traction",exact:true}).click();
 const p=modal.getByRole("region",{name:"Coherent distributed transient shell"});
 for(const name of process.env.CA_F_ACTUAL_ONLY?["actual"]:["weldline","actual"]){
  const hist=name==="weldline"?resolve(root,name,"history.json"):resolve(root,"actual-shell-history.json");
  const settings=name==="weldline"?resolve(root,name,"settings.json"):resolve(root,"actual-shell-settings.json");
  await p.getByLabel("Import coherent traction history",{exact:true}).setInputFiles(hist);await p.getByLabel("Import transient structural settings",{exact:true}).setInputFiles(settings);
  await p.getByRole("checkbox",{name:/Reviewed synchronous full-patch source/}).check();await p.getByRole("button",{name:"Solve coherent transient shell",exact:true}).click();await p.getByText("HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION",{exact:true}).waitFor();
  const q=p.getByRole("region",{name:"Dynamic fatigue qualification"});await q.getByRole("button",{name:"Compare retained source sampling"}).click();await q.getByText("HOLD_SOURCE_BANDWIDTH",{exact:true}).waitFor();
  const source=await download(q,"Download sampling receipt");assert.equal(source.comparisons.length,3);
  if(name==="actual"){const expected=JSON.parse(await readFile(resolve(root,"sampling.json"),"utf8"));for(let i=0;i<3;i++)for(const k of ["faceVectorRmsDifferencePct","forceVectorRmsDifferencePct","momentVectorRmsDifferencePct"])assert(Math.abs(source.comparisons[i][k]-expected.comparisons[i][k])<1e-9)}
  let modes=null,fatigue=null,wet=null;
  if(name==="weldline"){
   await q.getByRole("button",{name:"Solve dry modes and Rayleigh ratios"}).click();await q.getByText("HOLD_PHYSICAL_DAMPING_AND_MODAL_QUALIFICATION",{exact:true}).waitFor();modes=await download(q,"Download modal receipt");
   assert(modes.modes.length>0);
   const wetPanel=q.getByLabel("Wet straight-pipe modal control",{exact:true});await wetPanel.locator("summary").click();
   await wetPanel.getByRole("checkbox",{name:/Reviewed fully filled straight-pipe/}).check();
   await wetPanel.getByRole("button",{name:"Solve wet and dry straight pipe"}).click();
   await wetPanel.getByText("HOLD_GENERAL_FSI_AND_PHYSICAL_DAMPING",{exact:true}).waitFor();
   wet=await download(wetPanel,"Download wet modal receipt");
   assert(wet.beam.dryErrorPct<1&&wet.beam.wetErrorPct<1&&wet.beam.status==="WITHIN_ANALYTIC_CONTROL");
   assert(Math.abs(wet.beam.wetMassKg-wet.steelMassKg-wet.fluidMassKg)<1e-8);
   assert.equal(wet.shellStatus,"HOLD_SHELL_DIFFERENCE"); // preserve measured candidate limitation, not false PASS
   await wetPanel.getByLabel("Length (m)",{exact:true}).fill("1.9");
   assert.equal(await wetPanel.getByRole("button",{name:"Download wet modal receipt"}).count(),0);
   await wetPanel.locator("summary").click();
   await q.getByLabel("Import dynamic gauge fatigue settings").setInputFiles(resolve(root,name,"gauge-settings.json"));await q.getByRole("checkbox",{name:/Reviewed physically matched gauge/}).check();await q.getByRole("button",{name:"Calculate observed signed weld-line damage"}).click();
   await q.getByText("HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION",{exact:true}).waitFor();fatigue=await download(q,"Download signed weld-line fatigue receipt");
   const expected=JSON.parse(await readFile(resolve(root,name,"fatigue-comparison.json"),"utf8"));assert(Math.abs(fatigue.fatigue.totalDamage-expected.observedDamage)<1e-12);
  }else{
   await q.getByRole("button",{name:"Solve dry modes and Rayleigh ratios"}).click();await q.getByText("HOLD_PHYSICAL_DAMPING_AND_MODAL_QUALIFICATION",{exact:true}).waitFor();modes=await download(q,"Download modal receipt");
   if(process.env.CA_F_ACTUAL_ONLY){assert.equal(modes.modes.length,6);assert(modes.modes.every(m=>m.frequencyHz<source.finestNyquistHz));assert(await q.getByText(/retained samples\/cycle/).count()===6);}
   const benchmark=JSON.parse(await readFile(resolve(root,"actual-dry-modal.json"),"utf8"));assert.equal(modes.modes.length,benchmark.modes.modes.length);for(let j=0;j<modes.modes.length;j++)assert(Math.abs(modes.modes[j].frequencyHz-benchmark.modes.modes[j].frequency_hz)<1e-6*Math.max(1,modes.modes[j].frequencyHz));
   // curved actual source must never accept planar gauge/curve without physically matched frame
   await q.getByLabel("Import dynamic gauge fatigue settings").setInputFiles(resolve(root,"weldline","gauge-settings.json"));await q.getByRole("checkbox",{name:/Reviewed physically matched gauge/}).check();await q.getByRole("button",{name:"Calculate observed signed weld-line damage"}).click();await q.getByRole("alert").waitFor();assert.equal(await q.getByRole("button",{name:"Download signed weld-line fatigue receipt"}).count(),0);
  }
  assert.equal(errors.length,0);await page.screenshot({path:resolve(out,name+".png")});await writeFile(resolve(out,name+".json"),JSON.stringify({source,modes,fatigue,wet,pageErrors:errors}));
 }
}finally{await browser.close()}
