import assert from "node:assert/strict";
export async function historyTrial({page,click,choose,fill,shot,download,save,checks,selectNode,summary},rep){
 const angle=[0,30,-45][rep-1],height=[1.5,1.85,2.1][rep-1];
 const angles=[[15,-15,0],[45,-30,30],[60,-60,-45]][rep-1];
 await click("3D Model");
 await selectNode(9);await fill("Z · m",height);await page.getByLabel("Z · m",{exact:true}).first().press("Tab");
 await selectNode(7);await summary("Supports & attachments");
 await fill("Rest gap · mm",.15);
 await fill("Gap · mm",.5);await fill("Stiffness · N/mm",1200);
 for(const roll of angles){
  await fill("Guide roll · °",roll);await click("Bind rest + guide");
  for(const u of [2,-2]){
   await fill("Trial normal motion · mm",u);
   const tag=page.getByText(/Guide only · force on pipe/);
   const force=(await tag.innerText()).split(" · ").at(-1).split(",").map(Number);
   const a=roll*Math.PI/180,scale=Math.sign(u)*1800;
   [0,scale*Math.sin(a),-scale*Math.cos(a)].forEach((x,i)=>assert.ok(Math.abs(x-force[i])<1e-4,JSON.stringify({roll,u,force})));
   checks.push({roll,u,force});
  }
 }
 await shot("inclined");
 await click("Analysis");await choose("Study type","assembly");
 await fill("Load & mass reference","Sequential combined study · explicit masses");
 for(const [i,m] of [46,17,12,80,12].entries())await fill("N-"+(i+2)+" Mass kg",m);
 await fill("N-5 CG Y mm",150);
 await choose("Assembly grade","SA_106_B");await fill("Table temperature · °C",200);
 await choose("Assembly study","service");await choose("Pressure transfer","cut");
 await page.getByLabel("External N-7").check();
 await fill("Gauges · MPa","0,1");await fill("Temperature rises · K","0,110");
 await choose("Load path","history");await page.getByLabel("Sweep port").selectOption({label:"N-7"});
 await fill("Scale factors","1,1.25,1.5");await fill("Rest friction μ",.25);
 await fill("Tangential stiffness · N/mm",2000);
 await fill("Fx, Fy, Fz per step · N",["0,0,0","0,-4000,0","0,-4000,3000","0,-4000,2800","0,-4000,-3000","0,12000,0","0,-4000,0","0,12000,0","0,-4000,0","0,0,0"].join("\n"));
 await shot("history-input");await click("Store assembly inputs");const model=await save("path");
 assert.equal(model.pipingNetwork.assemblyInputs.tangentK,"2000");
 await click("Analysis");await choose("Study type","assembly");
 await page.getByRole("checkbox",{name:/I reviewed the service/}).check();
 await click("Run service combinations");
 await page.getByRole("button",{name:"Export service matrix"}).waitFor({timeout:600000});
 const m=JSON.parse(await download("Export service matrix","history.json"));
 assert.equal(m.rows.length,120);
 const failed=m.rows.filter(x=>!x.service);
 checks.push({height,angle,count:m.rows.length,failed:failed.length,issues:[...new Set(failed.map(x=>x.issue))]});
 if(failed.length)throw Error(JSON.stringify(checks.at(-1)));
 for(const i of [2,3,4,5,6,119]){
  await choose("Service case",String(i));await page.getByText("Committed contact state").scrollIntoViewIfNeeded();
  await shot("path-"+i);
 }
 await download("Export signed reactions","pipe.csv");await click("On support");
 await download("Export signed reactions","support.csv");
 await click("Project");
 const [fc]=await Promise.all([page.waitForEvent("filechooser"),click("Open project or UXML")]);
 await fc.setFiles(process.env.EVIDENCE_DIR+"/P-1366-"+rep+"-path.g3d.json");
 await page.getByRole("button",{name:"Tree (9)",exact:true}).waitFor();
 await click("Project");const net=JSON.parse(await download("Export network JSON","roundtrip.json"));
 assert.deepEqual(net,model.pipingNetwork);
 if(process.env.SCHEDULE){
   await summary("Support interchange");
   const before=JSON.parse(await download("Export support schedule","supports.json"));
   await click("3D Model");await selectNode(7);await summary("Supports & attachments");
   await fill("Gap · mm",5);await click("Bind rest + guide");
   await click("Project");await summary("Support interchange");
   await page.getByLabel("Support JSON").setInputFiles(process.env.EVIDENCE_DIR+"/P-1366-"+rep+"-supports.json");
   await click("Apply support schedule");
   if(!await page.getByText("Export support schedule",{exact:true}).isVisible())await summary("Support interchange");
   const after=JSON.parse(await download("Export support schedule","restored.json"));
   assert.deepEqual(after.ports,before.ports);assert.deepEqual(after.laws,before.laws);
 }
}
