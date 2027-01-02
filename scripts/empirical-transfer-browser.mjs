import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
const out=resolve(process.env.EVIDENCE_DIR??"empirical-transfer-evidence");
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),checks=[],errors=[];
page.on("pageerror",e=>errors.push(String(e)));
const b=(name)=>page.getByRole("button",{name,exact:typeof name==="string"}).first(),inp=(name)=>page.getByLabel(name,{exact:true}).first(),tid=id=>page.getByTestId(id).first();
const click=async name=>b(name).click(),tclick=id=>tid(id).click();
const shot=n=>page.screenshot({path:resolve(out,n+".png")});
const check=(name,actual,expected)=>{assert.deepEqual(actual,expected,name);checks.push({name,actual,expected,pass:true});};
const write=async(id,value)=>{const f=tid(id);await f.fill(String(value));await f.press("Enter");};
const save=async name=>{const [d]=await Promise.all([page.waitForEvent("download"),b(/^Save/).click()]);const file=resolve(out,name+".g3d.json");await d.saveAs(file);return JSON.parse(await readFile(file,"utf8"));};
const exp=async name=>{await click("Project");const [d]=await Promise.all([page.waitForEvent("download"),click("Export network JSON")]);const file=resolve(out,name+".json");await d.saveAs(file);return JSON.parse(await readFile(file,"utf8"));};
const back=async()=>{if(await b("3D Piping").isVisible())await click("3D Piping");await click("Project");};
const templates=async method=>{await click("EI templates");await tclick("emp-nav-"+method);};
const length=(net,id)=>{const s=net.segments.find(x=>x.id===id),a=net.nodes.find(n=>n.id===s.startNodeId),b=net.nodes.find(n=>n.id===s.endNodeId);return Math.hypot(...b.positionM.map((v,j)=>v-a.positionM[j]));};
try{
 await page.goto(process.env.APP_URL??"http://127.0.0.1:4194/");await click("3D Piping");await inp("Pipe section").waitFor();await inp("Pipe section").selectOption("8/40");await inp("Signed length · m").fill("4");await b(/^Add span/).click();
 const original=await exp("before"),seg=original.segments[0];
 await templates("fit");await tclick("link-model-btn");await tid("push-3d-btn").waitFor();await tclick("push-3d-btn");await page.getByText(/No geometry change/).first().waitFor();await shot("fit-no-op");
 await back();check("FIT no-op exact network",await exp("noop"),original);
 await templates("fit");await tclick("subtab-2d");await write("geometry-span_m",5);await tclick("push-3d-btn");await page.getByText(/Updated geometry only/).first().waitFor();await back();
 const edited=await exp("edited");check("actual 2D → 3D length update",length(edited,seg.id),5);check("unchanged service and segment identity",edited.segments,original.segments);
 // Check stale link before any refresh.
 await templates("fit");await page.getByText(/3D model changed. Re-sync/).first().waitFor();await tclick("push-3d-btn");await page.getByText(/3D model changed. Re-sync/).first().waitFor();await shot("stale-held");await back();check("stale push preserves committed network",await exp("stale-held"),edited);
 await click("Undo");const undone=await exp("undo");check("undo restores original network",undone,original);await click("Redo");check("redo restores changed network",await exp("redo"),edited);
 // Blank valve/source-power input cannot create geometry.
 await templates("aiv_t27");await tclick("start-blank-btn");await inp("Insertion node").selectOption(seg.endNodeId);await tclick("insert-3d-btn");await page.getByText(/does not define a complete editable/).first().waitFor();await shot("blank-aiv-held");await back();check("blank AIV did not insert",await exp("blank-aiv-held"),edited);
 // FIP proper attachment at a named endpoint; two same-host siblings make host-only linking ambiguous.
 await templates("fip_t26");await tclick("subtab-2d");await write("geometry-main_id_m",(seg.outerDiameterMm-2*seg.wallThicknessMm)/1000);await write("geometry-diameter_m",.05);await write("geometry-length_m",.3);
 await inp("Insertion node").selectOption(seg.endNodeId);await tclick("insert-3d-btn");await page.getByText(/Inserted deadLeg at/).first().waitFor();await back();const f1=await exp("fip-first");
 check("FIP no generic pipe inserted",f1.segments,edited.segments);assert.deepEqual(f1.nodes.find(n=>n.id===seg.endNodeId).deadLeg,{geometryAuthority:"EXPLICIT_ATTACHMENT",lengthM:.3,branchIdMm:50,chamferedEntrance:false,hostSegmentId:seg.id});checks.push({name:"FIP attachment correct source dimensions and host",pass:true});
 await templates("fip_t26");await tclick("subtab-2d");await write("geometry-diameter_m",.08);await write("geometry-length_m",.65);await inp("Insertion node").selectOption(seg.startNodeId);await tclick("insert-3d-btn");await page.getByText(/Inserted deadLeg at/).first().waitFor();
 await tclick("link-model-btn");await page.getByText(/Multiple attachments match this host/).first().waitFor();await shot("ambiguous-fip-held");await inp("Source attachment").selectOption(seg.startNodeId);await tclick("link-model-btn");await tid("push-3d-btn").waitFor();check("explicit B link reads 80mm ID",await tid("geometry-diameter_m").inputValue(),"0.08");await write("geometry-length_m",.70);await tclick("push-3d-btn");await page.getByText(/Updated bound deadLeg/).first().waitFor();await back();const f2=await exp("fip-two");check("second FIP still no generic pipe",f2.segments,edited.segments);assert.equal(f2.nodes.find(n=>n.id===seg.startNodeId).deadLeg.branchIdMm,80);assert.equal(f2.nodes.find(n=>n.id===seg.startNodeId).deadLeg.lengthM,.70);assert.equal(f2.nodes.find(n=>n.id===seg.endNodeId).deadLeg.branchIdMm,50);assert.equal(f2.nodes.find(n=>n.id===seg.endNodeId).deadLeg.lengthM,.3);checks.push({name:"both attachment identities preserved",pass:true});
 // Explicit zero pressure/flow; user reviews inherited template inputs and may cancel.
 await templates("fit");await tclick("start-blank-btn");await tclick("subtab-2d");await write("geometry-span_m",3);await write("geometry-od_m",.2191);await write("geometry-wall_m",.00818);await write("geometry-route_z_m",0);await write("geometry-elev_y_m",0);
 await tclick("subtab-templates");await tid("input-phase").selectOption("liquid");await tid("input-flow_basis").selectOption("velocity");await write("input-velocity_m_s",0);await write("input-pressure_barg",0);await write("input-density_kg_m3",1000);await inp("Insertion node").selectOption(seg.endNodeId);await tclick("insert-3d-btn");await page.getByRole("region",{name:"Transfer review"}).waitFor();await shot("review-template");await tclick("cancel-transfer-btn");await back();check("cancel leaves network unchanged",await exp("cancel"),f2);
 await templates("fit");await inp("Insertion node").selectOption(seg.endNodeId);await tclick("insert-3d-btn");await page.getByRole("region",{name:"Transfer review"}).waitFor();await tclick("confirm-transfer-btn");await back();const f3=await exp("confirmed");const added=f3.segments.find(s=>!f2.segments.some(q=>q.id===s.id));check("explicit zero gauge pressure",added.operatingPressurePa,0);check("explicit zero velocity",added.fluidVelocityMs,0);check("review history persisted",added.sectionHistory.length>0,true);
 await click("ISO Draw");await page.locator("[data-iso3d-workbench]").waitFor();await shot("iso-retained");await back();check("ISO Draw geometry unchanged",await exp("iso-after"),f3);
 const saved=await save("proof");check("save exact authored network",saved.engineering.pipingNetwork,f3);
 check("persist selected FIP attachment ID",saved.metadata.empiricalState.attachmentIds.fip_t26,seg.startNodeId);
 await page.locator('input[type=file][accept*=".g3d"]').setInputFiles(resolve(out,"proof.g3d.json"));await page.getByText(/^Opened /).first().waitFor();await back();check("reopen exact authored network",await exp("reopened"),f3);
 await templates("fip_t26");await tclick("subtab-2d");await click("Refresh");check("reopen refresh reads same B attachment",await tid("geometry-length_m").inputValue(),"0.7");check("reopen selected attachment stable",await inp("Source attachment").inputValue(),seg.startNodeId);await shot("attachment-reopen");await back();await save("before-protected");
 // Synthetic source-bound copy of the saved project, never modify the original.
 const protectedDoc=structuredClone(saved);protectedDoc.engineering.pipingNetwork.segments[0].sourceBinding={componentId:"test-P",segmentId:"test-P:seg",startAnchorId:"test-A",endAnchorId:"test-B"};
 await writeFile(resolve(out,"protected-fixture.g3d.json"),JSON.stringify(protectedDoc));await page.locator('input[type=file][accept*=".g3d"]').setInputFiles(resolve(out,"protected-fixture.g3d.json"));await page.getByText(/^Opened /).first().waitFor();await back();const protectedBefore=await exp("protected-before");
 await templates("fit");if(await tid("push-3d-btn").isVisible())await tclick("link-model-btn");await inp("Source segment").selectOption(seg.id);await tclick("link-model-btn");await tclick("subtab-2d");await write("geometry-span_m",6);await tclick("push-3d-btn");await page.getByText(/source-bound model is protected/).first().waitFor();await shot("protected-update-held");await back();check("source-bound UI transfer unchanged",await exp("protected-after"),protectedBefore);
 check("no page errors",errors,[]);
}catch(e){checks.push({name:"browser failure",pass:false,error:String(e)});console.error(e);await shot("failure").catch(()=>{});}
finally{await writeFile(resolve(out,"results.json"),JSON.stringify({checks,errors,browser:browser.version()},null,2));await browser.close();if(checks.some(c=>!c.pass))process.exitCode=1;}
