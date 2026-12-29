import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {resolve} from "node:path";
import {readFile,writeFile} from "node:fs/promises";
import {chromium} from "playwright";
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
await ctx.addInitScript(()=>Object.defineProperty(window,"showSaveFilePicker",{value:undefined,configurable:true}));
const page=await ctx.newPage();page.setDefaultTimeout(60000);
const errors=[],workers=[];page.on("pageerror",e=>errors.push(String(e)));page.on("worker",w=>workers.push(w.url()));
const out=process.env.SCREENSHOT_DIR||"browser-evidence";
const shot=(name)=>page.screenshot({path:resolve(out,name+".png")});
const evidence={};
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL||"http://localhost:4188/",{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();
 await page.getByRole("banner").getByRole("button",{name:"+ Blank",exact:true}).click();
 await page.getByText("Nodes: 1 · Segs: 0",{exact:true}).waitFor();
 await page.getByText("EI mechanism coverage · prototype",{exact:true}).click();
 const coverage=page.getByRole("region",{name:"EI mechanism coverage"});await coverage.getByText(/No overall EI compliance or safety PASS/).waitFor();await coverage.getByText("Mechanic"+"al excitation",{exact:true}).waitFor();await coverage.getByText("Integrated fatigue / mitigation",{exact:true}).waitFor();await shot("EI-mechanism-coverage-blank");evidence.mechanismCoverage=true;await page.getByText("EI mechanism coverage · prototype",{exact:true}).click();
 await page.getByRole("button",{name:"+ Route Here",exact:true}).click();
 await page.getByRole("button",{name:"X",exact:true}).click();
 await page.getByLabel("Quick length meters").fill("3.5");
 await page.getByRole("button",{name:"Add m",exact:true}).click();
 await page.getByText("Nodes: 2 · Segs: 1",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Select",exact:true}).click();
 await page.getByRole("button",{name:"Expand 3D",exact:true}).click();
 assert.equal(await page.getByText("Nodes: 2 · Segs: 1",{exact:true}).count(),0);
 await shot("adopt-pr7-expanded");
 await page.getByRole("button",{name:"Restore Panels",exact:true}).click();
 await page.getByText("Nodes: 2 · Segs: 1",{exact:true}).waitFor();
 const download=page.waitForEvent("download");
 await page.getByRole("button",{name:/^Save/}).click();
 const exported=await download, bytes=await readFile(await exported.path());
 const project=JSON.parse(bytes.toString("utf8"));const net=project.engineering.pipingNetwork;
 const a=net.nodes[0].positionM,b=net.nodes[1].positionM;
 assert(Math.abs(Math.hypot(...a.map((x,i)=>b[i]-x))-3.5)<1e-10);
 evidence.authoredLengthM=3.5;
 await page.getByRole("button",{name:"Saved",exact:true}).waitFor();
 // Prove re-open changes a different visible active model, not just that the input was clicked.
 await page.getByRole("banner").getByRole("button",{name:"+ Blank",exact:true}).click();
 await page.getByText("Nodes: 1 · Segs: 0",{exact:true}).waitFor();
 const secondSave=page.waitForEvent("download");
 await page.getByRole("button",{name:/^Save/}).click();await secondSave;
 await page.getByRole("button",{name:"Saved",exact:true}).waitFor();
 await page.locator('input[type=file][accept*=".g3d"]').setInputFiles({name:"reopen.g3d.json",mimeType:"application/json",buffer:bytes});
 await page.getByRole("status",{name:"Studio status"}).filter({hasText:/Opened .*results require rerun/}).waitFor();
 await page.getByText("Nodes: 2 · Segs: 1",{exact:true}).waitFor();
 evidence.projectReopened=true;
 await shot("adopt-reopened");
 await page.getByRole("button",{name:/^B31\.3 Stress/}).first().click();
 const dialog=page.getByRole("dialog",{name:/V1.3 Nonlinear 3D Pipe Stress/});
 await dialog.waitFor();
 const text=["#$ VERSION","14.0","#$ CONTROL","1","#$ ELEMENTS","10 11 1000 0 0 114.3",...Array(14).fill("0"),"#$ RESTRANT","10 1 0 0 0 11","#$ UNITS","SI"].join("\n");
 await dialog.locator('input[type=file][accept*=".cii"]').setInputFiles({name:"synthetic-v14.cii",mimeType:"text/plain",buffer:Buffer.from(text)});
 await dialog.getByRole("region",{name:"Neutral CII source review"}).waitFor();
 assert(await dialog.getByRole("button",{name:/Verify Full Nonlinear System/}).isDisabled());
 await shot("adopt-cii-source-hold");evidence.neutralReviewHold=true;
 await dialog.getByRole("button",{name:"Close",exact:true}).click();
 await page.getByRole("button",{name:/^3D Tee/}).first().click();
 const tee=page.getByRole("dialog",{name:/Vertical 2 3D Pipe-Tee/});
 await tee.waitFor();
 await tee.getByRole("button",{name:"Pressure + Band Modes (V2.1)",exact:true}).click();
 await tee.getByRole("button",{name:"Solve 3D MITC4 Pressure + IIW Hot-Spots"}).click();
 await tee.getByText(/360° Weld-Toe IIW Hot-Spot/).waitFor({timeout:120000});
 assert(workers.some(w=>w.includes("multiPhysicsWorker")),workers);
 await shot("adopt-offthread-tee");evidence.offthreadTee=true;
 // Equal tee is geometry-only until fresh independent numerical qualification.
 await tee.getByLabel("Branch OD (mm)",{exact:true}).fill("508");
 await tee.getByLabel("Branch t (mm)",{exact:true}).fill("9.53");
 await tee.getByText(/Extended tee: geometry-only preview/).waitFor();
 assert(await tee.getByRole("button",{name:"Solve 3D MITC4 Pressure + IIW Hot-Spots"}).isDisabled());
 assert(await tee.getByRole("button",{name:/Extract Shifted AIV Shell Modes/}).isDisabled());
 assert.equal(await tee.getByText(/360° Weld-Toe IIW Hot-Spot/).count(),0);
 await tee.getByRole("button",{name:"Preview 3D Mesh",exact:true}).click();
 await tee.getByRole("status").filter({hasText:/nodes · .* quads · geometry only/}).waitFor();
 evidence.equalTeePreview=await tee.getByRole("status").filter({hasText:/nodes · .* quads · geometry only/}).innerText();
 await shot("adopt-equal-tee-geometry-hold");
 // Dynamic envelope handoff must never fabricate a target structural model.
 await tee.getByRole("button",{name:"Close",exact:true}).click();
 const saveDoc=async()=>{const ev=page.waitForEvent("download");await page.getByRole("button",{name:/^Save/}).click();const d=await ev;const data=JSON.parse((await readFile(await d.path())).toString("utf8"));await page.getByRole("button",{name:"Saved",exact:true}).waitFor();return data;};
 const beforeDynamic=await saveDoc();
 const dynamicReceipts=[];
 for(const [kind,ribbon,dialogLabel,verify,indicator] of [
  ["acoustic",/^Acoustic Net/,/Branched 3D Acoustic Network Solver/,/Verify Full Network in Rust WASM/,/Global Admittance Solution.*Rust WASM/],
  ["surge",/^Surge Net/,/Branched 3D Liquid Surge Network MOC/,/Verify Full Network in Rust WASM/,/Courant-1 Sync MOC.*Rust WASM/]]){
  await page.getByRole("button",{name:ribbon}).first().click();
  const modal=page.getByRole("dialog",{name:dialogLabel});await modal.waitFor();
  await modal.getByText(/Structural transfer HOLD/).waitFor();
  await modal.getByRole("button",{name:verify}).click();
  await modal.getByText(indicator).waitFor({timeout:120000});
  const ev=page.waitForEvent("download");await modal.getByRole("button",{name:"Export screening envelope receipt"}).click();const downloaded=await ev;
  const receipt=JSON.parse((await readFile(await downloaded.path())).toString("utf8"));
  assert.equal(receipt.disposition,"HOLD_STRUCTURAL_TRANSFER");assert.equal(receipt.kind,kind);assert.equal(receipt.runtime,"Rust WASM");
  await modal.getByRole("button",{name:"Stage source inputs (no structural loads)"}).click();
  await shot(`dynamic-${kind}-hold`);dynamicReceipts.push(receipt);
  await modal.getByRole("button",{name:"Close",exact:true}).click();
 }
 const afterDynamic=await saveDoc();
 assert.deepEqual(afterDynamic.engineering.pipeStressSpec,beforeDynamic.engineering.pipeStressSpec);
 assert.deepEqual(afterDynamic.engineering.acousticNetwork,dynamicReceipts[0].input);
 assert.deepEqual(afterDynamic.engineering.surgeNetwork,dynamicReceipts[1].input);
 assert.deepEqual(afterDynamic.engineering.couplingLinks,beforeDynamic.engineering.couplingLinks);
 evidence.dynamicEnvelopeGuard={unchangedStructuralModel:true,unchangedCouplingLinks:true,receipts:dynamicReceipts.map(r=>({kind:r.kind,disposition:r.disposition,runtime:r.runtime}))};
 await writeFile(resolve(out,"dynamic-envelope-receipts.json"),JSON.stringify(dynamicReceipts,null,2));
 // Author an actual physical parametric elbow through the CFD UI and inspect its downloaded deck.
 await page.getByRole("button",{name:/OpenFOAM \(V3\)|Live CFD \(V3\)/}).first().click();const foam=page.getByRole("dialog",{name:/Vertical 3 Live WSL2 OpenFOAM CFD Daemon/});await foam.waitFor();
 await foam.getByLabel("Case name",{exact:true}).fill("bodyfit_elbow_UI");await foam.getByLabel("Domain Topology",{exact:true}).selectOption("internal_pipe_bend");
 await foam.getByLabel("Elbow mesh method",{exact:true}).selectOption("body_fitted_elbow");
 for(const [label,val] of [["Pipe ID (mm)","40"],["Bend R/D","1.5"],["Section cells","12"],["Radial cells","6"],["Total axial divisions","76"],["Inlet Ux (m/s)","0.05"],["FVM kinematic viscosity","0.00001"],["FVM fluid density","1000"],["Maximum FVM iterations","1600"]])await foam.getByLabel(label,{exact:true}).fill(val);
 await foam.getByLabel("OpenFOAM Solver",{exact:true}).selectOption("simpleFoam");await foam.getByLabel("Turbulence Model",{exact:true}).selectOption("laminar");
 const ev=page.waitForEvent("download");await foam.getByRole("button",{name:".tar",exact:true}).click();const tar=await ev,tarPath=await tar.path();const contents=execFileSync("tar",["-tf",tarPath],{encoding:"utf8"});
 assert(!contents.includes("snappyHexMeshDict"));assert(contents.includes("bodyFitReceipt.json"));const member=contents.split("\n").find(x=>x.endsWith("bodyFitReceipt.json"));const body=JSON.parse(execFileSync("tar",["-xOf",tarPath,member],{encoding:"utf8"}));
 assert.equal(body.cells,32832);assert.equal(body.method,"PARAMETRIC_ELBOW_STRUCTURED_OGRID_CANDIDATE");const block=contents.split("\n").find(x=>x.endsWith("blockMeshDict"));assert(execFileSync("tar",["-xOf",tarPath,block],{encoding:"utf8"}).includes("arc "));
 evidence.bodyfitUiExport={cells:body.cells,analyticalVolumeM3:body.analyticalVolumeM3,method:body.method,snappyAbsent:true};await shot("bodyfit-elbow-user-authored-export");await writeFile(resolve(out,"bodyfit-elbow-UI.tar"),await readFile(tarPath));await foam.getByRole("button",{name:"Close",exact:true}).click();

 // Actual opt-in pressure PSD control: explicit reviewed inputs, receipt and stale state.
 await page.getByRole("button",{name:/^AIV PSD/}).first().click();
 const aiv=page.getByRole("dialog",{name:/M4 Thin-Shell/});await aiv.waitFor();
 await aiv.getByLabel("Header OD (mm)",{exact:true}).fill("505");
 await aiv.getByLabel("Wall t (mm)",{exact:true}).fill("5");
 const uniform=aiv.getByRole("region",{name:"Uniform cylinder pressure PSD control"});
 for(const [label,value] of [["E (Pa)","200000000000"],["Poisson ratio","0.3"],["Metal density (kg/m³)","7850"],["Damping ratio","0.02"],["Band lower (Hz)","100"],["Band upper (Hz)","5000"],["Uniform one-sided PSD (Pa²/Hz)","400"],["Reviewed pressure PSD source ID","synthetic rectangular control"]])await uniform.getByLabel(label,{exact:true}).fill(value);
 await uniform.getByRole("button",{name:"Compute reviewed pressure PSD"}).click();
 await uniform.getByText("COMPUTED_NOT_QUALIFIED",{exact:true}).waitFor();
 const psdEv=page.waitForEvent("download");await uniform.getByRole("link",{name:"Download source/result receipt"}).click();const psdDownload=await psdEv;
 const psdReceipt=JSON.parse(await readFile(await psdDownload.path(),"utf8"));
 assert(Math.abs(psdReceipt.hoopStressRmsMpa/0.362603852-1)<0.001);assert.equal(psdReceipt.pressureRmsPa,1400);
 evidence.uniformCylinderPsd=psdReceipt;await shot("uniform-cylinder-pressure-psd");
 await uniform.getByLabel("Uniform one-sided PSD (Pa²/Hz)",{exact:true}).fill("500");
 await uniform.getByText(/Result stale/).waitFor();await aiv.getByRole("button",{name:"Close",exact:true}).click();

 await page.getByRole("button",{name:/^SBC \/ TW/}).first().click();
 const appModal=page.getByRole("dialog",{name:/M1 SBC Harmonic/});await appModal.waitFor();
 const appendage=appModal.getByRole("region",{name:"Uniform local appendage FE"});
 for(const [label,value] of [["Reviewed appendage source","Synthetic closed-form uniform cantilever"],["Unsupported length (m)","0.6"],["Uniform OD (mm)","30"],["Bore ID (mm; 0 = solid)","10"],["Young modulus (Pa)","193000000000"],["Metal density (kg/m³)","8000"],["Contained fluid density (kg/m³)","1000"],["External fluid density (kg/m³)","1000"],["Reviewed external added mass coefficient","1"],["Tip mass (kg)","2"],["Signed uniform force (N/m)","100"],["Mesh elements","16"]])await appendage.getByLabel(label,{exact:true}).fill(value);
 await appendage.getByRole("button",{name:"Solve reviewed appendage FE"}).click();await appendage.getByText("COMPUTED_NOT_QUALIFIED",{exact:true}).waitFor();
 const appEv=page.waitForEvent("download");await appendage.getByRole("link",{name:"Download appendage FE receipt"}).click();const appDownload=await appEv;
 const appReceipt=JSON.parse(await readFile(await appDownload.path(),"utf8"));
 assert(Math.abs(appReceipt.wetFrequencyHz/30.70068899274014-1)<0.001);assert(Math.abs(appReceipt.signedRootMomentNm-18)<1e-5);
 evidence.appendageFe=appReceipt;await shot("local-appendage-wet-fe");
 await appendage.getByRole("button",{name:"Load synthetic uniform benchmark"}).click();await appendage.getByRole("button",{name:"Solve reviewed appendage FE"}).click();await appendage.getByText("COMPUTED_NOT_QUALIFIED",{exact:true}).waitFor();
 await appendage.getByLabel("Signed uniform force (N/m)",{exact:true}).fill("-100");await appendage.getByText(/Result stale/).waitFor();

 await appModal.getByRole("button",{name:"Signed fatigue history",exact:true}).click();
 const fatigue=appModal.getByRole("region",{name:"Reviewed signed fatigue history"});
 await fatigue.getByRole("button",{name:"Load hand-check fatigue benchmark"}).click();
 await fatigue.getByRole("button",{name:"Count cycles and calculate damage"}).click();await fatigue.getByRole("alert").waitFor();
 await fatigue.getByRole("checkbox",{name:/Reviewed: same hotspot/}).check();
 await fatigue.getByRole("button",{name:"Count cycles and calculate damage"}).click();await fatigue.getByText("COMPUTED_NOT_QUALIFIED",{exact:true}).waitFor();
 const fatigueEv=page.waitForEvent("download");await fatigue.getByRole("link",{name:"Download fatigue receipt"}).click();const fatigueDownload=await fatigueEv;
 const fatigueReceipt=JSON.parse(await readFile(await fatigueDownload.path(),"utf8"));
 assert(Math.abs(fatigueReceipt.totalDamage-0.0002064)<1e-12);assert.equal(fatigueReceipt.blockResults[0].cycles,20);assert.equal(fatigueReceipt.blockResults[1].cycles,10);
 evidence.reviewableFatigue=fatigueReceipt;await shot("reviewed-signed-fatigue-history");
 await fatigue.getByLabel("Repetitions 1",{exact:true}).fill("11");await fatigue.getByText(/Result stale/).waitFor();
 await appModal.getByRole("button",{name:"Close",exact:true}).click();

 await page.getByRole("button",{name:"Surge / TMM",exact:true}).click();
 const fluid=page.getByRole("dialog",{name:/M3 Pulsation/});await fluid.waitFor();
 await fluid.getByRole("button",{name:"Slug / phase source",exact:true}).click();
 const plug=fluid.getByRole("region",{name:"Prescribed elbow plug momentum"});
 await plug.getByRole("button",{name:"Load synthetic plug benchmark"}).click();
 await plug.getByRole("button",{name:"Compute plug momentum history"}).click();
 await plug.getByText("HOLD_TOTAL_FORCE_AND_STRUCTURAL_TRANSFER",{exact:true}).waitFor();
 const plugEv=page.waitForEvent("download");await plug.getByRole("link",{name:"Download plug source receipt"}).click();const plugDownload=await plugEv;
 const plugReceipt=JSON.parse(await readFile(await plugDownload.path(),"utf8"));
 assert(Math.abs(Math.max(...plugReceipt.samples.map(s=>s.momentumForceN[0]))-1000*Math.PI*.05**2*4)<1e-8);
 evidence.elbowPlugMomentum=plugReceipt;await shot("prescribed-plug-momentum-source");
 await plug.getByLabel("Plug length (m)",{exact:true}).fill("0.5");await plug.getByText(/Result stale/).waitFor();
 await fluid.getByRole("button",{name:"Close",exact:true}).click();
 evidence.workers=workers;assert.equal(errors.length,0,errors);
}catch(err){
 evidence.error=String(err);evidence.visibleText=(await page.locator("body").innerText()).slice(-30000);await shot("adopt-held");throw err;
}finally{
 evidence.pageErrors=errors;
 await writeFile(resolve(out,"adoption-browser.json"),JSON.stringify(evidence,null,2));
 await browser.close();
}
