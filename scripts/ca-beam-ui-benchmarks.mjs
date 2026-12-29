import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
await ctx.addInitScript(()=>Object.defineProperty(window,"showSaveFilePicker",{value:undefined,configurable:true}));
const page=await ctx.newPage();page.setDefaultTimeout(60000);
const errors=[],cases=[];page.on("pageerror",e=>errors.push(String(e)));
const out=process.env.SCREENSHOT_DIR||"browser-evidence";
const evidence={cases,pageErrors:errors};
const shot=name=>page.screenshot({path:resolve(out,name+".png")});
const ro=.2191/2,ri=ro-.00818,L=8,w=7850*Math.PI*(ro*ro-ri*ri)*9.80665,I=Math.PI/4*(ro**4-ri**4);
const material={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,cyclicFactorF:1};
const panel=page.getByRole("region",{name:"Pipe stress source review"}),dialog=page.getByRole("dialog",{name:/V1.3 Nonlinear 3D Pipe Stress/});
async function saveVisibleNetwork(){
 const download=page.waitForEvent("download");await page.getByRole("button",{name:/^Save/}).click();
 const file=await download, bytes=await readFile(await file.path());
 await page.getByRole("button",{name:"Saved",exact:true}).waitFor();
 return JSON.parse(bytes).engineering.pipingNetwork;
}
async function resultCsv(){
 await dialog.getByText("Accepted signed case results / CSV",{exact:true}).click();
 await dialog.getByLabel("Case",{exact:true}).selectOption("SUS");
 await dialog.getByLabel("Table",{exact:true}).selectOption("stress");
 const pending=page.waitForEvent("download");await dialog.getByRole("button",{name:"Export CSV"}).click();
 const csv=await readFile(await (await pending).path(),"utf8");
 const row=csv.trim().split("\n")[1].split(",").map(x=>x.replaceAll('"',""));
 return {csv,stressMpa:Number(row[2]),ratio:Number(row[5])};
}
async function runCase(fixed,fluidDensity=0){
 const name=fluidDensity?"CA-EI01-wet-cantilever":fixed?"CA-B04-fixed-fixed":"CA-B03-cantilever";
 await page.getByRole("banner").getByRole("button",{name:"+ Blank",exact:true}).click();
 await page.getByText("Nodes: 1 · Segs: 0",{exact:true}).waitFor();
 // Author geometry and explicit restraint via the actual canvas HUD, not state injection or import.
 await page.getByRole("button",{name:"- Remove Source",exact:true}).click();
 await page.getByRole("button",{name:"+anchor",exact:true}).click();
 await page.getByRole("button",{name:"+ Route Here",exact:true}).click();
 await page.getByRole("button",{name:"X",exact:true}).click();
 await page.getByLabel("Quick length meters").fill("8");
 await page.getByRole("button",{name:"Add m",exact:true}).click();
 await page.getByText("Nodes: 2 · Segs: 1",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Select",exact:true}).click();
 await page.getByRole("button",{name:/^N-2 FIT/}).click();
 if(fixed)await page.getByRole("button",{name:"+anchor",exact:true}).click();
 else await page.getByLabel("Node Kind",{exact:true}).selectOption("free");
 const net=await saveVisibleNetwork();
 assert.equal(net.nodes.length,2);assert.equal(net.segments.length,1);
 const seg=net.segments[0],a=net.nodes[0].positionM,b=net.nodes[1].positionM;
 assert(Math.abs(Math.hypot(...a.map((x,i)=>b[i]-x))-L)<1e-10);
 assert.equal(seg.outerDiameterMm,219.1);assert.equal(seg.wallThicknessMm,8.18);
 assert.equal(net.nodes.flatMap(n=>n.supports??[]).length,fixed?2:1);
 assert(net.nodes.flatMap(n=>n.supports??[]).every(x=>x.family==="ANCHOR"));
 await shot(name+"-authored");
 if(!await panel.isVisible())await page.getByRole("button",{name:"Export Network → B31.3 Pipe Stress (V1.3)",exact:true}).click();
 await panel.getByText("Reviewed material / allowable basis",{exact:true}).click();
 const allowable=fixed?1e6:138e6;
 for(const [key,value] of Object.entries({...material,allowableScPa:allowable,allowableShPa:allowable}))await panel.locator('input[aria-label$="m:'+key+'"]').fill(String(value));
 await panel.getByLabel("Liberal allowable").selectOption("no");
 await panel.getByText("Reviewed operating conditions (1)",{exact:true}).click();
 await panel.getByText(seg.label,{exact:true}).click();
 for(const key of ["pressurePa","deltaTempC","fluidDensityKgM3","insulationMassKgM","corrosionAllowanceMm"])await panel.locator('input[aria-label$="'+seg.id+':'+key+'"]').fill(key==="fluidDensityKgM3"?String(fluidDensity):"0");
 await panel.getByRole("checkbox",{name:/I reviewed all entered properties/}).check();
 await panel.getByRole("status").getByText(/INPUT READY/).waitFor();
 await panel.getByRole("button",{name:"Transfer reviewed model to solver"}).click();
 await dialog.waitFor();
 await dialog.getByRole("button",{name:/Verify Full Nonlinear System in Rust WASM/}).click();
 await dialog.getByText(/· Rust WASM/).waitFor();
 const actual=await resultCsv(),massPerM=w/9.80665+fluidDensity*Math.PI*ri**2,expected=massPerM*9.80665*L**2/(fixed?12:2)/(I/ro)/1e6;
 const refMode1=1.875104068711961**2/(2*Math.PI*L**2)*Math.sqrt(200e9*I/massPerM);
 let mode1Hz=null,mode2Hz=null;
 if(!fixed){mode1Hz=Number(await dialog.getByTestId("cold-mode-1-hz").textContent());mode2Hz=Number(await dialog.getByTestId("cold-mode-2-hz").textContent());assert(Math.abs(mode1Hz-refMode1)/refMode1<=.05);assert(Math.abs(mode2Hz-refMode1)/refMode1<=.05);}
 const errorPct=Math.abs(actual.stressMpa-expected)/expected*100;
 assert(errorPct<=5,JSON.stringify({expected,actual,errorPct}));
 assert(fixed?actual.ratio>1:actual.ratio<1);
 await writeFile(resolve(out,name+".csv"),actual.csv);
 cases.push({name,expected,actualMpa:actual.stressMpa,errorPct,ratio:actual.ratio,lengthM:L,fluidDensity,massPerM,refMode1:fixed?null:refMode1,mode1Hz,mode2Hz,anchors:fixed?2:1,method:"Actual UI Rust WASM beam FEA"});
 await shot(name+"-solved");
 if(fluidDensity){
  await dialog.getByText("Coherent harmonic response · bounded beam FEA",{exact:true}).click();
  const harmonic=dialog.getByRole("region",{name:"Coherent harmonic response"});
  const getReceipt=async()=>{const ev=page.waitForEvent("download");await harmonic.getByRole("button",{name:"Export coherent harmonic receipt"}).click();return JSON.parse(await readFile(await (await ev).path(),"utf8"));};
  await harmonic.getByRole("button",{name:"Stage CA-EI05 example forces"}).click();
  await harmonic.getByRole("checkbox",{name:/I reviewed the coherent excitation/}).check();
  await harmonic.getByRole("button",{name:"Solve coherent harmonic candidate"}).click();
  await harmonic.getByRole("region",{name:"Harmonic result receipt"}).waitFor();
  const mech=await getReceipt(),omega=2*Math.PI*2,E=200e9,A=Math.PI*(ro*ro-ri*ri),mass=massPerM,k=(omega*omega*mass/(E*I))**.25,z=k*L;
  const bend=(Math.cosh(z)*Math.sin(z)-Math.sinh(z)*Math.cos(z))/(E*I*k**3*(1+Math.cosh(z)*Math.cos(z))),ka=omega*Math.sqrt(7850/E),axial=Math.tan(ka*L)/(E*A*ka);
  assert(Math.abs(mech.result.tipRealM[0]-1000*axial)/Math.abs(1000*axial)<.01);assert(Math.abs(mech.result.tipRealM[1]-200*bend)/Math.abs(200*bend)<.01);assert(Math.abs(mech.result.tipImagM[2]-100*bend)/Math.abs(100*bend)<.01);
  await shot("CA-EI05-mechanical-harmonic");
  await harmonic.getByLabel("Harmonic excitation",{exact:true}).selectOption("closed_cap");
  assert.equal(await harmonic.getByRole("region",{name:"Harmonic result receipt"}).count(),0);
  for(const [label,value] of [["Frequency (Hz)","42.5"],["Beam elements","16"],["Loss factor","0"],["Sound speed (m/s)","1400"],["Mean acoustic pressure (Pa absolute)","4000000"],["Kinematic viscosity (m²/s)","0"],["Acoustic attenuation factor","0.005"],["Real volume flow (m³/s peak)","0.001"],["Imag volume flow (m³/s peak)","0"]])await harmonic.getByLabel(label,{exact:true}).fill(value);
  await harmonic.getByLabel("Source evidence",{exact:true}).fill("Authored synthetic terminal blind-cap control; mean pressure omitted from structural incremental response");
  await harmonic.getByRole("checkbox",{name:/I reviewed the coherent excitation/}).check();await harmonic.getByRole("button",{name:"Solve coherent harmonic candidate"}).click();await harmonic.getByRole("region",{name:"Harmonic result receipt"}).waitFor();
  const cap=await getReceipt(),b=2*Math.PI*42.5*L/1400,a=.005*b,pr=Math.sinh(a)*Math.cos(b),pi=Math.cosh(a)*Math.sin(b),den=pr*pr+pi*pi,refR=.001*1000*1400*pr/den,refI=-.001*1000*1400*pi/den,ka2=2*Math.PI*42.5*Math.sqrt(7850/E),axial2=Math.tan(ka2*L)/(E*A*ka2);
  assert(Math.abs(cap.load.peakForceRealN[0]-refR)/Math.abs(refR)<1e-9);assert(Math.abs(cap.load.peakForceImagN[0]-refI)/Math.abs(refI)<1e-9);
  assert(Math.abs(cap.result.tipRealM[0]-refR*axial2)/Math.abs(refR*axial2)<.01);assert(Math.abs(cap.result.tipImagM[0]-refI*axial2)/Math.abs(refI*axial2)<.01);
  await shot("CA-EI03-coherent-cap-harmonic");
  await harmonic.getByLabel("Sound speed (m/s)",{exact:true}).fill("1390");assert.equal(await harmonic.getByRole("region",{name:"Harmonic result receipt"}).count(),0);
  evidence.harmonicReceipts={mech:{actual:mech.result,reference:[1000*axial,200*bend,100*bend]},cap:{actual:cap.result,referenceForce:[refR,refI],referenceTip:[refR*axial2,refI*axial2]},staleInvalidated:true};
  await writeFile(resolve(out,"ca-ei-coherent-harmonic-receipts.json"),JSON.stringify({mech,cap},null,2));
  await dialog.getByText("Coherent surge response · bounded axial transient FEA",{exact:true}).click();
  const surge=dialog.getByRole("region",{name:"Coherent surge response"});
  await surge.getByRole("button",{name:"Stage CA-EI06 example inputs"}).click();await surge.getByRole("checkbox",{name:/I reviewed the physical closed cap/}).check();
  await surge.getByRole("button",{name:"Solve coherent surge candidate"}).click();await surge.getByRole("region",{name:"Surge transient result receipt"}).waitFor({timeout:120000});
  const ev=page.waitForEvent("download");await surge.getByRole("button",{name:"Export coherent surge receipt"}).click();const surgeReceipt=JSON.parse(await readFile(await (await ev).path(),"utf8"));
  const sr=surgeReceipt.result,forces=sr.cap.history.map(h=>h.forceN[0]),times=sr.cap.history.map(h=>h.timeS),dt=sr.cap.dtS,modalMass=7850*A*L/2,refHistory=new Float64Array(forces.length);
  for(let mode=0;mode<512;mode++){const wn=(mode+.5)*Math.PI/L*Math.sqrt(E/7850),c0=Math.cos(wn*dt),s0=Math.sin(wn*dt);let q=0,v=0;for(let j=1;j<forces.length;j++){const ff=forces[j-1]/modalMass,sl=(forces[j]-forces[j-1])/(modalMass*dt),next=q*c0+v*s0/wn+ff*(1-c0)/wn**2+sl*(dt-s0/wn)/wn**2;v=-q*wn*s0+v*c0+ff*s0/wn+sl*(1-c0)/wn**2;q=next;refHistory[j]+=q;}}
  assert.equal(sr.sourcePressure.runtime,"Rust WASM");assert.equal(sr.result.history.length,refHistory.length);
  const surgeRmsPct=100*Math.sqrt(sr.result.history.reduce((a,x,i)=>a+(x.tipAxialM-refHistory[i])**2,0)/refHistory.reduce((a,x)=>a+x*x,0));assert(surgeRmsPct<5);
  assert(Math.abs(sr.cap.history.find(h=>Math.abs(h.timeS-.012)<1e-9).deltaPressurePa-200000)<1e-4);
  evidence.surgeAxial={rmsErrorPct:surgeRmsPct,actualPeakM:sr.result.peakTipAxialM,referenceSamplePeakM:Math.max(...refHistory.map(Math.abs)),runtime:sr.sourcePressure.runtime,sourceNodeId:sr.cap.nodeId};
  await writeFile(resolve(out,"ca-ei-surge-axial-receipt.json"),JSON.stringify({...surgeReceipt,referenceTimeS:times,referenceTipM:Array.from(refHistory),rmsErrorPct:surgeRmsPct},null,2));await shot("CA-EI06-coherent-surge-axial");
  await surge.getByLabel("Reservoir pressure step Pa",{exact:true}).fill("-100000");assert.equal(await surge.getByRole("region",{name:"Surge transient result receipt"}).count(),0);
 }
 await dialog.getByRole("button",{name:"Close",exact:true}).click();
}
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL||"http://localhost:4188/",{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();
 await runCase(false);await runCase(true);await runCase(false,1000);
 const dry=cases[0],wet=cases[2];assert(Math.abs(wet.mode1Hz/dry.mode1Hz-Math.sqrt(dry.massPerM/wet.massPerM))<.01);
 // Separate replay of the user-facing validation library; the manual cases above remain from scratch.
 await page.getByRole("button",{name:"Engineering benchmarks",exact:true}).click();
 await page.getByRole("region",{name:"Engineering benchmark library"}).getByRole("button",{name:/CA-B04/}).click();
 const record=panel.getByRole("region",{name:"Benchmark validation record"});
 await record.getByText(/8.076128 MPa/).waitFor();
 await record.getByRole("button",{name:"Stage exact benchmark review inputs"}).click();
 await panel.getByRole("status").getByText(/INPUT READY/).waitFor();
 assert(await panel.getByRole("button",{name:"Transfer reviewed model to solver"}).isDisabled());
 await panel.getByRole("checkbox",{name:/I reviewed all entered properties/}).check();
 await panel.getByRole("button",{name:"Transfer reviewed model to solver"}).click();
 await dialog.getByRole("button",{name:/Verify Full Nonlinear System in Rust WASM/}).click();
 await dialog.getByText(/· Rust WASM/).waitFor();
 const loaded=await resultCsv();assert(Math.abs(loaded.stressMpa-cases[1].expected)<1e-7&&loaded.ratio>1);
 evidence.catalogReplay={id:"CA-B04",actualMpa:loaded.stressMpa,ratio:loaded.ratio,explicitAcceptance:true};
 await shot("CA-B04-loadable-benchmark-verified");
 await dialog.getByRole("button",{name:"Close",exact:true}).click();
 if(!await page.getByRole("region",{name:"Engineering benchmark library"}).isVisible())await page.getByRole("button",{name:"Engineering benchmarks",exact:true}).click();
 await page.getByRole("region",{name:"Engineering benchmark library"}).getByRole("button",{name:/CA-EI01-WET/}).click();
 const wetRecord=panel.getByRole("region",{name:"Benchmark validation record"});await wetRecord.getByText(/2.483548 Hz/).waitFor();
 await wetRecord.getByRole("button",{name:"Stage exact benchmark review inputs"}).click();await panel.getByRole("status").getByText(/INPUT READY/).waitFor();assert(await panel.getByRole("button",{name:"Transfer reviewed model to solver"}).isDisabled());
 await panel.getByRole("checkbox",{name:/I reviewed all entered properties/}).check();await panel.getByRole("button",{name:"Transfer reviewed model to solver"}).click();
 await dialog.getByRole("button",{name:/Verify Full Nonlinear System in Rust WASM/}).click();await dialog.getByText(/· Rust WASM/).waitFor();
 const wetHz=Number(await dialog.getByTestId("cold-mode-1-hz").textContent());assert(Math.abs(wetHz-cases[2].refMode1)/cases[2].refMode1<.05);
 evidence.wetCatalogReplay={id:"CA-EI01-WET",actualHz:wetHz,referenceHz:cases[2].refMode1,explicitAcceptance:true};await shot("CA-EI01-wet-loadable-benchmark");
 assert.equal(errors.length,0,errors);
}catch(err){evidence.error=String(err);evidence.visibleText=(await page.locator("body").innerText()).slice(-30000);await shot("ca-beam-ui-held");throw err;}
finally{await writeFile(resolve(out,"ca-beam-ui-benchmarks.json"),JSON.stringify(evidence,null,2));await browser.close();}
