import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
const out=resolve(process.env.EVIDENCE_DIR??"mechanism-benchmark-evidence");
await mkdir(out,{recursive:true});
const url=process.env.APP_URL??"http://127.0.0.1:4194/";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),checks=[],errors=[];
page.on("pageerror",e=>errors.push(String(e)));
const b=(name)=>page.getByRole("button",{name,exact:typeof name==="string"}).first();
const inp=(name)=>page.getByLabel(name,{exact:true}).first();
const click=async name=>b(name).click();
const save=async name=>{const [d]=await Promise.all([page.waitForEvent("download"),b(/^Save/).click()]);const file=resolve(out,name+".g3d.json");await d.saveAs(file);return JSON.parse(await readFile(file,"utf8")).engineering;};
const receipt=async name=>{const [d]=await Promise.all([page.waitForEvent("download"),click("Export benchmark receipt")]);const file=resolve(out,name+".json");await d.saveAs(file);return JSON.parse(await readFile(file,"utf8"));};
const shot=n=>page.screenshot({path:resolve(out,n+".png")});
const check=(name,actual,expected)=>{assert.deepEqual(actual,expected,name);checks.push({name,actual,expected,pass:true});};
try{
 await page.goto(url);await click("3D Piping");await inp("Pipe section").waitFor();
 await inp("Pipe section").selectOption("8/40");await inp("Signed length · m").fill("4");await b(/^Add span/).click();
 const before=await save("before");
 await click("ISO Draw");await page.locator("[data-iso3d-workbench]").waitFor();await shot("iso-before");
 await click("3D Solid");
 // Preserve an unsaved user-authored change and its undo history through benchmark overlay.
 await inp("Signed length · m").fill("2");await b(/^Add span/).click();
 assert(await b(/^Save \*/).isVisible());
 const undoBefore=await b("Undo").getAttribute("title");
 await click("Project");
 const [dirtyDownload]=await Promise.all([page.waitForEvent("download"),click("Export network JSON")]);const dirtyNet=JSON.parse(await readFile(await dirtyDownload.path(),"utf8"));
 await click("Benchmarks");
 await inp("Benchmark mechanism").waitFor();await inp("Benchmark mechanism").selectOption("ALL");
 const ids=await inp("Benchmark case").locator("option").evaluateAll(o=>o.map(v=>v.value));check("catalogue 35 empirical plus two physical",ids.length,37);
 await inp("Benchmark mechanism").selectOption("AIV");
 check("AIV three distinct controls",await inp("Benchmark case").locator("option").count(),3);
 for(const [id,expected] of [["EI08-AIV-D2-RELIEF",164.68326964253205],["EI08-AIV-D2-RECYCLE",159.3667225476451]]){
   await inp("Benchmark case").selectOption(id);
   for(const action of ["Load to 3D","Run CFD","Run FEA","Run CFD → FEA"])assert(await b(action).isDisabled(),id+" must not fabricate "+action);
   await click("Load & check");await page.getByRole("region",{name:"Empirical benchmark result"}).waitFor();
   const r=await receipt(id);check(id+" frozen source identifier",r.caseId,id);check(id+" source-level replay",r.status,"PASS");
   const val=r.rows.find(v=>v.metric==="source_pwl_db");
   assert(Math.abs(val.actual-expected)<1e-8);check(id+" LOF remains unassessed",r.rows.find(v=>v.metric==="lof").actual,null);
   await shot(id);
 }
 await inp("Benchmark case").selectOption("CA-EI04-CYLINDER-HARMONIC");
 assert(await b("Run CFD").isDisabled());assert(await b("Run CFD → FEA").isDisabled());assert(await b("Run FEA").isEnabled());
 await click("Load to 3D");await page.getByText(/Isolated benchmark overlay/).waitFor();await shot("cylinder-preview");
 await click("Run FEA");await page.getByRole("region",{name:"FEA benchmark result"}).waitFor();
 await page.getByText(/PASS · numerical control only/).waitFor({timeout:180000});
 const r=await receipt("cylinder-fea");
 check("actual three independent mesh solves",r.rows.map(v=>v.mesh),[24,48,96]);
 check("runtime",r.rows.every(v=>v.runtime==="ISOLATED_RUST_WASM"),true);
 // Independently derive reference (not from candidate code).
 const E=200e9,R=.25,v=.3,t=.005,p=1e5,eta=.02,q=.5,staticU=(1-v*v)*p*R*R/(E*t),den=(1-q*q)**2+eta*eta;
 const re=staticU*(1-q*q)/den,im=-staticU*eta/den;
 for(const level of r.rows){assert(100*Math.hypot(level.radialRealM-re,level.radialImagM-im)/Math.hypot(re,im)<5);assert(level.residual<=1e-6);}
 check("engineering qualification held",r.engineeringStatus,"HOLD_JUNCTION_FATIGUE_QUALIFICATION");
 await click("Show FEA phase-zero result in 3D");await shot("cylinder-solved");
 await click("Return to project canvas");
 await inp("Benchmark mechanism").selectOption("Cavitation / Flashing");
 await inp("Benchmark case").selectOption("CA-G05-VENTURI-PRESSURE-TRANSFER");
 check("fresh CFD unsupported",await b("Run CFD").isDisabled(),true);
 await click("Load CFD wall to 3D");await page.getByText(/Verified original frame/).waitFor();await shot("cavitation-cfd-wall");
 await click("Load to 3D");await page.getByText(/Reviewed structural midsurface/).waitFor();await shot("cavitation-shell");
 const [deck]=await Promise.all([page.waitForEvent("download"),click("Export exact CFD deck")]);await deck.saveAs(resolve(out,"ca-g05-deck.tar"));
 await click("Replay CFD → Run FEA");await page.getByRole("region",{name:"Coupled benchmark result"}).waitFor({timeout:180000});
 const coupled=await receipt("ca-g05-replay-fea"),c=coupled.comparison;
 check("fresh FEA versus verified archived CFD",c.cfd,"REPLAYED_VERIFIED_ARCHIVE");check("new structural execution",c.fea,"FRESH_EXECUTION");
 check("all signed measures numerically matched",c.status,"PASS");check("33 pressure frames",c.sourceFrames,33);check("257 new responses",c.responseSamples,257);
 check("physical qualification held",c.engineeringStatus,"HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION");assert(c.balance<1e-10);assert(c.residual<1e-6);
 await shot("cavitation-replay-fea");
 await click("Return to project canvas");await click("3D Model");
 check("dirty project remains dirty",await b(/^Save \*/).isVisible(),true);
 check("undo history label retained",await b("Undo").getAttribute("title"),undoBefore);
 const after=await save("after");check("dirty project network unchanged",after.pipingNetwork,dirtyNet);
 await click("Undo");const undo=await save("undo");check("undo after benchmark restores initial network",undo.pipingNetwork,before.pipingNetwork);
 await click("Redo");const redo=await save("redo");check("redo restores exact dirty network",redo.pipingNetwork,dirtyNet);
 await click("ISO Draw");await page.locator("[data-iso3d-workbench]").waitFor();await shot("iso-after");
 const afterIso=await save("after-iso");check("ISO Draw project geometry fidelity",afterIso.pipingNetwork,dirtyNet);
 check("no page errors",errors,[]);
} catch(e){checks.push({name:"browser failure",pass:false,error:String(e)});console.error(e);await shot("failure").catch(()=>{});}
finally{await writeFile(resolve(out,"results.json"),JSON.stringify({checks,errors,browser:browser.version()},null,2));await browser.close();if(checks.some(v=>!v.pass))process.exitCode=1;}
