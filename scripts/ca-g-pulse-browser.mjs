import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
const out=resolve(process.argv[2]??"ca-g-pulse-browser");await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});page.setDefaultTimeout(180000);
const errors=[];page.on("pageerror",e=>errors.push(String(e)));
const close=(a,b,tol=1e-10)=>assert(Math.abs(a-b)<=tol,[a,b,tol]);
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL,{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();await page.getByRole("button",{name:"Surge / TMM",exact:true}).click();
 const modal=page.getByRole("dialog",{name:/M3 Pulsation/});await modal.getByRole("button",{name:"Surface traction",exact:true}).click();
 const p=modal.getByLabel("Signed pressure pulse and impulse transfer",{exact:true});await p.locator("summary").click();
 let prior;
 for(const [tag,orientation,origin] of [["positive","1","0"],["reverse","-1","0.1"]]){
  await p.getByLabel("Pulse face orientation").selectOption(orientation);await p.getByLabel("Pulse origin X").selectOption(origin);
  await p.getByRole("button",{name:"Load 1 kPa triangular control"}).click();await p.getByRole("checkbox",{name:/Reviewed pressure basis/}).check();
  await p.getByRole("button",{name:"Solve beam, shell and Tet10 coupon"}).click();
  await p.getByText("HOLD_MULTIPHASE_SOURCE_AND_FATIGUE",{exact:true}).waitFor();
  const dl=page.waitForEvent("download");await p.getByRole("button",{name:"Download pulse transfer receipt"}).click();
  const r=JSON.parse(await readFile(await(await dl).path(),"utf8"));
  close(r.audit.targetImpulseNs[1],.02*Number(orientation));close(r.audit.targetMomentImpulseNms[2],.02*(.25-Number(origin))*Number(orientation));
  assert.equal(r.beam.points.length,33);assert.equal(r.shell.points.length,65);assert.equal(r.solid.points.length,33);
  assert(r.solid.mass_kg>0);close(r.solid.mass_kg,2.355,1e-8);
  if(process.env.CA_G_PULSE_DIRECT){
   const direct=JSON.parse(await readFile(resolve(process.env.CA_G_PULSE_DIRECT,`wasm-${orientation}-32.json`),"utf8"));
   for(const [method,field] of [["shell","gauge_u_m"],["shell","gauge_top_pa"],["shell","gauge_bottom_pa"],["solid","gauge_displacement_m"],["solid","signed_gauge_stress_pa"]]){
    const scale=Math.max(1e-12,...direct[method].points.flatMap(q=>q[field].flat().map(Math.abs)));
    for(let i=0;i<r[method].points.length;i++){const x=r[method].points[i][field].flat(),y=direct[method].points[i][field].flat();for(let j=0;j<x.length;j++)close(x[j],y[j],1e-8*scale+1e-12);}
   }
  }
  for(const [key,field] of [["beam","relativeResidual"],["shell","relative_equation_residual"],["solid","relative_residual"]])assert(Math.max(...r[key].points.map(p=>p[field]))<1e-6);
  // Opposite face orientation can change shell signed local tangent axes. Global gauge
  // displacements and solid global signed tensors must reverse, not merely peak magnitude.
  if(prior){
   r.beam.points.forEach((x,i)=>close(x.tipYDisplacementM,-prior.beam.points[i].tipYDisplacementM));
   for(const [method,field] of [["shell","gauge_u_m"],["solid","gauge_displacement_m"],["solid","signed_gauge_stress_pa"]]){
    const scale=Math.max(1e-12,...prior[method].points.flatMap(q=>q[field].flat().map(Math.abs)));
    for(let i=0;i<r[method].points.length;i++){
     const a=r[method].points[i][field].flat(),b=prior[method].points[i][field].flat();
     for(let j=0;j<a.length;j++)close(a[j],-b[j],1e-8*scale+1e-12);
    }
   }
  }else prior=r;
  await page.screenshot({path:resolve(out,tag+".png")});await writeFile(resolve(out,tag+".json"),JSON.stringify({receipt:r,pageErrors:errors}));
  await p.getByRole("checkbox",{name:/Reviewed pressure basis/}).uncheck();assert.equal(await p.getByRole("button",{name:"Download pulse transfer receipt"}).count(),0);
 }
 // User-supplied histories never obtain structural fixture authority.
 await p.getByLabel("Pulse source JSON").fill(JSON.stringify(prior.shell.history));
 await p.getByRole("checkbox",{name:/Reviewed pressure basis/}).check();
 assert(await p.getByRole("button",{name:"Solve beam, shell and Tet10 coupon"}).isDisabled());
 await p.getByRole("button",{name:"Audit signed impulse"}).click();await p.getByText("HOLD_MULTIPHASE_SOURCE_AND_FATIGUE",{exact:true}).waitFor();
 await p.getByLabel("Pulse source JSON").fill("{}");await p.getByRole("checkbox",{name:/Reviewed pressure basis/}).check();
 await p.getByRole("button",{name:"Audit signed impulse"}).click();await p.getByRole("alert").waitFor();
 assert.equal(errors.length,0);
}finally{await browser.close()}
