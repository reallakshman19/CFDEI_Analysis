// Pass native .g3d.json paths for source runs (500+ spans). Without paths, measure generated capacity controls.
// Run after A, using the same production URL. Do not count generated routes as designer work.
import {readFile,writeFile} from "node:fs/promises";
import {chromium} from "playwright";
import assert from "node:assert/strict";
const dir=process.env.EVIDENCE_DIR;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:process.env.NATIVE_GPU?["--enable-gpu"]:["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
const direct=!!process.env.DIRECT_ID;
const files=process.argv.slice(2);
const original=files.length?null:JSON.parse(await readFile(dir+"/A-1366-1-current.g3d.json","utf8"));
const sample=original?.engineering.pipingNetwork;
const network=n=>{
  const nodes=Array.from({length:n+1},(_,i)=>{
    const row=Math.floor(i/100);
    return {id:"point-"+i,label:"Point "+i,kind:"free",positionM:[row%2?99-i%100:i%100,0,row]};
  });
  nodes[0]={...nodes[0],kind:"anchor",supports:[{id:"anchor-0",family:"ANCHOR"}]};
  const segments=nodes.slice(1).map((pt,i)=>({...sample.segments[0],startNodeId:nodes[i].id,endNodeId:pt.id,id:"pipe-"+i,label:"Line "+i}));
  return {id:"size-"+n,name:"Generated capacity control · "+n,nodes,segments};
};
async function run(n,source,i){
 const doc=source?JSON.parse(await readFile(source,"utf8")):null;
 const net=doc?doc.engineering.pipingNetwork:network(n);
 n=net.segments.length;
 const key=dir+(source?"/source-"+i+"-":"/size-")+n;
 const chosen=[];
 const path=key+".g3d.json";
 await writeFile(path,JSON.stringify(doc??{...original,engineering:{pipingNetwork:net,pipingRevision:1}}));
 const page=await browser.newPage({viewport:{width:1366,height:768}});
 const errors=[];page.on("pageerror",e=>errors.push(String(e)));
 page.setDefaultTimeout(60000);
 await page.addInitScript(()=>{
   const gl=WebGL2RenderingContext.prototype,draw=gl.drawElementsInstanced;
   window.frames=[];
   let last=-1;
   const record=()=>{
     const now=document.timeline.currentTime;
     if(now!==last){last=now;window.frames.push(performance.now());}
   };
   gl.drawElementsInstanced=function(...args){
     if(args[4]>0){window.instances=args[4];record();}
     return draw.apply(this,args);
   };
   const lines=gl.drawArrays;
   gl.drawArrays=function(...args){
     if(args[0]===this.LINES&&args[2]===2*window.instances)record();
     return lines.apply(this,args);
   };
   document.addEventListener("input",e=>{
     if(["Find model item","Jump to ID"].includes(e.target.getAttribute("aria-label"))){
       const start=performance.now();
       requestAnimationFrame(()=>requestAnimationFrame(()=>{window.searchMs=performance.now()-start;}));
     }
   },true);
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
   await button("Tree ("+net.nodes.length+")").waitFor();
   await button("Fit").click();await page.waitForFunction(()=>window.frames.length>0);
   const loaded=performance.now();
   const joined=!!process.env.JOIN_RUNS;
   if(joined)await button("Join straight runs").click();
   if(!source)await page.waitForFunction(count=>window.instances===count,joined?n/50:n);
   async function orbit(mode){
   const c=page.locator("canvas").first(),b=await c.boundingBox(),x=b.x+b.width*.48,y=b.y+b.height*.44;
   await page.screenshot({path:key+"-"+mode+".png"});
   await page.mouse.move(x,y);await page.mouse.down();
   await page.evaluate(()=>{window.frames=[];});
   const t=performance.now();
   for(let i=0;i<60;i++)await page.mouse.move(x+120*Math.sin(i*.1),y+50*Math.sin(i*.2));
   await page.mouse.up();
   const totalMs=performance.now()-t;
   const stats=await page.evaluate(()=>{
     const gl=document.querySelector("canvas").getContext("webgl2"),ext=gl.getExtension("WEBGL_debug_renderer_info");
     return {frames:window.frames,instances:window.instances,heapBytes:performance.memory.usedJSHeapSize,gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)};
   });
   assert.ok(stats.frames.length>0);
   return {...stats,totalMs,frameRate:stats.frames.length*1000/totalMs};
   }
   const solid=process.env.SOLID_RATIO||"native";
   if(solid!=="native"){
     await page.getByLabel("Solid rendering").selectOption(solid);
     await page.waitForFunction(r=>{const c=document.querySelector("canvas");return Math.abs(c.width-r*c.clientWidth)<2},Number(solid));
   }
   const full=await orbit("full");
   await button("Fit").click();
   await button("Centerlines").click();
   const ratio=process.env.RATIO||"0.5";
   await page.getByLabel("Centerline resolution").selectOption(ratio);
   await page.waitForFunction(r=>{const c=document.querySelector("canvas");return Math.abs(c.width-r*c.clientWidth)<2},Number(ratio));
   const stats=await orbit("lines");
   await page.evaluate(()=>{window.frames=[];});
   if(direct)await button("3D Model").click();
   const times=[],searchTimes=[];
   for(let i=0;i<100;i++){
     const j=n-1-Math.floor(i*n/100),item=net.segments[j];chosen.push(item.id);
     if(!direct)await button("Tree ("+net.nodes.length+")").click();
     await page.evaluate(()=>{window.searchMs=null;});
     await page.getByLabel(direct?"Jump to ID":"Find model item").fill((!direct&&process.env.EXACT_ID?"=":"")+item.id);
     await page.waitForFunction(()=>window.searchMs!=null);
     searchTimes.push(await page.evaluate(()=>window.searchMs));
     await page.evaluate(()=>{window.selection=null;});
     const title=await page.evaluate(id=>CSS.escape(id),item.id);
     await page.locator(".mf-item[title="+title+"]").click();
     await page.waitForFunction(()=>window.selection!=null);
     assert.equal(await page.locator(".mf-panel .mf-note").first().innerText(),item.label);
     times.push(await page.evaluate(()=>window.selection));
   }
   if(direct)await page.screenshot({path:key+"-direct.png"});
   const [dl]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:/^Save/}).first().click()]);
   await dl.saveAs(key+"-saved.g3d.json");
   const actual=JSON.parse(await readFile(await dl.path(),"utf8")).engineering.pipingNetwork;
   assert.deepEqual(actual,net);assert.deepEqual(errors,[]);
   await page.reload();
   await button("3D Piping").click();
   await button("Tree (1)").waitFor();
   await open(key+"-saved.g3d.json");
   await button("Tree ("+net.nodes.length+")").waitFor();
   await button("Project").click();
   const [again]=await Promise.all([page.waitForEvent("download"),button("Export network JSON").click()]);
   const reopened=JSON.parse(await readFile(await again.path(),"utf8"));
   assert.deepEqual(reopened,net);assert.deepEqual(errors,[]);
   assert.equal(new Set(chosen).size,100);
   const row={n,direct,solid,joined,chosen,searchTimes,exactSearch:!!process.env.EXACT_ID,generated:!source,view:"centerlines",initMs:ready-start,loadFitMs:loaded-ready,times,p95:times.slice().sort((a,b)=>a-b)[94],...stats,full,ratio,errors,exact:true,version:browser.version()};
   await writeFile(key+".json",JSON.stringify(row));console.log(n,row.p95,row.frameRate,row.gpu);
 }catch(e){await page.screenshot({path:key+"-error.png"});console.log(errors,String(e).slice(0,500));process.exitCode=1;}
 finally{await page.close();}
}
try{
 if(files.length){for(const [i,path] of files.entries())await run(0,path,i);}
 else for(const n of [1000,10000])await run(n);
}finally{await browser.close();}
