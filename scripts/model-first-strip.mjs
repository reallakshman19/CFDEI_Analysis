import assert from "node:assert/strict";

export async function verifyStrip({page,click,fill,choose,download,shot,summary,checks},tag){
 const iterative=!!process.env.CHECK_ROTATION_PCG;
 await summary("Signed weld stresses · MPa");
 const faces=JSON.parse(await download("Export signed faces","rotation-"+tag+".json"));
 const text=await page.getByTestId("rotation-solve").first().innerText();
 assert.ok(text.includes(faces.residual.toExponential(2)));
 if(iterative){
   assert.equal(faces.rotationSolve,"pcg");
   assert.ok(Number.isInteger(faces.iterations)&&faces.iterations>1);
   assert.ok(text.includes("PCG · "+faces.iterations+" iterations"));
   assert.equal(await page.getByText("Standalone shell recovery",{exact:true}).count(),0);
   await shot("pcg-"+tag);checks.push({tag,rotation:faces.iterations,residual:faces.residual});return;
 }
 assert.equal(faces.rotationSolve,"direct");assert.equal(faces.iterations,null);
 assert.ok(text.includes("Direct Cholesky · iterations not applicable"));
 if(!checks.length)await shot("direct");
 await summary("Standalone shell recovery");
 const status=page.getByTestId("strip-status").first();
 if(!checks.length){
   await summary("Strip settings");
   await fill("Step limit",1);await click("Run standalone recovery");
   await status.waitFor();await page.getByText(/These results are unconverged/).first().waitFor();
   const capped=JSON.parse(await download("Export standalone shear","limited.json"));
   assert.equal(capped.iterations,1);assert.equal(capped.converged,false);
   await fill("Step limit",600);assert.equal(await status.count(),0);
   await summary("Strip settings");
   await click("Run standalone recovery");await click("Cancel recovery");assert.equal(await status.count(),0);
 }
 await click("Run standalone recovery");
 await status.waitFor({timeout:60000});
 await click("Compare wall order 6");
 await page.getByTestId("wall-check").first().waitFor({timeout:60000});
 const data=JSON.parse(await download("Export standalone shear","strip-"+tag+".json"));
 assert.deepEqual(data.deck,faces.deck);assert.equal(data.globalShell.iterations,null);
 assert.equal(data.globalShell.residual,faces.residual);assert.equal(data.converged,true);
 assert.ok((await status.innerText()).includes(data.iterations+" iterations"));
 assert.equal(data.rows.length,56);assert.equal(data.buried.length,8);
 for(const row of data.rows){
   const s=faces.stations.find(v=>v.node===row.node&&v.element===row.element);
   assert.equal(s.shearTerms[row.face].total,row.originalMPa);
   assert.equal([s.side,s.angle,s.offset,row.face].join("/"),row.gauge);
 }
 const idx=data.rows.findIndex(r=>r.gauge===(tag.includes("300_-400")?"branch/90/1/outer":"header/0/0.4/outer"));
 const v=data.rows[idx];await choose("Strip gauge",String(idx));
 const wc=data.wallCheck;
 assert.equal(wc.order,6);assert.equal(wc.converged,true);assert.equal(wc.rows.length,56);
 const alt=wc.rows.find(r=>r.gauge===v.gauge),wall=await page.getByTestId("wall-check").first().innerText();
 assert.ok(wall.includes(alt.shearMPa.toPrecision(7))&&wall.includes((alt.shearMPa-v.shearMPa).toPrecision(6)));
 const displayed=await page.getByTestId("strip-reading").first().innerText();
 for(const x of [v.shearMPa,v.originalMPa])assert.ok(displayed.includes(x.toPrecision(7)));
 await click("Plot outer strip AT");await shot("strip-"+tag);await click("Clear strip plot");
 checks.push({tag,rotation:faces.rotationSolve,count:data.rows.length,steps:data.iterations,
   residual:data.residual,displayed,wall,gauge:v.gauge});
}
