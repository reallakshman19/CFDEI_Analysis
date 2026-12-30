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
 assert.equal(errors.length,0);

}finally{await browser.close();}
