import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
const root=resolve(process.argv[2]),out=resolve(process.argv[3]);await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
 const p=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});p.setDefaultTimeout(180000);const errors=[];p.on("pageerror",e=>errors.push(String(e)));
 await p.goto(process.env.PIPE_STRESS_BROWSER_URL,{waitUntil:"networkidle"});await p.getByRole("button",{name:"Piping (EI)",exact:true}).click();await p.getByRole("button",{name:"Surge / TMM",exact:true}).click();
 const d=p.getByRole("dialog",{name:/M3 Pulsation/});await d.getByRole("button",{name:"Surface traction",exact:true}).click();
 const panel=d.getByRole("region",{name:"Coherent distributed transient shell"});
 await panel.getByLabel("Import coherent traction history",{exact:true}).setInputFiles(resolve(root,"actual-venturi-reviewed-history.json"));
 await panel.getByLabel("Import transient structural settings",{exact:true}).setInputFiles(resolve(root,"actual-venturi-shell-settings.json"));
 await panel.getByRole("checkbox",{name:/Reviewed synchronous full-patch/}).check();
 await panel.getByRole("button",{name:"Solve coherent transient shell"}).click();
 await panel.getByText("HOLD_DYNAMIC_WELD_FATIGUE_QUALIFICATION",{exact:true}).waitFor();
 const ev=p.waitForEvent("download");await panel.getByRole("button",{name:"Download coherent transient receipt"}).click();
 const r=JSON.parse(await readFile(await (await ev).path(),"utf8")),ref=JSON.parse(await readFile(resolve(root,"actual-venturi-shell-response-8.json"),"utf8"));
 assert.equal(r.points.length,257);assert.equal(r.history.base.loadBasis,"PRESSURE_ONLY");
 let max=0;
 for(const field of ["gauge_u_m","gauge_top_pa","gauge_bottom_pa"]){
  const scale=Math.max(1e-12,...ref.points.flatMap(q=>q[field].flat().map(Math.abs)));
  for(let i=0;i<r.points.length;i++){const x=r.points[i][field].flat(),y=ref.points[i][field].flat();for(let j=0;j<x.length;j++)max=Math.max(max,Math.abs(x[j]-y[j])/scale);}
 }
 assert(max<1e-8);assert.deepEqual(errors,[]);
 await p.screenshot({path:resolve(out,"actual-multiphase-pressure-shell.png")});await writeFile(resolve(out,"actual-pressure-shell-browser.json"),JSON.stringify({status:r.status,points:r.points,sourceConservation:r.sourceConservation,peakScaledParity:max,pageErrors:errors}));
}finally{await browser.close();}
