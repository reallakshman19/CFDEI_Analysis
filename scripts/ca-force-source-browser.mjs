import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
const root=resolve(process.argv[2]),out=resolve("force-source-browser-evidence");await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});page.setDefaultTimeout(60000);
const errors=[];page.on("pageerror",e=>errors.push(String(e)));
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL||"http://127.0.0.1:4188/",{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();
 await page.getByRole("button",{name:"Surge / TMM",exact:true}).click();const fluid=page.getByRole("dialog",{name:/M3 Pulsation/});await fluid.waitFor();
 await fluid.getByRole("button",{name:"FIT force spectrum",exact:true}).click();
 const p=fluid.getByRole("region",{name:"Reviewed synchronous force spectrum"});
 for(const [caseDir,prefix,csvName] of [[resolve(root,"startup_couette_48"),"actual","reviewed_force_history_N.csv"],[resolve(process.argv[3],"transient_bodyfit_rans"),"actual-3d-urans","wall_force_history_N.csv"]]){
 const expected=JSON.parse(await readFile(resolve(caseDir,"force_spectrum_receipt.json"),"utf8")),s=expected.source;
 await p.getByLabel("Import reviewed signed force CSV",{exact:true}).setInputFiles(resolve(caseDir,csvName));
 const csv=await readFile(resolve(caseDir,csvName),"utf8");
 await page.waitForFunction(want=>document.querySelector('textarea[aria-label="Signed XYZ force CSV"]')?.value.trim().replace(/\r/g,"")===want.trim().replace(/\r/g,""),csv);
 for(const [label,val] of [["Force source ID / version",s.sourceId],["Reviewed coordinate frame",s.frameId],["Exact source point / patch ID",s.pointOrPatchId],
  ["Segment samples (power of 2)",String(s.segmentSamples)],["Overlap samples (0 or half)",String(s.overlapSamples)]])await p.getByLabel(label,{exact:true}).fill(val);
 await p.getByRole("checkbox",{name:/Reviewed full, synchronized record/}).check();
 await p.getByRole("button",{name:"Compute reviewed force spectrum"}).click();await p.getByText("HOLD_STRUCTURAL_TRANSFER",{exact:true}).waitFor();
 const ev=page.waitForEvent("download");await p.getByRole("link",{name:"Download force spectrum receipt"}).click();const d=await ev;
 const receipt=JSON.parse(await readFile(await d.path(),"utf8"));
 // Exact raw source identity; numerical parity across Node and Chromium trig implementations
 // uses per-channel spectral scale (not a dominant global scale that could hide a component).
 assert.deepEqual(receipt.source,expected.source);assert.equal(receipt.method,expected.method);assert.equal(receipt.status,expected.status);
 assert.equal(receipt.segmentCount,expected.segmentCount);assert.equal(receipt.sampleRateHz,expected.sampleRateHz);assert.equal(receipt.frequencyResolutionHz,expected.frequencyResolutionHz);assert.equal(receipt.bins.length,expected.bins.length);
 const fields=["autoN2Hz","crossRealN2Hz","crossImagN2Hz"],peak=Object.fromEntries(fields.map(k=>[k,[0,1,2].map(j=>Math.max(...expected.bins.map(b=>Math.abs(b[k][j]))))]));
 let worstScaledError=0;for(let i=0;i<expected.bins.length;i++){const a=receipt.bins[i],b=expected.bins[i];assert.equal(a.frequencyHz,b.frequencyHz);assert.deepEqual(a.coherence,b.coherence);
 for(const k of fields)for(let j=0;j<3;j++){const scale=Math.max(1e-40,peak[k][j]);const e=Math.abs(a[k][j]-b[k][j]);worstScaledError=Math.max(worstScaledError,e/scale);assert(e<=1e-10*scale+1e-40);}}
 for(let i=0;i<3;i++)assert(Math.abs(receipt.integratedAutoPsdN2[i]-expected.integratedAutoPsdN2[i])<=1e-10*Math.abs(expected.integratedAutoPsdN2[i])+1e-40);
 assert(receipt.relativeParsevalError<1e-9);assert.equal(errors.length,0);
 await page.screenshot({path:resolve(out,prefix+"-v2512-source-spectrum.png")});await writeFile(resolve(out,prefix+"-source-ui-receipt.json"),JSON.stringify({receipt,worstScaledError,pageErrors:errors},null,2));
 }
 await fluid.getByRole("button",{name:"Cavitation / flash",exact:true}).click();
 const pressure=fluid.getByRole("region",{name:"Reviewed absolute pressure vapor map"});
 await pressure.getByLabel("Import pressure field JSON",{exact:true}).setInputFiles(resolve(root,"actual-pressure-source.json"));
 await pressure.getByRole("checkbox",{name:/Reviewed full pressure field/}).check();
 await pressure.getByRole("button",{name:"Map pressure vapor margin"}).click();await pressure.getByText("HOLD_PHASE_CHANGE_MODEL",{exact:true}).waitFor();
 const pe=page.waitForEvent("download");await pressure.getByRole("link",{name:"Download pressure vapor receipt"}).click();const pp=JSON.parse(await readFile(await (await pe).path(),"utf8"));
 const ref=JSON.parse(await readFile(resolve(root,"actual-pressure-reference.json"),"utf8"));
 for(const [label,k] of [["BELOW","below"],["UNCERTAIN","uncertain"],["ABOVE","above"]])assert.equal(pp.cells.filter(c=>c.class===label).length,ref[k]);
 assert(Math.abs(pp.minAbsolutePa-ref.minimumPa)<1e-8);assert.equal(errors.length,0);
 await page.screenshot({path:resolve(out,"real-v2512-pressure-vapor-map.png")});await writeFile(resolve(out,"actual-pressure-ui-receipt.json"),JSON.stringify({receipt:pp,independent:ref,pageErrors:errors},null,2));

 await fluid.getByRole("button",{name:"Surface traction",exact:true}).click();
 const traction=fluid.getByRole("region",{name:"Reviewed distributed surface traction"});
 await traction.getByRole("button",{name:"Load offset-face hand benchmark"}).click();
 await traction.getByRole("checkbox",{name:/Reviewed complete patch/}).check();
 await traction.getByRole("button",{name:"Transfer reviewed surface traction"}).click();
 await traction.getByText("HOLD_STRUCTURAL_SOLVE_AND_FATIGUE",{exact:true}).waitFor();
 let dl=page.waitForEvent("download");await traction.getByRole("button",{name:"Download surface traction receipt"}).click();
 const hand=JSON.parse(await readFile(await(await dl).path(),"utf8"));
 assert.deepEqual(hand.targetForceN,[2,-4,10]);assert(hand.targetMomentNm.every((v,i)=>Math.abs(v-[5,-10,-5][i])<1e-12));assert(hand.virtualWorkResidualRelative<1e-12);
 await writeFile(resolve(out,"surface-traction-offset-hand-ui.json"),JSON.stringify(hand,null,2));
 for(const basis of ["pressure","total"]){
  const file=resolve(process.argv[3],"transient_bodyfit_rans","surface-traction-"+basis+"-source.json"),expected=JSON.parse(await readFile(resolve(process.argv[3],"transient_bodyfit_rans","surface-traction-"+basis+"-receipt.json"),"utf8"));
  const raw=await readFile(file,"utf8");
  await traction.getByLabel("Import reviewed surface traction JSON",{exact:true}).setInputFiles(file);
  await page.waitForFunction(want=>document.querySelector('textarea[aria-label="Surface traction source JSON"]')?.value===want,raw);
  await traction.getByRole("checkbox",{name:/Reviewed complete patch/}).check();await traction.getByRole("button",{name:"Transfer reviewed surface traction"}).click();
  await traction.getByText("HOLD_STRUCTURAL_SOLVE_AND_FATIGUE",{exact:true}).waitFor();
  dl=page.waitForEvent("download");await traction.getByRole("button",{name:"Download surface traction receipt"}).click();const receipt=JSON.parse(await readFile(await(await dl).path(),"utf8"));
  assert.deepEqual(receipt.source,expected.source);assert.equal(receipt.nodalLoads.length,expected.nodalLoads.length);
  let maxError=0;for(let i=0;i<receipt.nodalLoads.length;i++){const a=receipt.nodalLoads[i],b=expected.nodalLoads[i];assert.equal(a.id,b.id);assert.deepEqual(a.positionM,b.positionM);
   for(const k of ["forceN","coupleNm"])for(let j=0;j<3;j++){const e=Math.abs(a[k][j]-b[k][j]);maxError=Math.max(maxError,e);assert(e<1e-12+1e-10*Math.abs(b[k][j]));}}
  assert(receipt.referenceForceErrorPct<1&&receipt.referenceMomentErrorPct<1&&receipt.virtualWorkResidualRelative<1e-10);
  await page.screenshot({path:resolve(out,"actual-3d-"+basis+"-surface-transfer.png")});
  await writeFile(resolve(out,"actual-3d-"+basis+"-surface-transfer.json"),JSON.stringify({receipt,maxError,pageErrors:errors}));
 }

 const mapped=resolve(process.argv[4],"bodyfit_elbow_8_total"),sourceFile=resolve(mapped,"source.json"),settingsFile=resolve(mapped,"settings.json");
 await traction.getByLabel("Import reviewed surface traction JSON",{exact:true}).setInputFiles(sourceFile);
 const srcRaw=await readFile(sourceFile,"utf8");
 await page.waitForFunction(want=>document.querySelector('textarea[aria-label="Surface traction source JSON"]')?.value===want,srcRaw);
 await traction.getByRole("checkbox",{name:/Reviewed complete patch/}).check();await traction.getByRole("button",{name:"Transfer reviewed surface traction"}).click();await traction.getByText("HOLD_STRUCTURAL_SOLVE_AND_FATIGUE",{exact:true}).waitFor();
 const shell=traction.getByRole("region",{name:"Reviewed mapped shell solve"});
 await shell.getByLabel("Import mapped shell settings JSON",{exact:true}).setInputFiles(settingsFile);
 const setRaw=await readFile(settingsFile,"utf8");await page.waitForFunction(want=>document.querySelector('textarea[aria-label="Mapped shell settings JSON"]')?.value===want,setRaw);
 await shell.getByRole("checkbox",{name:/Reviewed physical midsurface/}).check();await shell.getByRole("button",{name:"Solve reviewed mapped shell"}).click();
 await shell.getByText("HOLD_WELD_STRESS_AND_FATIGUE",{exact:true}).waitFor({timeout:110000});
 dl=page.waitForEvent("download");await shell.getByRole("button",{name:"Download mapped shell response"}).click();const actual=JSON.parse(await readFile(await(await dl).path(),"utf8"));
 const native=(await readFile(resolve(mapped,"native.csv"),"utf8")).trim().split(/\r?\n/).slice(1).map(l=>l.split(",").map(Number));
 assert.equal(actual.nodeIds.length,native.length);
 const nativeRef=native.flatMap(v=>v.slice(1,4)),rms=Math.sqrt(nativeRef.reduce((s,v,i)=>s+(v-actual.displacementM[i])**2,0)/nativeRef.reduce((s,v)=>s+v*v,0));
 assert(rms<1e-4,"Native/browser mapped-shell displacement parity "+rms);assert.equal(errors.length,0);
 await page.screenshot({path:resolve(out,"actual-mapped-shell-response.png")});await writeFile(resolve(out,"actual-mapped-shell-response.json"),JSON.stringify({actual,nativeRmsRelative:rms,pageErrors:errors}));


 await shell.getByLabel("Structural shell refinement",{exact:true}).selectOption("2");
 await shell.getByText("Result stale: structural settings changed.",{exact:true}).waitFor();
 await shell.getByRole("checkbox",{name:/Reviewed physical midsurface/}).check();await shell.getByRole("button",{name:"Solve reviewed mapped shell"}).click();
 await shell.getByText("HOLD_WELD_STRESS_AND_FATIGUE",{exact:true}).waitFor({timeout:110000});
 dl=page.waitForEvent("download");await shell.getByRole("button",{name:"Download mapped shell response"}).click();const refined=JSON.parse(await readFile(await(await dl).path(),"utf8"));
 const nativeRefined=(await readFile(resolve(process.argv[4],"bodyfit_elbow_8_total_refined","native.csv"),"utf8")).trim().split(/\r?\n/).slice(1).map(l=>l.split(",").map(Number));
 assert.equal(refined.nodeIds.length,nativeRefined.length);assert.equal(refined.settings.refinementLevels,2);assert.equal(refined.convergence.length,3);assert.deepEqual(refined.nodeIds.slice(0,actual.nodeIds.length),actual.nodeIds);
 const ref2=nativeRefined.flatMap(v=>v.slice(1,4)),rms2=Math.sqrt(ref2.reduce((s,v,i)=>s+(v-refined.displacementM[i])**2,0)/ref2.reduce((s,v)=>s+v*v,0));
 assert(rms2<1e-4,"Refined mapped shell native/browser deviation "+rms2);
 await page.screenshot({path:resolve(out,"actual-refined-mapped-shell-response.png")});await writeFile(resolve(out,"actual-refined-mapped-shell-response.json"),JSON.stringify({refined,nativeRmsRelative:rms2,pageErrors:errors}));
 await fluid.getByRole("button",{name:"Weld gauge",exact:true}).click();
 const weld=fluid.getByRole("region",{name:"Signed local weld gauge extrapolation"});
 await weld.getByRole("button",{name:"Load signed hand benchmark"}).click();await weld.getByRole("checkbox",{name:/Reviewed physical toe/}).check();
 await weld.getByRole("button",{name:"Extrapolate signed weld gauge"}).click();await weld.getByText("HOLD_WELD_FATIGUE_QUALIFICATION",{exact:true}).waitFor();
 dl=page.waitForEvent("download");await weld.getByRole("link",{name:"Download signed weld gauge receipt"}).click();const wh=JSON.parse(await readFile(await(await dl).path(),"utf8"));assert(Math.abs(wh.signedToePa+1e8)<1e-6);
 const weldFile=resolve(process.argv[5],"actual-signed-weld-gauge-source.json"),weldExpected=JSON.parse(await readFile(resolve(process.argv[5],"actual-signed-weld-gauge-reference.json"),"utf8"));
 await weld.getByLabel("Import signed weld gauge JSON",{exact:true}).setInputFiles(weldFile);const wr=await readFile(weldFile,"utf8");
 await page.waitForFunction(want=>document.querySelector('textarea[aria-label="Signed weld gauge source JSON"]')?.value===want,wr);
 await weld.getByRole("checkbox",{name:/Reviewed physical toe/}).check();await weld.getByRole("button",{name:"Extrapolate signed weld gauge"}).click();await weld.getByText("HOLD_WELD_FATIGUE_QUALIFICATION",{exact:true}).waitFor();
 dl=page.waitForEvent("download");await weld.getByRole("link",{name:"Download signed weld gauge receipt"}).click();const wa=JSON.parse(await readFile(await(await dl).path(),"utf8"));
 assert.deepEqual(wa.source,weldExpected.source);assert(Math.abs(wa.signedToePa-weldExpected.signedToePa)<1e-6);
 await page.screenshot({path:resolve(out,"actual-solid-weld-gauge.png")});await writeFile(resolve(out,"actual-solid-weld-gauge.json"),JSON.stringify(wa));
 assert.equal(errors.length,0);

}finally{await browser.close();}
