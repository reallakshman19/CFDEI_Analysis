import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {writeFile} from "node:fs/promises";
export function verifyWarning(w,tag,n=64){
 const [pressure,...moment]=[Number(tag[0])*1e6,...tag.slice(2).split("_").map(Number)];
 assert.equal(w.status,"experimental");
 assert.ok(w.source.network&&w.source.tee&&Number.isInteger(w.source.revision));
 assert.match(w.warning,/shear can reverse sign/);
 assert.equal(w.pressurePa,pressure);
 assert.deepEqual(w.momentNm,moment);
 assert.equal(w.divisions,n);
}
export async function disclosure(ui,out,root,tag){
 const {page,summary,download,shot}=ui;
 const read=async(label,name)=>{
   const f=JSON.parse(await download(label,name+".json"));
   verifyWarning(f.weldReview,tag);return f;
 };
 const notice=page.locator(".mf-weld-notice");
 const pinned=async()=>{
   const b=await notice.boundingBox();
   assert.ok(b&&b.y>=0&&b.y+b.height<=page.viewportSize().height,JSON.stringify(b));
 };
 const full=JSON.parse(await download("Export study JSON","full.json"));
 assert.equal(full.weldReviews.length,3);
 full.weldReviews.forEach((w,i)=>verifyWarning(w,tag,[48,56,64][i]));
 await summary("Transfer to adjacent bodies");
 const end=await read("Export end actions","end");
 await summary("Compare signed cylinder stresses");
 await page.getByLabel("Compare recovery",{exact:true}).selectOption("ring");
 await page.getByLabel("Signed reference JSON").setInputFiles(root+"/w6/"+tag+".json");
 const direct=await read("Export signed comparison","direct");
 assert.equal(direct.result.exposed,168);
 await summary("Compare signed cylinder stresses");
 await page.getByText(/Measured weld paths · /).first().click();
 const paths=await read("Export measured paths","measured");
 await page.getByText(/Measured weld paths · /).first().click();
 await summary("Compare independent shell paths");
 const template=await read("Reference template","template");
 // Exercise interchange with real measured paths. This round-trip is not independent evidence.
 const rows=paths.paths.filter(x=>x.angle%45===0).map(({side,angle,s04,s10,mpa})=>({side,angle,s04,s10,mpa}));
 assert.equal(rows.length,16);
 const packet={...template,rows,digest:createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
   method:"UI path round trip only"};
 await writeFile(out+"/roundtrip.json",JSON.stringify(packet));
 await page.getByLabel("Shell reference JSON").setInputFiles(out+"/roundtrip.json");
 const comparison=await read("Export path comparison","paths");
 assert.equal(comparison.rows.length,16);assert.ok(comparison.rows.every(x=>Math.abs(x.errorPct)<1e-7));
 await pinned();await shot("path-warning");
 await summary("Compare independent shell paths");
 await page.getByText(/Weld toe paths · /).first().click();
 await page.getByText(/Maximum von Mises/).last().scrollIntoViewIfNeeded();
 await pinned();
 await page.getByText(/Weld toe paths · /).first().click();
 assert.equal(end.transfer.length,2);
}
