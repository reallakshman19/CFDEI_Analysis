import assert from "node:assert/strict";
export async function flowTrial({page,click,choose,fill,summary,shot,download,save,checks,span,selectNode}){
 const manual=async(i,od)=>{
   await click(/^Tree/);await click(new RegExp("^"+i+' · 4"'));await summary("Manual dimensions");
   await fill("OD · mm",od);await fill("Wall · mm",2);await fill("Source and reason","Bore benchmark");
   await click("Apply manual dimensions");
 };
 const flow=async(k,u)=>{
   await click("Analysis");await choose("Study type","flow");await choose("Flow control",k);
   if(u)await fill("Inlet · m/s",u);
   await click("Calculate flow");
   const status=await page.locator(".mf-panel [role=status]").last().textContent();
   if(status)throw Error(status);
   const doc=JSON.parse(await download("Export flow JSON",k+".json"));
   assert.equal(doc.levels.length,3);
   assert.notEqual(doc.model.inlet,doc.model.outlet);
   for(const a of doc.levels)assert.ok(Math.abs(a.inKgS-a.outKgS-(a.storageKgS??0))/a.inKgS<.01);
   await page.getByLabel("Flow profile").scrollIntoViewIfNeeded();await shot(k);
   checks.push({flow:k,inlet:doc.model.inlet,outlet:doc.model.outlet,grids:doc.levels.map(l=>l.n)});
 };
 await span(null,2,"4/40");await manual(1,24);await save("pipe");await flow("laminar",.05);
 await click("3D Model");await selectNode(2);await fill("X · m",5);await page.getByLabel("X · m",{exact:true}).press("Tab");
 await save("slug");await flow("slug");
 await click("Project");await click("New blank line");await click("3D Model");
 for(const i of [1,2,3]){
   await span(null,1,"4/40");if(i<3)await choose("Port type","reducer");
 }
 for(const i of [1,2,3])await manual(i,i===2?24:44);
 for(const i of [2,3]){
   await selectNode(i);await page.locator("summary").filter({hasText:"Dimension reducer"}).click();
   await fill("Axial length · mm",200);await choose("Flat side","center");
   await fill("Dimension source","Concentric transition control");await click("Apply dimensions");
 }
 await click("Fit");await save("venturi");await flow("venturi",1);
 await click("Project");await click("New blank line");await click("3D Model");
 await choose("Port type","anchor");await span(null,1,"4/40");
 const net=(await save("line")).pipingNetwork;
 await click("Analysis");await choose("Study type","assembly");
 await fill("Load & mass reference","Translational work benchmark");await choose("OCC load port",net.nodes[1].id);
 await summary("Additional OCC patch loads");await choose("Loaded span",net.segments[0].id);
 await fill("Station m, Fy N","0.25,12\n0.75,-4");await fill("Virtual A · mm",1);await fill("Virtual B · mm",3);
 const a=JSON.parse(await download("Export assembly deck","transfer.json"));
 assert.equal(a.transfer.leftN,8);assert.equal(a.transfer.rightN,0);
 await shot("line");checks.push({transfer:a.transfer});
}
