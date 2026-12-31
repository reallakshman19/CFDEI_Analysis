// Reopen a UI-authored model. Exercise eight pressure paths per side and signed cap reversals.
import assert from "node:assert/strict";
import {reopenService} from "./model-first-service.mjs";
export async function weldStudy(args,out){
 const {page,click,choose,fill,download,shot,summary,checks}=args;
 await reopenService({...args,paths:async()=>{}},out+"/P-1366-1-with-inputs.g3d.json");
 const solve=async(p,m)=>{
   await click("Analysis");await choose("Study type","tee");
   await choose("Weld mesh","graded");await choose("Branch moment convention","physical");
   if(process.env.BORE)await choose("Tee pressure transfer","bore");
   if(process.env.RELATIVE)await choose("Shell stabilization","relative");
   if(process.env.WELD_DEPTH)await choose("Local weld refinement",process.env.WELD_DEPTH);
   if(process.env.AXIAL_LIMIT)await fill("Branch axial / chord limit",process.env.AXIAL_LIMIT);
   await click("Refined shell · 48 / 56 / 64");await fill("Internal · MPa",p);
   for(const [j,x] of m.entries())await fill("Local M"+"xyz"[j]+" · N m",x);
   await click("Run three levels");
   await page.waitForFunction(()=>/Three levels returned|Error:/.test(document.querySelector(".mf-panel").innerText),undefined,{timeout:180000});
   const body=await page.locator(".mf-panel").innerText();
   assert.ok(body.includes("Three levels returned"),body.slice(-500));
   await summary("Signed weld stresses · MPa");
   await choose("Weld field","outer");await choose("Local component","0");
   const name=p+"-"+m.join("_");
   const report=JSON.parse(await download("Export signed faces","faces-"+name+".json"));
   if(process.env.BORE){
     const a=report.boreTransfer;
     assert.ok(a&&Math.abs(a.capN-p*1e6*Math.PI*.05113**2)<1e-5);
     assert.ok(Math.hypot(...a.balanceN)<.01&&Math.hypot(...a.wallNm)<.01);
     assert.equal(a.reversed,0);
     if(process.env.RELATIVE){
       assert.equal(report.ends?.length,2);
       assert.ok(report.cuts.every(c=>c.momentPct<1&&c.forcePct<1),JSON.stringify(report.cuts));
       if(process.env.END_ACTIONS){
         const panel=page.locator("details").filter({has:page.locator("summary",{hasText:"Transfer to adjacent bodies"})}).last();
         if(!await panel.evaluate(el=>el.open))await summary("Transfer to adjacent bodies");
         const packet=JSON.parse(await download("Export end actions","actions-"+name+".json"));
         assert.deepEqual(packet.transfer,report.transfer);
         checks.push({p,m,transfer:packet.transfer});
         return report;
       }
       if(m[0]===500&&p===1){await page.getByText(/Relative rotation · support reactions/).scrollIntoViewIfNeeded();await shot("reactions");
         await summary("Transfer to adjacent bodies");
         const actions=JSON.parse(await download("Export end actions","actions.json"));
         assert.deepEqual(actions.transfer,report.transfer);
         await shot("transfer");}
     }
     assert.equal(report.cuts?.length,2,report.cutIssue); await page.getByText("Recovered section resultants").scrollIntoViewIfNeeded();
     if(p===1&&m[0]===500)await shot("thrust");
   }
   assert.ok(report.residual<1e-9&&report.maxDifferenceMPa<.01);
   assert.equal(report.stations.length,process.env.WELD_DEPTH?512:256);
   if(m[0]>0||!m.some(Boolean)){
     await choose("Weld station","40");await shot("outer-"+name);
     await choose("Weld field","inner");await choose("Local component","2");await shot("inner-"+name);
   }
   await choose("Stress frame","cylinder");
   await choose("Weld field","outer");await choose("Local component","2");
   const mixed=report.stations.findIndex(x=>x.cylinder.outer.min[2]<0&&x.cylinder.outer.max[2]>0);
   assert.ok(mixed>=0);
   await choose("Weld station",String(mixed));
   const gauge=report.stations[mixed].cylinder;
   const warning=page.getByText(/Mixed signs at this station/);
   await warning.scrollIntoViewIfNeeded();
   assert.ok((await page.locator(".mf-panel").innerText()).includes(gauge.outer.mean[2].toFixed(3)));
   if(m[0]>0||!m.some(Boolean))await shot("cylinder-"+name);
   await choose("Stress frame","equal");
   await warning.scrollIntoViewIfNeeded();
   assert.ok((await page.locator(".mf-panel").innerText()).includes(gauge.outer.equal[2].toFixed(3)));
   if(m[0]>0||!m.some(Boolean))await shot("equal-"+name);
   if(process.env.WELD_DEPTH){
     await choose("Stress frame","curved");
     assert.ok((await page.locator(".mf-panel").innerText()).includes(gauge.outer.curved[2].toFixed(3)));
     if(m[0]>0)await shot("curved-"+name);
   }
   await choose("Stress frame","facet");
   await warning.waitFor({state:"hidden"});
   if(process.env.AXIAL_LIMIT){
     const levels=JSON.parse(await download("Export study JSON","section-"+name+".json")).levels;
     assert.equal(levels.length,3);
     for(const {result,deck} of levels){
       if(process.env.WELD_DEPTH){
         assert.ok(result.polarHotspots.every((p,i)=>p.angleDeg===360*i/result.polarHotspots.length));
         assert.equal(result.appliedCap.nodes.length,deck.mesh.nCirc);
         assert.equal(result.weldPatch.depth,+process.env.WELD_DEPTH);
       }
       assert.ok(result.branchBands.maxRatio<=+process.env.AXIAL_LIMIT+1e-8);
       assert.equal(deck.branchAspectLimit,+process.env.AXIAL_LIMIT);
     }
   }
   if(process.env.FACE_DIR&&m.some(Boolean)){
     if(process.env.GRID_DIR&&p===1&&m[0]===500){
       await summary("Solid mesh convergence");
       await fill("Mesh change limit · %",2);
       const grids=page.getByLabel("Three solid references");
       const file=j=>process.env.GRID_DIR+"/"+j+"/refs/solid40/"+name+".json";
       await grids.setInputFiles([21,32,43].map(file));
       await page.getByText(/Vary exactly one mesh count/).waitFor();
       for(const list of [[41,42,43],[23,33,43]]){
         await grids.setInputFiles(list.map(file).reverse());
         const a=JSON.parse(await download("Export solid study","grid-"+list[0]+".json"));
         assert.equal(a.result.exposed,168);
         assert.equal(a.result.buried,24);
         await page.getByText(/exposed components stable/).scrollIntoViewIfNeeded();
         await shot("grid-"+list[0]);
       }
     }
     await summary("Compare signed cylinder stresses");
     const src=page.getByLabel("Signed reference JSON");
     if(process.env.BORE){
       await src.setInputFiles(process.env.FACE_DIR+"/"+name+".json");
       await page.getByText(/Check load, geometry, axes/).waitFor();
       await src.setInputFiles(process.env.SOLID_DIR+"/"+name+".json");
       await page.getByText(/buried face components excluded/).waitFor();
       for(const method of ["director","patch","ring"]){
         await choose("Compare recovery",method);
         const obj=JSON.parse(await download("Export signed comparison","bore-"+method+"-"+name+".json"));
         assert.equal(obj.result.exposed,168);
         assert.equal(obj.result.recovery,method);
       }
       checks.push({p,m,pressure:report.boreTransfer});
       return report;
     }
     const prefix=process.env.FACE_DIR+"/";
     await src.setInputFiles(prefix+(3-p)+"-500_0_0.json");
     await page.getByText(/Check load, geometry, axes/).waitFor();
     await src.setInputFiles(prefix+name+".json");
     const {result}=JSON.parse(await download("Export signed comparison","compare-"+name+".json"));
     assert.equal(result.samples.length,384);
     if(process.env.WELD_DEPTH){
       await choose("Compare recovery","corner");
       const single=JSON.parse(await download("Export signed comparison","single-"+name+".json"));
       assert.equal(single.result.recovery,"corner");
       await choose("Compare recovery","curved");
       const x=JSON.parse(await download("Export signed comparison","curvature-"+name+".json"));
       assert.equal(x.result.recovery,"curved");
       assert.equal(x.result.samples.length,384);
     }
     await page.getByText(/zero references without percentages/).scrollIntoViewIfNeeded();
     if(process.env.SOLID_DIR){
       for(const method of ["director","ring","patch"]){
         await choose("Compare recovery",method);
         const r=JSON.parse(await download("Export signed comparison",method+"-"+name+".json"));
         assert.equal(r.result.recovery,method);assert.equal(r.result.samples.length,384);
       }
       const solid=process.env.SOLID_DIR+"/"+name+".json";
       await src.setInputFiles(solid);
       await page.getByText(/buried face components excluded/).waitFor();
       const {result:r}=JSON.parse(await download("Export signed comparison","solid-"+name+".json"));
       assert.equal(r.buried+r.exposed,192);
       await page.getByLabel("Exposed faces only").check();
       await page.getByLabel(/Show .*reference.* above MPa/).fill("1");
       await page.getByLabel("Opposite signs only").check();
       const buttons=page.locator("details").filter({has:page.getByLabel("Compare recovery")}).getByRole("button",{name:/opposite/});
       const n=r.samples.filter(v=>v.location==="surface"&&v.opposite&&Math.abs(v.ref)>1).length;
       assert.equal(await buttons.count(),n);
       if(n){
         await buttons.first().click();
         assert.equal(await page.getByLabel("Stress frame").inputValue(),"patch");
         await page.getByText(/Displacement gradients/).scrollIntoViewIfNeeded();
         if(m[0]>0)await shot("solid-inspect-"+name);
       }
       await page.getByLabel("Opposite signs only").uncheck();
       await page.getByLabel("Exposed faces only").uncheck();
       await page.getByLabel(/Show .*reference.* above MPa/).fill("");
     }
     if(process.env.INSPECT&&!process.env.SOLID_DIR&&m[0]>0){
       await page.getByLabel("Opposite signs only").check();
       const target=page.locator("details").filter({has:page.getByLabel("Compare recovery")}).getByRole("button",{name:/opposite/}).first();
       await target.click();
       assert.equal(await page.getByLabel("Stress frame").inputValue(),"curved");
       const idx=Number(await page.getByLabel("Weld station").inputValue());
       const station=report.stations[idx];
       assert.ok((await target.innerText()).startsWith(station.side+" "+station.angle+"° · "+station.offset+"t"));
       await shot("inspect-"+name);
     }
     if(m[0]>0)await shot("comparison-"+name);
   }
   checks.push({p,m,iterations:report.iterations,error:report.maxDifferenceMPa});
   return report;
 };
 for(const p of [1,2]){
   if(!process.env.REVERSALS){
     await solve(p,[0,0,0]);
     const result=JSON.parse(await download("Export study JSON","weld-"+p+".json"));
     assert.equal(result.levels.length,3);
     for(const [idx,n] of [64,72,80].entries()){
       await click("Level "+[48,56,64][idx]);
       await summary("Compare independent shell paths");
       const input=page.getByLabel("Shell reference JSON");
       const path=process.env.TEE_DIR+"/packet-"+n+"-";
       await input.setInputFiles(path+(3-p)+".json");
       await page.getByText(/Check source, shell geometry/).waitFor();
       await input.setInputFiles(path+p+".json");
       const r=JSON.parse(await download("Export path comparison","mesh-"+n+"-"+p+".json"));
       assert.equal(r.rows.length,16);
       assert.ok(r.rows.every(row=>row.measured.angle===row.angle&&row.measured.samples.length>=3));
       await page.getByText(/station values within/).scrollIntoViewIfNeeded();
       await shot("mesh-"+n+"-"+p);
       const errors=r.rows.flatMap(x=>x.stationErrors.map(Math.abs));
       checks.push({p,n,max:Math.max(...errors),within:errors.filter(x=>x<=5).length});
     }
   }else{
     if(process.env.OBLIQUE){
       for(const v of [[300,400,0],[0,300,-400],[-400,0,300]]){
         const m=v.map(x=>p===1?x:-x);
         const r=await solve(p,m);
         r.cap.momentNm.forEach((x,i)=>assert.ok(Math.abs(x-m[i])<1e-6));
       }
       continue;
     }
     for(const k of [0,1,2])for(const sign of [-1,1]){
       const moments=[0,0,0];moments[k]=sign*500;
       if(process.env.INSPECT&&(k!==0||sign<0||p!==1))continue;
       const r=await solve(p,moments);
       r.cap.momentNm.forEach((x,i)=>assert.ok(Math.abs(x-moments[i])<1e-6));
     }
   }
 }
}
