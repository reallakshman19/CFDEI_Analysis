import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {chromium} from "playwright";
const src=JSON.parse(await readFile(process.argv[2],"utf8"));
const native=JSON.parse(await readFile(process.argv[3],"utf8"));
const out=resolve(process.argv[4]||"ca-g-flash-browser");
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(String(e)));page.setDefaultTimeout(60000);
const receipts=[];
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL||"http://localhost:4193/",{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();
 await page.getByRole("banner").getByRole("button",{name:"+ Blank",exact:true}).click();
 await page.getByText("Nodes: 1 · Segs: 0",{exact:true}).waitFor();
 await page.getByText("EI mechanism coverage · prototype",{exact:true}).click();
 const coverage=page.getByRole("region",{name:"EI mechanism coverage"});
 await coverage.getByRole("button",{name:"Open pressure vapor map",exact:true}).click();
 const panel=page.getByRole("region",{name:"Thermodynamic equilibrium flashing",exact:true});
 await panel.waitFor();
 for(const c of src.cases){
  await panel.getByLabel("TERESA flashing benchmark",{exact:true}).selectOption(c.caseId);
  await panel.getByRole("checkbox",{name:/Reviewed absolute P,T/}).check();
  await panel.getByRole("button",{name:"Run thermodynamic FV benchmark",exact:true}).click();
  await panel.getByText("HOLD_3D_VALVE_FLASHING_AND_LOADS",{exact:true}).waitFor();
  const download=page.waitForEvent("download");
  await panel.getByRole("link",{name:"Download numerical flash receipt",exact:true}).click();
  const r=JSON.parse(await readFile(await(await download).path(),"utf8"));
  const ref=native.find(v=>v.source.caseId===c.caseId);
  assert.equal(r.source.caseId,c.caseId);
  assert.equal(r.status,"HOLD_3D_VALVE_FLASHING_AND_LOADS");
  assert(Math.abs(r.equilibriumMassQuality-c.independentFlashQuality)<1e-7);
  assert(Math.abs(r.equilibriumVoid-c.independentHEMVoid)<1e-7);
  assert.deepEqual(r.stations,ref.stations);
  assert.deepEqual(r.syntheticStartupHistory,ref.syntheticStartupHistory);
  assert(r.relativeGlobalMassResidual<1e-10&&r.relativeGlobalEnthalpyResidual<1e-10);
  if(c.caseId==="TERESA-01"||c.caseId==="TERESA-11"){
   await panel.scrollIntoViewIfNeeded();
   await page.screenshot({path:resolve(out,c.caseId+".png")});
  }
  receipts.push({caseId:c.caseId,massQuality:r.equilibriumMassQuality,void:r.equilibriumVoid,stations:r.stations,relativeGlobalMassResidual:r.relativeGlobalMassResidual,relativeGlobalEnthalpyResidual:r.relativeGlobalEnthalpyResidual});
 }
 await panel.getByLabel("Flash simulation step seconds").fill("0.1");
 await panel.getByText("Result stale: source/settings edited.",{exact:true}).waitFor();
 await panel.getByLabel("Flash axial cells").fill("20");
 await panel.getByRole("button",{name:"Run thermodynamic FV benchmark",exact:true}).click();
 await panel.getByRole("alert").filter({hasText:/Require a reviewed complete/}).waitFor();
 assert.equal(errors.length,0);
 await writeFile(resolve(out,"actual-flash-browser.json"),JSON.stringify({receipts,pageErrors:errors,verifiedJourneys:11,solverParity:"Exact signed numerical history",staleGuard:true,invalidStationRejected:true},null,2));
 console.log("11 exact source/browser FV cases, 22 WMS station outputs, stale and invalid mesh checked; no page errors");
}finally{await browser.close();}
