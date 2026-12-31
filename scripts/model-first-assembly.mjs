import assert from "node:assert/strict";
export async function solveAssembly({page,click,choose,fill,shot,download,save,checks},net){
 await click("Analysis");await choose("Study type","assembly");
 await fill("Load & mass reference","Prescribed benchmark masses, kg including contents. Zero-pressure control");
 await page.getByRole("combobox",{name:"OCC load port"}).selectOption(net.nodes[6].id);await fill("OCC Fz · N",3500);
 for(const [i,m] of [46,17,12,80,12].entries())await fill("N-"+(i+2)+" Mass kg",m);
 await fill("N-5 CG Y mm",150);
 await click("Store assembly inputs");const model=await save("with-inputs");
 assert.equal(model.pipingNetwork.assemblyInputs.fz,"3500");
 await click("Analysis");await choose("Study type","assembly");
 const deck=JSON.parse(await download("Export assembly deck","deck.json"));
 assert.equal(deck.bodies.length,6);assert.equal(deck.deck.rigidBodies.length,7);
 assert.equal(deck.deck.elements.length,9);
 const confirm=page.getByRole("checkbox",{name:/I reviewed zero/});
 await confirm.check();await fill("OCC Fz · N",3501);assert.equal(await confirm.isChecked(),false);
 await fill("OCC Fz · N",3500);await confirm.check();await shot("assembly-review");await click("Solve assembly");
 await page.waitForFunction(()=>/Assembly response|Error:/.test(document.querySelector(".mf-panel").innerText),undefined,{timeout:60000});
 const msg=await page.locator(".mf-panel").innerText();
 if(!msg.includes("Assembly response"))throw Error(msg.slice(-510));
 const report=JSON.parse(await download("Export assembly results","response.json"));
 assert.deepEqual(report.deck,deck.deck);assert.deepEqual(report.deck,report.response.deck);
 const cases=report.response.result.caseResults;
 assert.deepEqual(cases.map(c=>c.caseId),["SUS","OPE","OCC"]);
 for(const c of cases){
   assert.equal(c.rigidBodyPortLoads.length,7);
   assert.ok(c.equilibrium.forceRelative<.01&&c.equilibrium.momentRelative<.01);
   await choose("Load case",c.caseId);await download("Export signed reactions","assembly-"+c.caseId+".csv");
 }
 await choose("Probe","2");await click(/^S3 · guide_gap/);
 assert.match(await page.getByTestId("signed-probe").innerText(),/on pipe · -/);
 await fill("Deformation scale",5);await click(/^S3 · guide_gap/);await shot("signed-guide");
 await click("On support");assert.doesNotMatch(await page.getByTestId("signed-probe").innerText(),/on support · -/);
 checks.push({assembly:cases.map(c=>[c.caseId,c.supportReactions[2].status,c.supportReactions[2].forceN])});
}
export async function refine(k,{page,click,choose,fill,download,shot}){
 for(const v of (k==="beam"?[0,1000]:[2])){
   await click("Analysis");await choose("Study type",k);await fill("Mesh levels",k==="beam"?"1,2,4":"16,24,32");
   if(k==="beam"){await fill("Contents · kg/m³",v);await fill("Lagging · kg/m",0);}
   else await fill("Internal · MPa",v);
   await click("Run three levels");
   await page.waitForFunction(()=>/Three levels returned|Error:/.test(document.querySelector(".mf-panel").innerText),undefined,{timeout:90000});
   const doc=JSON.parse(await download("Export study JSON",k+"-"+v+".json"));
   assert.ok(doc.comparisons.some(a=>a.review));await shot(k+"-"+v);
 }
}

// Integrated load path. Reopen the native UI-authored assembly in a fresh context.
export async function guideSweep({page,click,choose,fill,download,shot,checks},path){
 await click("Project");
 const [file]=await Promise.all([page.waitForEvent("filechooser"),click("Open project or UXML")]);
 await file.setFiles(path);await page.getByRole("button",{name:"Tree (9)",exact:true}).waitFor();
 await click("Analysis");await choose("Study type","assembly");
 const review=page.getByRole("checkbox",{name:/I reviewed zero/});
 assert.equal(await review.isChecked(),false);
 assert.equal(await page.getByLabel("N-5 CG Y mm").inputValue(),"150");
 // Loads from stepped-beam unit work, including twist due to branch gravity.
 for(const [mm,load,expected] of [[2,149.73070628731,0],[3,224.76232696502,0],[5,774.82556832044,-400],[-5,-775.49063845666,400]]){
   await fill("OCC Fz · N",load);assert.equal(await review.isChecked(),false);await review.check();
   await click("Solve assembly");await page.getByRole("button",{name:"Export assembly results"}).waitFor();
   const data=JSON.parse(await download("Export assembly results","guide-"+mm+".json"));
   const c=data.response.result.caseResults.find(c=>c.caseId==="OCC");
   const guide=c.supportReactions[2],d=c.nodeDofs[guide.nodeIndex][2]*1000;
   checks.push({mm,load,expected,d,Fz:guide.forceN[2]});
   assert.ok(Math.abs(d-mm)<1e-5);assert.ok(Math.abs(guide.forceN[2]-expected)<1e-3);
   await choose("Load case","OCC");await choose("Probe","2");await click(/^S3 · guide_gap/);await shot("contact-"+mm);
   await click("Assembly inputs");
 }
}
