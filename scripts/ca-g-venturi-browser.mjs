import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
const out=process.env.SCREENSHOT_DIR||"ca-g-browser";await mkdir(out,{recursive:true});
const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
 const ctx=await b.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(String(e)));p.setDefaultTimeout(60000);
 await p.goto(process.env.PIPE_STRESS_BROWSER_URL||"http://127.0.0.1:4188/",{waitUntil:"networkidle"});
 await p.getByRole("button",{name:"Piping (EI)",exact:true}).click();
 await p.getByRole("banner").getByRole("button",{name:"+ Blank",exact:true}).click();
 await p.getByRole("button",{name:/OpenFOAM \(V3\)|Live CFD \(V3\)/}).first().click();
 const foam=p.getByRole("dialog",{name:/Vertical 3 Live WSL2 OpenFOAM CFD Daemon/});await foam.waitFor();
 await foam.getByLabel("Case name",{exact:true}).fill("venturi_CA_G_UI");
 await foam.getByLabel("Domain Topology",{exact:true}).selectOption("cavitation_venturi");
 const region=foam.getByRole("region",{name:"3D venturi cavitation FVM"});await region.waitFor();
 assert(await foam.getByRole("button",{name:/Submit & Solve in WSL2/}).isDisabled());
 const receipts=[];
 for(const regime of ["bubbly","reentrant","liquid"]){
  await region.getByLabel("Venturi source case").selectOption(regime);
  const ev=p.waitForEvent("download");await foam.getByRole("button",{name:".tar",exact:true}).click();
  const path=await (await ev).path(),members=execFileSync("tar",["-tf",path],{encoding:"utf8"}).split("\n");
  const get=s=>execFileSync("tar",["-xOf",path,members.find(x=>x.endsWith(s))],{encoding:"utf8"});
  const receipt=JSON.parse(get("venturiBenchmark.json"));assert.equal(receipt.regime,regime);assert.equal(receipt.status,"HOLD_EXPERIMENTAL_PHASE_AVERAGE_AND_ACOUSTIC_COLLAPSE");
  assert.match(get("0/alpha.water"),/internalField uniform 1/);assert.match(get("constant/transportProperties"),/SchnerrSauer/);assert.match(get("system/blockMeshDict"),/arc /);
  receipts.push(receipt);await p.screenshot({path:resolve(out,`CA-G-venturi-${regime}.png`)});
 }
 await region.getByLabel("Venturi source case").selectOption("bubbly");
 await region.getByLabel("Alpha numerical method").selectOption("RAW_L1_LIMITER8");
 const rawEv=p.waitForEvent("download");await foam.getByRole("button",{name:".tar",exact:true}).click();
 const rawPath=await (await rawEv).path(),rawMembers=execFileSync("tar",["-tf",rawPath],{encoding:"utf8"}).split("\n");
 const rawRead=s=>execFileSync("tar",["-xOf",rawPath,rawMembers.find(x=>x.endsWith(s))],{encoding:"utf8"});
 const rawReceipt=JSON.parse(rawRead("venturiBenchmark.json"));assert.equal(rawReceipt.alphaNumericalMode,"RAW_L1_LIMITER8");assert.equal(rawReceipt.alphaNumericalControls.rawL1ToleranceM3s,1e-10);assert.match(rawRead("system/fvSolution"),/nLimiterIter 8;.*norm none; log 2; tolerance 1e-10;/);receipts.push(rawReceipt);
 await p.screenshot({path:resolve(out,"CA-G-venturi-raw-alpha-candidate.png")});
 await region.getByLabel("Alpha numerical method").selectOption("SCALED_DEFAULT");
 await region.getByRole("checkbox",{name:/Record signed wall pressure history/}).check();
 const historyEv=p.waitForEvent("download");await foam.getByRole("button",{name:".tar",exact:true}).click();
 const historyPath=await (await historyEv).path(),historyMembers=execFileSync("tar",["-tf",historyPath],{encoding:"utf8"}).split("\n");
 const historyRead=s=>execFileSync("tar",["-xOf",historyPath,historyMembers.find(x=>x.endsWith(s))],{encoding:"utf8"});
 const historyReceipt=JSON.parse(historyRead("venturiBenchmark.json"));assert.equal(historyReceipt.pressureHistory.pressureReferencePa,40000);assert.equal(historyReceipt.pressureHistory.intervalS,.001);assert.match(historyRead("system/controlDict"),/physicalWallForce/);
 receipts.push(historyReceipt);
 await region.getByLabel("Absolute vapour pressure (Pa)").fill("1000000");
 await foam.getByRole("button",{name:".tar",exact:true}).click();
 await foam.getByText(/Bounded 3D venturi mesh/).waitFor();
 assert.deepEqual(errors,[]);await writeFile(resolve(out,"venturi-ui-receipts.json"),JSON.stringify({receipts,errors},null,2));
}finally{await b.close();}
