import assert from "node:assert/strict";
export async function pressureStudy({page,click,choose,fill,download,save,shot,summary,selectNode,checks},net){
 await click("Analysis");await choose("Study type","assembly");
 await choose("Assembly grade","SA_106_B");await fill("Table temperature · °C",200);
 await fill("Load & mass reference","Assembly pressure benchmark · inclusive masses and prescribed restraint data");
 await fill("OCC Fz · N",0);await summary("Component and support records");
 await fill("N-5 · valve","Mass control 80 kg · valve");
 const masses=JSON.parse(await download("Export mass records","masses.json"));
 await fill("N-5 Mass kg",81);
 await page.getByLabel("Load mass records").setInputFiles({name:"catalog.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(masses))});
 await page.getByText(/5 mass records loaded/).waitFor();
 assert.equal(await page.getByLabel("N-5 Mass kg").inputValue(),"80");
 await summary("Component and support records");
 const solve=async(name)=>{
   const check=page.getByRole("checkbox",{name:/I reviewed axial/});
   assert.equal(await check.isChecked(),false);
   await check.check();await click("Solve assembly");
   await page.waitForFunction(()=>/Assembly response|Error:/.test(document.querySelector(".mf-panel").innerText),undefined,{timeout:45000});
   const msg=await page.locator(".mf-panel").innerText();
   if(!msg.includes("Assembly response"))throw Error(msg.slice(-510));
   const r=JSON.parse(await download("Export assembly results",name+".json"));
   assert.equal(r.thrust.faces.length,16);assert.equal(r.sources.parts.length,6);assert.equal(r.sources.supports.length,3);
   assert.deepEqual(r.sources.missing,[]);assert.equal(r.sources.material.grade,"SA_106_B");
   assert.ok(r.deck.elements.every(e=>e.pressurePa===0));
   for(const c of r.checks)assert.ok(Math.max(c.forcePct,c.momentPct)<1);
   const c=r.checks.find(x=>x.caseId==="OCC");
   const t=r.thrust.mode==="cut"?r.thrust.pressurePa*Math.PI*.15408**2/4:0;
   assert.ok(Math.abs(r.thrust.applied.forceN[0]+t)<1e-6);
   assert.ok(Math.abs(r.thrust.applied.momentNm[2]-.8524*t)<1e-6);
   assert.ok(Math.abs(c.reaction.forceN[0]-t)<.01);
   await choose("Load case","OCC");await choose("Probe","0");
   await download("Export signed reactions",name+".csv");
   checks.push({name,applied:r.thrust.applied,forcePct:c.forcePct,momentPct:c.momentPct});
   if(name.endsWith("2"))await shot(name);
   await click("Assembly inputs");
 };
 for(const layout of ["closed","cut"]){
   await choose("Pressure transfer",layout);
   if(layout==="cut")await page.getByLabel("External N-7").check();
   for(const n of [0,1,2]){
     if(n===2)await click("Copy process pressure");else await fill("Gauge · MPa",n);
     if(n===2)await shot("inputs-"+layout);
     await solve(layout+n);
   }
 }
 await click("Store assembly inputs");await save("pressure");
 await click("3D Model");await selectNode(7);await summary("Supports & attachments");await choose("Local up","+Z");await click("Bind rest + guide");
 await click("Analysis");await choose("Study type","assembly");
 await fill("OCC Fz · N",-3500);await solve("rotated2");await save("rotated");
 assert.ok(net.segments.length===8);
}
export async function finer(k,{page,click,choose,fill,download,shot,checks}){
 const tee=k==="tee";
 for(const v of tee?[1,2]:k==="fixed"?[18]:[0,18,1000]){
   await click("Analysis");await choose("Study type",tee?"tee":"beam");
   await click(tee?"Fine shell · 40 / 48 / 56":"Fine beam · 2 / 4 / 8");
   if(tee&&process.env.WELD_GRID)await choose("Weld mesh",process.env.WELD_GRID);
   if(tee)await fill("Internal · MPa",v);
   else{await fill("Contents · kg/m³",v);await fill("Lagging · kg/m",v===18?4:0);}
   await click("Run three levels");
   await page.waitForFunction(()=>/Three levels returned|Error:/.test(document.querySelector(".mf-panel").innerText),undefined,{timeout:180000});
   const status=await page.locator(".mf-panel").innerText();
   if(!status.includes("Three levels returned"))throw Error(status.slice(-440));
   const name="finer-"+k+"-"+v;
   const r=JSON.parse(await download("Export study JSON",name+".json"));
   assert.equal(r.levels.length,3);assert.ok(r.comparisons.length>=6);
   if(tee){
     await page.getByText(/Weld toe paths · 56 stations/).click();
     await page.getByText(/Each row shows the two raw/).scrollIntoViewIfNeeded();
     await shot(name+"-path");
   }
   if(tee){
     if(process.env.GRADED_REFERENCES){
       for(const n of [40,48,56]){
         await click("Level "+n);
         await page.getByText("Compare independent shell paths").click();
         const input=page.getByLabel("Shell reference JSON");
         const ref=process.env.GRADED_REFERENCES+"/grid-"+n+"-";
         await input.setInputFiles(ref+(3-v)+".json");
         await page.getByText(/Check source, shell geometry/).waitFor();
         await input.setInputFiles(ref+v+".json");
         const result=JSON.parse(await download("Export path comparison","independent-"+n+"-"+v+".json"));
         assert.equal(result.rows.length,16);
         assert.equal(result.reference.deck.stationLayout,"graded");
         if(n===56){
           await page.getByText(/Signed reference components/).click();await shot("signed-"+v);
           await page.getByText(/Signed reference components/).click();
           await page.getByText(/within 5% · hotspot/).scrollIntoViewIfNeeded();await shot("stress-"+v);
         }
       }
     }
     if(process.env.TEE_RECORDS){
       await page.getByText("Compare independent shell paths").click();
       const input=page.getByLabel("Shell reference JSON");
       await page.getByText(/Measured weld paths · 112 samples/).click();
       await download("Export measured paths","distances-"+v+".json");
       await shot("distances-"+v);
       await page.getByText(/Measured weld paths · 112 samples/).click();
       await input.setInputFiles(process.env.TEE_RECORDS+"/ref-56-"+(3-v)+".json");
       await page.getByText(/Check source, shell geometry/).waitFor();
       await input.setInputFiles(process.env.TEE_RECORDS+"/ref-56-"+v+".json");
       const ref=JSON.parse(await download("Export path comparison","paths-"+v+".json"));
       assert.equal(ref.rows.length,16);await shot("reference-"+v);
       if(process.env.MEASURED){
         await input.setInputFiles(process.env.TEE_RECORDS+"/interpolated-"+v+".json");
         await page.getByText(/Interpolated · SciPy/).waitFor();
         const paths=JSON.parse(await download("Export path comparison","edge-"+v+".json"));
         assert.equal(paths.reference.basis,"mesh-edges");await shot("edge-"+v);
       }
       await page.getByText("Compare independent shell paths").click();
     }
     const shared=r.comparisons.filter(c=>c.grid===48&&c.quantity.includes("branchHotspotMpa at ")&&c.review);
     if(!process.env.WELD_GRID)assert.equal(shared.length,2);
   }
   checks.push({name,flags:r.comparisons.filter(c=>c.review).length});
   await page.getByText(/Convergence · review above/).scrollIntoViewIfNeeded();await shot(name);
 }
}
