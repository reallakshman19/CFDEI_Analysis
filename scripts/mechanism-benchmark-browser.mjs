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
 const ids=await inp("Benchmark case").locator("option").evaluateAll(o=>o.map(v=>v.value));check("catalogue 35 empirical plus twelve controls",ids.length,47);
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
 await click("Return to project canvas");
 for(const [mechanism,expectedCount] of [["FIT",22],["FIP",3]]){
  await inp("Benchmark mechanism").selectOption(mechanism);
  const ids=(await inp("Benchmark case").locator("option").evaluateAll(o=>o.map(v=>v.value))).filter(id=>!id.startsWith("CA-EI"));
  check(mechanism+" empirical case count",ids.length,expectedCount);
  for(const id of ids){
   await inp("Benchmark case").selectOption(id);assert(await b("Run CFD").isDisabled());assert(await b("Run FEA").isDisabled());assert(await b("Run CFD → FEA").isDisabled());
   await click("Load to 3D");await page.getByText(/Isolated benchmark overlay/).waitFor();
   await click("Load & check");await page.getByRole("region",{name:"Empirical benchmark result"}).waitFor();
   const rr=await receipt(id);assert.equal(rr.status,"PASS");assert.equal(rr.caseId,id);
  }
  check(mechanism+" all empirical geometry/check journeys",ids.length,expectedCount);await shot(mechanism+"-source-preview");
 }
 await inp("Benchmark case").selectOption("CA-EI03-COHERENT-CAP-HARMONIC");assert(await b("Run CFD").isDisabled());await click("Run acoustics → FEA");await page.getByText("PASS · numerical control only",{exact:true}).waitFor();
 const fip=await receipt("FIP-cap");check("FIP cap 3 meshes",fip.rows.map(r=>r.mesh),[4,8,16]);check("FIP signed pressure/force/stress/displacement witnesses",fip.rows.flatMap(r=>r.checks).filter(c=>c.passed).length,24);await shot("FIP-cap-solved");
 await inp("Benchmark mechanism").selectOption("FIT");await inp("Benchmark case").selectOption("CA-EI02-COHERENT-POINT-FORCE-PSD");await click("Run FEA");await page.getByText("PASS · numerical control only",{exact:true}).waitFor();
 const fit=await receipt("FIT-PSD");check("FIT PSD 3 meshes",fit.rows.map(r=>r.mesh),[4,8,16]);for(const r of fit.rows)assert(Math.abs(r.result.rootStressRmsMpa/4.888747336309816-1)<.005);check("FIT PSD comparison passes",fit.rows.every(r=>r.passed),true);await shot("FIT-PSD-solved");
 await inp("Benchmark case").selectOption("CA-EI02-LAMINAR-ROUND-PIPE");assert(await b("Run CFD").isDisabled());await click("Replay CFD & check");await page.getByRole("region",{name:"FIT CFD replay result"}).waitFor();
 const lam=await receipt("FIT-round-pipe");check("FIT CFD archived mesh sizes",lam.rows.map(r=>r.cells),[640,1280,1920]);check("FIT CFD replay scope",lam.execution,"REPLAYED_ACTUAL_CFD_FIELDS");check("FIT CFD all signed checks",lam.rows.every(r=>r.passed),true);
 for(const n of [16,32,48]){await inp("CFD deck mesh").selectOption(String(n));const [d]=await Promise.all([page.waitForEvent("download"),click("Export exact CFD deck")]);await d.saveAs(resolve(out,"round_pipe_"+n+".tar"));}
 await shot("FIT-round-pipe-replay");
 await click("Return to project canvas");
 await inp("Benchmark mechanism").selectOption("TRANS");
 await inp("Benchmark case").selectOption("EI08-TRANS-D4");assert(await b("Load to 3D").isDisabled());await click("Load & check");await page.getByRole("region",{name:"Empirical benchmark result"}).waitFor();check("TRANS D4 reference",(await receipt("TRANS-D4")).status,"PASS");
 await inp("Benchmark case").selectOption("TRANS-01");assert(await b("Load to 3D").isEnabled());await click("Load to 3D");await page.getByText(/Isolated benchmark overlay/).waitFor();await click("Load & check");check("TRANS reach reference",(await receipt("TRANS-01")).status,"PASS");
 await inp("Benchmark case").selectOption("CA-EI06-COHERENT-SURGE-CAP");assert(await b("Run CFD").isDisabled());await click("Load to 3D");await page.getByText(/Isolated benchmark overlay/).waitFor();await click("Run hydraulics → FEA");await page.getByText("PASS · numerical control only",{exact:true}).waitFor({timeout:180000});
 const surge=await receipt("surge-transient");
 check("surge six signed mesh runs",surge.rows.map(r=>[r.step,r.mesh]),[[100000,16],[100000,32],[100000,64],[-100000,16],[-100000,32],[-100000,64]]);
 for(const row of surge.rows){
  assert(row.passed);const cap=row.receipt.cap,history=row.receipt.result.history,area=Math.PI*.20274**2/4;
  check("fresh MOC "+row.step+" "+row.mesh,row.receipt.sourcePressure.runtime,"Rust WASM");
  for(const [i,mult] of [[10,0],[30,2],[65,0]]){assert(Math.abs(cap.history[i].deltaPressurePa-mult*row.step)<.001);assert(Math.abs(history[i].forceN-mult*row.step*area)<.001);}
  assert(row.rmsPct<5);assert(row.peakPct<5);
 }
 for(let n=0;n<3;n++)assert(surge.rows[n].receipt.result.history.every((h,i)=>Math.abs(h.tipAxialM+surge.rows[n+3].receipt.result.history[i].tipAxialM)<1e-10));
 check("surge engineering hold",surge.engineeringStatus,"HOLD_PHYSICAL_SURGE_FATIGUE");await shot("surge-transient-solved");
 await click("Return to project canvas");
 await inp("Benchmark mechanism").selectOption("SBC");await inp("Benchmark case").selectOption("SBC-01");assert(await b("Run FEA").isDisabled());await click("Load to 3D");await page.getByText(/Isolated benchmark overlay/).waitFor();await click("Load & check");
 const sbc=await receipt("SBC-01");check("SBC source check",sbc.status,"PASS");assert.equal(sbc.inputs.tip_force_n,10);await shot("SBC-original");
 await inp("Benchmark mechanism").selectOption("Thermowell");await inp("Benchmark case").selectOption("TW-TT-001");assert(await b("Run FEA").isDisabled());await click("Load to 3D");await page.getByText(/Root OD.*Tip OD/).waitFor();await click("Load & check");
 const tw=await receipt("TW-TT-001");check("TW source check",tw.status,"PASS");check("published excitation separate",tw.published.excitation_hz,100.8);await shot("TW-tapered");
 await inp("Benchmark case").selectOption("CA-EI08-UNIFORM-APPENDAGE");assert(await b("Run CFD").isDisabled());await click("Run FEA");await page.getByText("PASS · numerical control only",{exact:true}).waitFor({timeout:180000});
 const app=await receipt("appendage-fe");check("12 fresh uniform FE runs",app.rows.length,12);check("TypeScript scope",app.rows.every(r=>r.runtime==="TYPESCRIPT_BEAM_FE"&&r.passed),true);
 for(const row of app.rows){const v=row.result,expected=row.tip===0?[60.359002,56.132732]:[31.330722,30.700689];assert(Math.abs(v.dryFrequencyHz/expected[0]-1)<.001);assert(Math.abs(v.wetFrequencyHz/expected[1]-1)<.001);assert(Math.abs(v.signedRootMomentNm/(row.load*.6**2/2)-1)<1e-6);assert(Math.sign(v.staticTipM)===Math.sign(row.load));assert(Math.sign(v.signedRootStressPa)===Math.sign(row.load));}
 check("appendage engineering hold",app.engineeringStatus,"HOLD_WELD_WAKE_MOUNTING_FATIGUE");await shot("appendage-fe-solved");
 await click("Return to project canvas");
 await inp("Benchmark mechanism").selectOption("Mechanical");await inp("Benchmark case").selectOption("CA-EI05-PHASE-LINKED-FATIGUE");
 assert(await b("Run CFD").isDisabled());await click("Load to 3D");await page.getByText(/Isolated benchmark overlay/).waitFor();
 await click("Load & check static screen");await page.getByRole("region",{name:"Mechanical static screen result"}).waitFor();await page.getByText("PASS · separate analytical screen",{exact:true}).waitFor();
 await click("Run FEA → fatigue");await page.getByText("PASS · numerical control only",{exact:true}).waitFor({timeout:180000});
 const mech=await receipt("mechanical-fatigue");check("nine fresh harmonic solves",mech.rows.length,9);check("18 phase/fiber histories",mech.rows.flatMap(r=>r.fibers).length,18);
 const expectRanges={0:[0,73.8116979343],90:[52.1927521402,52.1927521402],180:[73.8116979343,0]};
 check("independent static mechanical screen",mech.screen.passed,true);
 for(const row of mech.rows){assert(row.passed);assert.equal(row.runtime,"TYPESCRIPT_HARMONIC_BEAM_AND_RAINFLOW");for(const [i,f] of row.fibers.entries()){const expected=expectRanges[row.phase][i];assert(Math.abs(f.range-expected)<.3691);assert(Math.abs(f.fatigue.totalDamage-(expected/100)**3/1e6)<6.1e-9);assert.equal(f.radial[2],i===0?1:-1);assert.equal(f.stationM,0);assert.equal(f.spec.blocks[0].samples[64].stressMpa,f.spec.blocks[0].samples[0].stressMpa);assert.equal(f.spec.blocks[0].repetitions,1);}}
 check("same fixed-fiber fatigue witness",mech.rows.every(r=>r.fibers.every(f=>f.passed)),true);check("mechanical engineering hold",mech.engineeringStatus,"HOLD_PHYSICAL_EXCITATION_WELD_FATIGUE");await shot("mechanical-linked-fatigue");
 await click("Return to project canvas");await inp("Benchmark mechanism").selectOption("Fatigue");await inp("Benchmark case").selectOption("CA-EI09-HAND-HISTORY");assert(await b("Load to 3D").isDisabled());assert(await b("Run FEA").isDisabled());assert(await b("Run CFD").isDisabled());assert.equal(await page.getByRole("region",{name:"Linked mechanical fatigue benchmark result"}).count(),0);
 await click("Load & check");await page.getByRole("region",{name:"Hand fatigue benchmark result"}).waitFor();const hand=await receipt("fatigue-hand");check("hand fatigue remains separate",hand.passed,true);check("hand history cycles",hand.result.blockResults.map(b=>b.cycles),[20,10]);assert(Math.abs(hand.result.totalDamage-.0002064)<1e-12);await shot("fatigue-hand");
 await inp("Benchmark mechanism").selectOption("Multiphase slugging");await inp("Benchmark case").selectOption("CA-G04-WASP-SLUG-REPLAY");assert(await b("Run CFD").isDisabled());assert(await b("Run FEA").isDisabled());
 await click("View 37 m source bore");await page.getByText(/Isolated benchmark overlay/).waitFor();await shot("slug-wasp-source-bore");
 await click("Replay CFD & check");await page.getByRole("region",{name:"Slug CFD replay result"}).waitFor();
 for(const tag of ["coarse","fine","fine_time","fine_seed"]){
  await inp("Archived slug case").selectOption(tag);
  for(const t of ["0.7","0.8","0.9"]){
   await inp("Slug threshold").selectOption(t);const w=await receipt("slug-"+tag+"-"+t);await page.waitForTimeout(700);
   assert.equal(w.execution,"REPLAYED_ACTUAL_SOLVER_RECEIPT");assert.equal(w.freshCfd,false);assert.equal(w.fea,"SOURCE_REQUIRED");
   assert(Math.abs(w.rows[2].qualifiedWindowS-5.866692058655494)<1e-12);assert(Math.abs(w.rows[3].qualifiedWindowS-5.723862121500667)<1e-12);assert.equal(w.rows[6].qualifiedCount,null);assert.equal(w.rows[6].qualifiedHz,null);assert.equal(w.rows[6].qualifiedState,"NOT_PAIRABLE_NO_DOWNSTREAM_STATION");if(tag==="fine_seed"&&t==="0.7"){assert.equal(w.rows[3].rawCount,3);assert.equal(w.rows[3].qualifiedCount,2);assert(Math.abs(w.rows[3].qualifiedHz-.34941442640404574)<1e-12);}if(tag==="fine"&&t==="0.7"){assert.equal(w.rows[3].rawCount,2);assert.equal(w.rows[3].qualifiedCount,0);}
  }
  const [d]=await Promise.all([page.waitForEvent("download"),click("Export exact CFD deck")]);await d.saveAs(resolve(out,"slug_"+tag+".tar"));
 }
 check("12 WASP archived threshold/mesh journeys",12,12);await shot("slug-wasp-replay");
 await click("Return to project canvas");await inp("Benchmark case").selectOption("CA-H02-MOHMMED-SLUG-REPLAY");assert(await b("Run FEA").isDisabled());await click("Replay CFD & check");await page.getByRole("region",{name:"Slug CFD replay result"}).waitFor();
 for(const tag of ["h02_coarse","h02_fine"]){await inp("Archived slug case").selectOption(tag);
  for(const t of ["0.8","0.85","0.9"]){await inp("Slug threshold").selectOption(t);const h=await receipt("slug-"+tag+"-"+t);await page.waitForTimeout(700);assert.equal(h.h02.speedQualifiedEvents,0);assert.equal(h.h02.meanTransitLengthProxyOverD,null);assert.equal(h.h02.publishedApproxHz,.671841);assert(h.h02.observationSeconds>=30);}
  const [d]=await Promise.all([page.waitForEvent("download"),click("Export exact CFD deck")]);await d.saveAs(resolve(out,tag+".tar"));
 }
 check("6 H02 source-qualified replay journeys",6,6);await shot("slug-h02-replay");
 await inp("Benchmark case").selectOption("CA-EI07-PRESCRIBED-ELBOW-MOMENTUM");assert(await b("Run FEA").isDisabled());assert(await b("Run CFD").isDisabled());
 for(const length of [.4,.1])for(const rot of ["original","rotated"]){await inp("Plug length").selectOption(String(length));await inp("Elbow rotation").selectOption(rot);await click("Run analytical momentum");await page.getByText("PASS · numerical control only",{exact:true}).waitFor();const q=await receipt("slug-elbow-"+length+"-"+rot);await page.waitForTimeout(700);assert(q.passed);assert(q.maxForceErrorN<.0001);assert(q.impulseErrorPct<.2);assert.equal(q.result.status,"HOLD_TOTAL_FORCE_AND_STRUCTURAL_TRANSFER");if(length===.1){assert(Math.abs(q.maxExcess-15.389400725088148)<1e-7);assert(Math.abs(q.referenceImpulse[0]-1.5550883635269477)<1e-10);assert(q.maxWet<q.result.bendLengthM);}}
 check("four fresh signed elbow controls",4,4);await shot("slug-elbow-short-rotated");await click("Return to project canvas");
 await inp("Benchmark mechanism").selectOption("ALL");
 for(const id of ["EI08-CAV-FLASH-1","EI08-CAV-FLASH-2","CAV_FLASH-01","EI08-SBC-D5"]){await inp("Benchmark case").selectOption(id);for(const action of ["Load to 3D","Run CFD","Run FEA","Run CFD → FEA"])assert(await b(action).isDisabled());await click("Load & check");const r=await receipt(id);check(id+" pressure/score-only reference",r.status,"PASS");await page.waitForTimeout(700);}
 await click("3D Model");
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
