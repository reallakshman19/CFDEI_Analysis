import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
const input=resolve(process.argv[2]),out=resolve(process.argv[3]??"ca-g02-browser-evidence");
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
page.setDefaultTimeout(120000);
const errors=[];page.on("pageerror",e=>errors.push(String(e)));
try{
 await page.goto(process.env.PIPE_STRESS_BROWSER_URL,{waitUntil:"networkidle"});
 await page.getByRole("button",{name:"Piping (EI)",exact:true}).click();
 await page.getByRole("button",{name:"Surge / TMM",exact:true}).click();
 const modal=page.getByRole("dialog",{name:/M3 Pulsation/});
 await modal.getByRole("button",{name:"Cavitation / flash",exact:true}).click();
 const panel=modal.getByRole("region",{name:"Compressible cavity control",exact:true});
 for(const c of [{name:"planar",load:"Load planar RH front control",status:"WITHIN_CONTROL_ONLY",file:"planar-front-qualification.json",index:1},{name:"radial",load:"Load radial implosion control",status:"EXPLORATORY_COLLAPSE_HOLD",file:"radial-collapse-qualification.json",index:0}]){
  const expected=JSON.parse(await readFile(resolve(input,c.file),"utf8"))[c.index];
  await panel.getByRole("button",{name:c.load}).click();
  await panel.getByRole("button",{name:"Solve compressible FV control"}).click();
  await panel.getByRole("alert").waitFor(); // actual unreviewed guard
  await panel.getByRole("checkbox",{name:/Reviewed symmetry/}).check();
  await panel.getByRole("button",{name:"Solve compressible FV control"}).click();
  await panel.getByText(c.status,{exact:true}).waitFor();
  const dl=page.waitForEvent("download");await panel.getByRole("link",{name:"Download signed-basis cavity control receipt"}).click();
  const actual=JSON.parse(await readFile(await(await dl).path(),"utf8"));
  assert.equal(actual.history.length,expected.history.length);assert.equal(actual.status,expected.status);
  let worst=0;
  for(let i=0;i<actual.history.length;i++)for(let j=0;j<actual.probesM.length;j++){
   const a=actual.history[i].absolutePressurePa[j],b=expected.history[i].absolutePressurePa[j];
   worst=Math.max(worst,Math.abs(a-b)/Math.max(1,Math.abs(b)));
  }
  assert(worst<1e-9,["browser/reference pressure parity",worst]);
  await page.screenshot({path:resolve(out,c.name+".png")});
  await writeFile(resolve(out,c.name+".json"),JSON.stringify({actual,worstRelative:worst,errors},null,2));
  await panel.getByRole("checkbox",{name:/Reviewed symmetry/}).uncheck();
  await panel.getByText(/Result stale/).waitFor();
  assert.equal(await panel.getByRole("link",{name:"Download signed-basis cavity control receipt"}).count(),0);
 }
 assert.equal(errors.length,0);
}finally{await browser.close();}
