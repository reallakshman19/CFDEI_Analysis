import {verifyStrip} from "./model-first-strip.mjs";
import {disclosure,verifyWarning} from "./model-first-disclosure.mjs";
import assert from "node:assert/strict";
import {readdir} from "node:fs/promises";
import {reopenService} from "./model-first-service.mjs";
export async function exceptions(ui,out){
 const {page,click,choose,fill,download,shot,summary,checks}=ui;
 await reopenService({...ui,paths:async()=>{}},out+"/P-1366-1-with-inputs.g3d.json");
 const root=process.env.MESH_SERIES;
 for(const file of (await readdir(root+"/w6")).filter(x=>x.endsWith(".json")).sort()){
   const tag=file.slice(0,-5);
   if(process.env.CASE_PATTERN&&!new RegExp(process.env.CASE_PATTERN).test(tag))continue;
   const pressure=tag[0],moment=tag.slice(2).split("_");
   await click("Analysis");await choose("Study type","tee");
   await choose("Weld mesh","graded");await choose("Branch moment convention","physical");
   await choose("Tee pressure transfer","bore");await choose("Shell stabilization","relative");
   await choose("Local weld refinement","3");await fill("Branch axial / chord limit",4);
   await click("Refined shell · 48 / 56 / 64");await fill("Internal · MPa",pressure);
   for(const [i,x] of moment.entries())await fill("Local M"+"xyz"[i]+" · N m",x);
   if(process.env.SHELL_ONLY&&process.env.CHECK_ROTATION_PCG){
     await choose("Shell stabilization","native");await fill("Mesh levels","24,32,40");
   }
   await click("Run three levels");
   await page.getByText(/Three levels returned/).first().waitFor({timeout:180000});
   if(process.env.SHELL_ONLY){await verifyStrip(ui,tag);continue;}
   if(process.env.HEX_FIELDS){
     await summary("Compare signed cylinder stresses");
     await choose("Compare recovery","ring");
     if(process.env.PAIRED_SOLIDS){
       const pair=page.getByLabel("Paired solid fields");
       const series=process.env.HEX_SERIES?.split(",");
       await pair.setInputFiles((series??["w6","x6"]).map(m=>process.env.HEX_FIELDS+"/"+m+".json"));
       const r=JSON.parse(await download("Export solid shear","paired-"+file));
       assert.equal(r.rows.length,56);assert.equal(r.deck.internalPressurePa,+pressure*1e6);
       if(process.env.HEADER_MOTION){
         assert.equal(r.motion?.rows.length,32,r.motionIssue);
         assert.equal(r.motion.hash,r.primaryMesh);
         await summary("Header displacement mapping · 32 faces");
         if(tag==="1-500_0_0")await shot("motion");
       }
       if(series){
         assert.equal(r.sectors.length,4);
         assert.ok(r.sectors.slice(1).every((n,i)=>n<r.sectors[i]));
         for(const row of r.rows){
           const {translation,curvature,director}=row.terms;
           assert.ok(Math.abs(translation+curvature+director-row.shell)<1e-9);
           assert.equal(row.trend.values.length,4);
           assert.equal(row.stable,row.trend.consistent&&row.pct!==null&&row.pct<=5);
         }
         await summary("Shell shear contributions · MPa");
         await shot("terms-"+tag);
         await page.locator("summary").filter({hasText:"Mesh history ·"}).first().click();
         await shot("trend-"+tag);
       }
       if(tag==="1-500_0_0")await shot("paired-solid");
       checks.push({tag,count:r.rows.length});continue;
     }
     const input=page.getByLabel("Signed reference JSON");
     for(const mesh of ["w6","x6","s32","s40","s48","w5"]){
       await input.setInputFiles(process.env.HEX_FIELDS+"/"+mesh+".json");
       await page.getByText(/Solid AT from displacement gradients/).waitFor({timeout:12000});
       const r=JSON.parse(await download("Export signed comparison",mesh+"-"+file));
       verifyWarning(r.weldReview,tag);assert.equal(r.result.exposed,168);
       assert.equal(r.reference.deck.internalPressurePa,+pressure*1e6);
       if(mesh==="w6"){
         await page.getByLabel("Exposed faces only").check();
         await page.getByLabel("Opposite signs only").check();
         await fill("Show |reference| above MPa",1);
         const rows=page.locator("button").filter({hasText:/outer AT.*opposite/});
         const flips=r.result.samples.filter(x=>x.location==="surface"&&x.component==="AT"&&x.opposite&&Math.abs(x.ref)>1);
         assert.equal(await rows.count(),flips.length);
         for(let i=0;i<flips.length;i++){
           await rows.nth(i).click();
           const w=page.getByTestId("shear-sign-warning").filter({hasText:"Unresolved outer AT"});
           assert.ok((await w.innerText()).includes(flips[i].ui.toFixed(3)));
           if(!i){await rows.nth(i).scrollIntoViewIfNeeded();await shot("solid-"+tag);}
         }
         checks.push({tag,count:flips.length});
       }
     }
     continue;
   }
   if(tag==="1-500_0_0")await disclosure(ui,out,root,tag);
   await summary("Solid mesh convergence");await fill("Mesh change limit · %",2);
   await page.getByRole("combobox",{name:"Shell recovery"}).selectOption("ring");
   const input=page.getByLabel("Three solid references");
   const send=ids=>input.setInputFiles(ids.map(id=>root+"/"+id+"/"+file));
   if(!checks.length){
     await send(["w6","w5","s32"]);await page.getByText(/Vary exactly one mesh count/).waitFor();
   }
   for(const [key,ids] of [["sectors",["s48","s32","s40"]],["throughWall",["w5","s40","w6"]]]){
     await send(ids);
     await page.getByText(new RegExp(key+" · ")).first().waitFor();
     const packet=JSON.parse(await download("Export solid study",key+"-"+file));
     verifyWarning(packet.weldReview,tag);const r=packet.result;
     assert.equal(r.axis,key);assert.equal(r.exposed,168);assert.equal(r.buried,24);
     assert.equal(r.recovery,"ring");
     if(key==="throughWall"){
       await fill("Minimum absolute solid MPa (exclusive)",1);
       const b=page.locator(".mf-gauge").filter({hasText:/outer AT|inner AT/});
       const flips=r.rows.filter(x=>x.location==="surface"&&x.opposite&&x.component==="AT"&&Math.abs(x.values[2])>1);
       assert.equal(await b.count(),flips.length);
       for(let j=0;j<flips.length;j++){
         await b.nth(j).click();
         assert.equal(await page.getByLabel("Stress frame").inputValue(),"ring");
         assert.equal(await page.getByLabel("Local component").inputValue(),"2");
         const text=await page.getByLabel("Weld station").locator("option:checked").innerText();
         assert.ok(text.includes(flips[j].angle.toFixed(2)+"°"));
         if(flips[j].signConflict){
           const warning=page.getByTestId("shear-sign-warning").filter({hasText:"Unresolved outer AT"});
           await warning.scrollIntoViewIfNeeded();
           assert.ok((await warning.innerText()).includes(flips[j].ui.toFixed(3)));
           const badge=await page.locator(".mf-weld-notice").boundingBox();
           assert.ok(badge&&badge.y>=0&&badge.y+badge.height<=page.viewportSize().height);
           if(!j)await shot("conflict-"+tag);
         }
       }
       if(flips.length){
         const faces=JSON.parse(await download("Export signed faces","faces-"+file));
         verifyWarning(faces.weldReview,tag);
         for(const x of flips)assert.ok(faces.weldReview.rawCornerConflicts.some(c=>c.side===x.side&&
           c.face===x.face&&c.angle===x.angle&&c.offset===x.offset&&c.method==="patch"&&c.recoveredMPa===x.ui));
       }
       checks.push({tag,count:flips.length,within:r.within});
     }
   }
 }
 assert.ok(checks.length);
}
