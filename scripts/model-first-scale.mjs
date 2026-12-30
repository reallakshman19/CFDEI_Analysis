// UI capacity control only. Preserve the dimensions of an authored native project.
// Run after A, using the same production URL. Do not count generated routes as designer work.
import {readFile,writeFile} from "node:fs/promises";
import {chromium} from "playwright";
import assert from "node:assert/strict";
const dir=process.env.EVIDENCE_DIR;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
const original=JSON.parse(await readFile(dir+"/A-1366-1-current.g3d.json","utf8"));
const sample=original.engineering.pipingNetwork;
const network=n=>{
  const nodes=Array.from({length:n+1},(_,i)=>{
    const row=Math.floor(i/100);
    return {id:"point-"+i,label:"Point "+i,kind:"free",positionM:[row%2?99-i%100:i%100,0,row]};
  });
  nodes[0]={...nodes[0],kind:"anchor",supports:[{id:"anchor-0",family:"ANCHOR"}]};
  const segments=nodes.slice(1).map((pt,i)=>({...sample.segments[0],startNodeId:nodes[i].id,endNodeId:pt.id,id:"pipe-"+i,label:"Line "+i}));
  return {id:"size-"+n,name:"Generated capacity control · "+n,nodes,segments};
};
async function run(n){
 const net=network(n),key=dir+"/size-"+n;
 const path=key+".g3d.json";
 await writeFile(path,JSON.stringify({...original,engineering:{pipingNetwork:net,pipingRevision:1}}));
 const page=await browser.newPage({viewport:{width:1366,height:768}});
 const errors=[];page.on("pageerror",e=>errors.push(String(e)));
 page.setDefaultTimeout(60000);
 await page.addInitScript(()=>{
   const gl=WebGL2RenderingContext.prototype,draw=gl.drawElementsInstanced;
   window.frames=[];
   gl.drawElementsInstanced=function(...args){
     if(args[4]>=500)window.frames.push(performance.now());
     return draw.apply(this,args);
   };
   const lines=gl.drawArrays;
   gl.drawArrays=function(...args){
     if(args[0]===this.LINES&&args[2]>=1000)window.frames.push(performance.now());
     return lines.apply(this,args);
   };
   document.addEventListener("click",e=>{
     if(e.target.matches(".mf-item")){
       const t=performance.now();
       requestAnimationFrame(()=>requestAnimationFrame(()=>{window.selection=performance.now()-t;}));
     }
   },true);
 });
 try{
   const button=name=>page.getByRole("button",{name,exact:true}).first();
   const open=async f=>{
     await button("Project").click();
     const [c]=await Promise.all([page.waitForEvent("filechooser"),button("Open project or UXML").click()]);
     await c.setFiles(f);
   };
   const start=performance.now();
   await page.goto(process.env.APP_URL);await button("3D Piping").click();
   const ready=performance.now();
   await open(path);
   await button("Tree ("+(n+1)+")").waitFor();
   await button("Fit").click();await page.waitForFunction(()=>window.frames.length>0);
   const loaded=performance.now();
   await button("Centerlines").click();
   await page.evaluate(()=>{window.frames=[];});
   const times=[];
   for(let i=0;i<20;i++){
     const j=(n-1-37*i);
     await button("Tree ("+(n+1)+")").click();
     await page.getByLabel("Find model item").fill("pipe-"+j);
     await page.evaluate(()=>{window.selection=null;});
     await page.locator('.mf-item[title="pipe-'+j+'"]').click();
     await page.waitForFunction(()=>window.selection!=null);
     assert.equal(await page.locator(".mf-panel .mf-note").first().innerText(),"Line "+j);
     times.push(await page.evaluate(()=>window.selection));
   }
   const c=page.locator("canvas").first(),b=await c.boundingBox(),x=b.x+b.width*.48,y=b.y+b.height*.44;
   await page.screenshot({path:key+".png"});
   await page.mouse.move(x,y);await page.mouse.down();
   await page.evaluate(()=>{window.frames=[];});
   const t=performance.now();
   for(let i=0;i<60;i++)await page.mouse.move(x+120*Math.sin(i*.1),y+50*Math.sin(i*.2));
   await page.mouse.up();
   const totalMs=performance.now()-t;
   const stats=await page.evaluate(()=>{
     const gl=document.querySelector("canvas").getContext("webgl2"),ext=gl.getExtension("WEBGL_debug_renderer_info");
     return {frames:window.frames,heapBytes:performance.memory.usedJSHeapSize,gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)};
   });
   const [dl]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:/^Save/}).first().click()]);
   await dl.saveAs(key+"-saved.g3d.json");
   const actual=JSON.parse(await readFile(await dl.path(),"utf8")).engineering.pipingNetwork;
   assert.deepEqual(actual,net);assert.deepEqual(errors,[]);
   await open(key+"-saved.g3d.json");
   await page.waitForTimeout(1200);
   await button("Project").click();
   const [again]=await Promise.all([page.waitForEvent("download"),button("Export network JSON").click()]);
   const reopened=JSON.parse(await readFile(await again.path(),"utf8"));
   assert.deepEqual(reopened,net);assert.deepEqual(errors,[]);
   const row={n,view:"centerlines",initMs:ready-start,loadFitMs:loaded-ready,times,p95:times.slice().sort((a,b)=>a-b)[18],...stats,totalMs,
     frameRate:stats.frames.length*1000/totalMs,errors,exact:true,version:browser.version()};
   await writeFile(key+".json",JSON.stringify(row));console.log(n,row.p95,row.frameRate,row.gpu);
 }catch(e){await page.screenshot({path:key+"-error.png"});console.log(errors,String(e).slice(0,500));process.exitCode=1;}
 finally{await page.close();}
}
try{for(const n of [1000,10000])await run(n);}finally{await browser.close();}
