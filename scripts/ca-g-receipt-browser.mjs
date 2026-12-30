import assert from "node:assert/strict";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
const out=resolve("ca-g-receipt-evidence");await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on("pageerror",e=>errors.push(String(e)));p.setDefaultTimeout(60000);
 await p.goto("http://127.0.0.1:4188/",{waitUntil:"networkidle"});
 await p.getByRole("button",{name:"Piping (EI)",exact:true}).click();
 await p.getByRole("banner").getByRole("button",{name:"+ Blank",exact:true}).click();
 await p.getByRole("button",{name:/OpenFOAM \(V3\)|Live CFD \(V3\)/}).first().click();
 const foam=p.getByRole("dialog",{name:/Vertical 3 Live WSL2 OpenFOAM CFD Daemon/});await foam.waitFor();
 const control=foam.getByLabel("Domain Topology",{exact:true});
 const records=[];
 for(const [domain,path] of [["cavitation_venturi",process.env.VENTURI_RECEIPT_PATH],["stratified_slug_control",process.env.SLUG_RECEIPT_PATH]]){
  await control.selectOption(domain);
  const receipt=JSON.parse(await readFile(path,"utf8"));
  const panel=foam.locator("details[aria-label='Imported multiphase benchmark receipt']");
  if(!(await panel.evaluate(el=>el.open)))await panel.locator("summary").click();
  await panel.getByLabel("Import multiphase benchmark receipt").setInputFiles(path);
  await panel.getByText("PHYSICAL QUALIFICATION HELD",{exact:true}).waitFor();
  if(domain==="cavitation_venturi"){
   const i=receipt.cases.findIndex(c=>c.case==="bubbly_fine");
   assert(i>=0);await panel.getByLabel("Imported benchmark case").selectOption(String(i));
   await panel.getByRole("img",{name:"Imported multiphase station comparison"}).waitFor();
   assert.match(await panel.innerText(),/signed error/);
   if(receipt.cases[i].alphaAudit?.method==="RAW_L1_LIMITER8"){assert.match(await panel.innerText(),/RAW_L1_LIMITER8/);assert.match(await panel.innerText(),/reported caps 0/);assert.match(await panel.innerText(),/raw L1/);}
   const row=receipt.cases[i].records.find(r=>r.errorPct!=null);
   const expected=Number(row.errorPct.toPrecision(5)).toString();
   assert.match(await panel.innerText(),new RegExp("signed error "+expected.replace(".","\\.")+"%"));
   const j=receipt.cases.findIndex(c=>c.trajectoryCompletion===false);
   if(j>=0){await panel.getByLabel("Imported benchmark case").selectOption(String(j));await panel.getByText("Actual comparison unavailable; no plotted result.").waitFor();await panel.getByLabel("Imported benchmark case").selectOption(String(i));}
  } else{
   assert.equal(receipt.numericalCompletion,true);await panel.getByRole("img",{name:"Imported multiphase station comparison"}).waitFor();
   assert.match(await panel.innerText(),/No matched fast fronts/);
  }
  await panel.scrollIntoViewIfNeeded();await p.screenshot({path:resolve(out,domain+".png")});
  records.push({domain,sourceReceipt:path,held:true});
 }
 const panel=foam.locator("details[aria-label='Imported multiphase benchmark receipt']");
 await panel.getByLabel("Import multiphase benchmark receipt").setInputFiles({name:"invalid.json",mimeType:"application/json",buffer:Buffer.from("{}")});
 await panel.getByRole("alert").waitFor();assert.equal(await panel.getByRole("img").count(),0);
 assert.deepEqual(errors,[]);await writeFile(resolve(out,"browser-receipt.json"),JSON.stringify({records,invalidInputRejected:true,errors},null,2));
}finally{await browser.close()}
