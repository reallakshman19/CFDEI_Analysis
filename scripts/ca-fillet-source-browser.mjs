import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
const root=resolve(process.argv[2]),out=resolve("fillet-browser-evidence");await mkdir(out,{recursive:true});
const file=resolve(root,"actual-fillet-gauge-source.json"),actual=JSON.parse(await readFile(resolve(root,"actual-fillet-gauge-reference.json"),"utf8"));
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});const errors=[];page.on("pageerror",e=>errors.push(String(e)));page.setDefaultTimeout(60000);
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL||"http://127.0.0.1:4188/",{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();await page.getByRole("button",{name:"Surge / TMM",exact:true}).click();const fluid=page.getByRole("dialog",{name:/M3 Pulsation/});
 await fluid.getByRole("button",{name:"Weld gauge",exact:true}).click();const weld=fluid.getByRole("region",{name:"Signed local weld gauge extrapolation"});
 await weld.getByLabel("Import signed weld gauge JSON",{exact:true}).setInputFiles(file);
 const raw=await readFile(file,"utf8");await page.waitForFunction(w=>document.querySelector('textarea[aria-label="Signed weld gauge source JSON"]')?.value===w,raw);
 await weld.getByRole("checkbox",{name:/Reviewed physical toe/}).check();await weld.getByRole("button",{name:"Extrapolate signed weld gauge"}).click();await weld.getByText("HOLD_WELD_FATIGUE_QUALIFICATION",{exact:true}).waitFor();
 const dl=page.waitForEvent("download");await weld.getByRole("link",{name:"Download signed weld gauge receipt"}).click();const r=JSON.parse(await readFile(await(await dl).path(),"utf8"));
 assert.deepEqual(r.source,{...JSON.parse(raw),reviewConfirmed:true});assert(Math.abs(r.signedToePa-actual.signedToePa)<1e-6+1e-10*Math.abs(actual.signedToePa));assert.equal(errors.length,0);
 await page.screenshot({path:resolve(out,"actual-fillet-signed-gauge.png")});await writeFile(resolve(out,"actual-fillet-signed-gauge-receipt.json"),JSON.stringify({result:r,comparison:actual,errors},null,2));
}finally{await browser.close();}
