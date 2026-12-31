import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
const root=resolve(process.argv[2]),out=resolve("ca-f-solid-browser-evidence");await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});page.setDefaultTimeout(180000);const errors=[];page.on("pageerror",e=>errors.push(String(e)));
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL,{waitUntil:"networkidle"});await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();await page.getByRole("button",{name:"Surge / TMM",exact:true}).click();
 const modal=page.getByRole("dialog",{name:/M3 Pulsation/});await modal.getByRole("button",{name:"Surface traction",exact:true}).click();
 const p=modal.getByLabel("Direct Tet10 physical weld transient",{exact:true});await p.locator("summary").click();
 await p.getByLabel("Import reviewed solid transient setup").setInputFiles(resolve(root,"solid-browser-setup.json"));
 await p.getByRole("checkbox",{name:/Reviewed mesh identity/}).check();await p.getByRole("button",{name:"Solve direct Tet10 transient"}).click();
 await p.getByText("HOLD_DYNAMIC_WELD_DESIGN_QUALIFICATION",{exact:true}).waitFor();
 const dl=page.waitForEvent("download");await p.getByRole("button",{name:"Download signed solid transient receipt"}).click();const receipt=JSON.parse(await readFile(await(await dl).path(),"utf8"));
 const native=JSON.parse(await readFile(resolve(root,"fillet_h2/dynamic-native-2.json"),"utf8"));
 assert.equal(receipt.points.length,native.points.length);assert(Math.abs(receipt.mass_kg-native.mass_kg)<1e-10);
 let max=0,den=0;for(let i=0;i<native.points.length;i++){assert(Math.abs(receipt.points[i].time_s-native.points[i].time_s)<1e-12);for(let j=0;j<2;j++)for(let k=0;k<6;k++){max=Math.max(max,Math.abs(receipt.points[i].signed_gauge_stress_pa[j][k]-native.points[i].signed_gauge_stress_pa[j][k]));den=Math.max(den,Math.abs(native.points[i].signed_gauge_stress_pa[j][k]))}}
 assert(max/den<1e-6);await p.getByLabel("Solid signed gauge").selectOption("1");await page.screenshot({path:resolve(out,"solid-signed-history.png")});
 await p.getByRole("checkbox",{name:/Reviewed mesh identity/}).uncheck();assert.equal(await p.getByRole("button",{name:"Download signed solid transient receipt"}).count(),0);
 const wet=modal.getByLabel("Wet straight-pipe modal control",{exact:true});
 await wet.locator("summary").click();await wet.getByLabel("Axial elements",{exact:true}).fill("60");await wet.getByRole("checkbox",{name:/Investigate objective drilling/}).check();await wet.getByRole("checkbox",{name:/Reviewed fully filled straight-pipe/}).check();
 await wet.getByRole("button",{name:"Solve wet and dry straight pipe"}).click();await wet.getByText("HOLD_GENERAL_FSI_AND_PHYSICAL_DAMPING",{exact:true}).waitFor();
 const dlw=page.waitForEvent("download");await wet.getByRole("button",{name:"Download wet modal receipt"}).click();const wetResult=JSON.parse(await readFile(await(await dlw).path(),"utf8"));
 assert.equal(wetResult.method,"MITC4_OBJECTIVE_DRILLING_EQUIVALENT_FLUID_MASS");assert.equal(wetResult.beam.elements,60);assert(wetResult.firstWetVsHandPct<5&&wetResult.beam.wetErrorPct<1);
 await page.screenshot({path:resolve(out,"wet-objective-control.png")});
 assert.equal(errors.length,0);await writeFile(resolve(out,"solid-browser-receipt.json"),JSON.stringify({maxPeakScaledRelativeError:max/den,pageErrors:errors,receipt,wetResult}));
}finally{await browser.close()}
