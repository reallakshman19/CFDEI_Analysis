import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
const input=resolve(process.argv[2]),out=resolve("dynamic-browser-evidence");await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});page.setDefaultTimeout(120000);
const errors=[];page.on("pageerror",e=>errors.push(String(e)));
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL,{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();await page.getByRole("button",{name:"Surge / TMM",exact:true}).click();
 const modal=page.getByRole("dialog",{name:/M3 Pulsation/});await modal.getByRole("button",{name:"Surface traction",exact:true}).click();
 const p=modal.getByRole("region",{name:"Coherent distributed transient shell"});
 for(const name of ["coupon","actual"]){
  const dir=resolve(input,name),expected=JSON.parse(await readFile(resolve(dir,"native.json"),"utf8"));
  await p.getByLabel("Import coherent traction history",{exact:true}).setInputFiles(resolve(dir,"history.json"));await p.getByLabel("Import transient structural settings",{exact:true}).setInputFiles(resolve(dir,"settings.json"));
  await p.getByRole("checkbox",{name:/Reviewed synchronous full-patch source/}).check();
  await p.getByRole("button",{name:"Solve coherent transient shell",exact:true}).click();
  await p.getByText("HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION",{exact:true}).waitFor();
  const ev=page.waitForEvent("download");await p.getByRole("button",{name:"Download coherent transient receipt"}).click();
  const r=JSON.parse(await readFile(await(await ev).path(),"utf8"));assert.equal(r.points.length,expected.points.length);
  let worst=0;for(const field of ["gauge_u_m","gauge_top_pa","gauge_bottom_pa"]){
   const peak=expected.points[0][field].map((v,j)=>v.map((_,k)=>Math.max(...expected.points.map(q=>Math.abs(q[field][j][k])))));
   for(let i=0;i<r.points.length;i++)for(let j=0;j<peak.length;j++)for(let k=0;k<3;k++){
    const a=r.points[i][field][j][k],b=expected.points[i][field][j][k],tol=field==="gauge_u_m"?1e-12:1e-3;
    assert(Math.abs(a-b)<=tol+peak[j][k]*1e-4,[name,field,i,j,k,a,b]);worst=Math.max(worst,Math.abs(a-b)/Math.max(tol,peak[j][k]));}
  }
  assert.equal(errors.length,0);await page.screenshot({path:resolve(out,name+".png")});await writeFile(resolve(out,name+".json"),JSON.stringify({receipt:r,worstPeakScaledRelative:worst,pageErrors:errors}));
 }
}finally{await browser.close()}
