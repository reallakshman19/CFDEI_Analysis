import assert from "node:assert/strict";
export async function study(k,{page,click,choose,fill,shot,download,checks}){
 await click("Analysis");await choose("Study type",k);
 if(k==="beam"){
   await fill("Mesh levels","2,2,4");await click("Run three levels");
   await page.getByText(/three increasing/).waitFor();
   await fill("Mesh levels","1,2,4");
 }
 if(k==="channel"){
   await fill("Steps",9000);await click("Run three levels");await click("Cancel study");
   await page.getByText(/Cancelled/).waitFor();await fill("Steps",500);
 }
 await click("Run three levels");
 await page.waitForFunction(()=>/Three levels returned|Error:/.test(document.querySelector(".mf-panel").innerText),undefined,{timeout:50000});
 const str=await page.locator(".mf-panel").innerText();
 if(!str.includes("Three levels returned"))throw Error(str.slice(-520));
 const doc=JSON.parse(await download("Export study JSON",k+".json"));
 assert.equal(doc.method,k);assert.equal(doc.levels.length,3);
 const l=doc.levels.at(-1);
 checks.push({study:k,backend:doc.backend,grid:doc.levels.map(a=>a.n),ms:doc.levels.map(a=>a.elapsedMs)});
 await click("Level "+doc.levels[0].n);
 if(k==="beam"){
   await page.getByText(/One element can overpredict/).scrollIntoViewIfNeeded();
   await shot("coarse-warning");
 }
 await click("Level "+l.n);
 if(k==="beam"||k==="branch"){
   await choose("Load case","SUS");
   const csv=async label=>(await download("Export signed reactions",k+"-"+label+".csv")).split("\n")[1].split(",").slice(-6).map(Number);
   const pipe=await csv("pipe");assert.ok(pipe[1]>0);
   await click("On support");const support=await csv("support");
   pipe.forEach((x,i)=>assert.ok(x===-support[i]));
   const probe=page.getByTestId("signed-probe");
   assert.match(await probe.innerText(),/on support · -/);
   await shot(k+"-reaction");await choose("Probe",k==="beam"?"5":"3");await click("Undeformed");await click("On pipe");
   await choose("Load case","OPE");
   await fill("Deformation scale",15);await shot(k+"-OPE");
 }
 if(k==="channel"){
   await click("Speed · m/s");await page.getByLabel("Midplane field").click();await shot("speed");
   await click("Pressure · Cp");await click("Play history");await page.waitForTimeout(470);await click("Pause");
   await page.getByLabel(/Clip X/).press("ArrowLeft");await shot("cp");
 }
 await shot(k+"-levels");
 await click("Study inputs");await fill("Mesh levels","1,2,3");await click("Results");
 assert.equal(await page.getByRole("button",{name:"Export study JSON"}).count(),0);
}
