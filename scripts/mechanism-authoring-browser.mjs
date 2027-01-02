import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
const out=resolve(process.env.EVIDENCE_DIR??"mechanism-authoring-evidence");await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
const cases=[
 ["aiv_t27",{main_od_mm:300,main_wall_mm:10,branch_od_mm:100,branch_wall_mm:5,span_m:6,length_m:1.5,station_frac:.4,tee_run_takeout_mm:180,tee_branch_takeout_mm:150},4,3,"length_m",2,[[0,0,0],[2.4,0,0],[6,0,0],[2.4,0,1.5]],[[300,10],[300,10],[100,5]]],
 ["multiphase_slug",{od_m:.3,wall_m:.01,span_m:4,outlet_m:3,bend_radius_m:.45,bend_angle_deg:60},3,2,"outlet_m",4,[[0,0,0],[4,0,0],[5.5,0,3*Math.sqrt(3)/2]],[[300,10],[300,10]]],
 ["transient",{pipe_id_m:.25,wall_m:.01,reach_m:10,elev_y_m:3,route_z_m:4,axis_x_sign:-1},2,1,"reach_m",12,[[0,0,0],[-Math.sqrt(75),3,4]],[[270,10]]],
 ["cavitation",{pipe_id_m:.25,wall_m:.01,span_m:4,station_frac:.4,valve_ftf_mm:400,valve_body_od_mm:400},3,2,"station_frac",.6,[[0,0,0],[1.6,0,0],[4,0,0]],[[270,10],[270,10]]],
 ["bs7608_fatigue",{od_mm:300,wall_mm:10,span_m:4,route_z_m:0,elev_y_m:0,axis_x_sign:1},2,1,"span_m",5,[[0,0,0],[4,0,0]],[[300,10]]],
 ["b313_elbow",{od_mm:300,wall_mm:10,span_m:4,outlet_m:3,bend_radius_m:.5,bend_angle_deg:45},3,2,"outlet_m",4,[[0,0,0],[0,4,0],[0,4+3*Math.SQRT1_2,3*Math.SQRT1_2]],[[300,10],[300,10]]],
];
const checks=[],errors=[];const check=(method,name,actual,expected)=>{assert.deepEqual(actual,expected,method+" "+name);checks.push({method,name,pass:true});};
const near=(a,b)=>Math.abs(a-b)<1e-8*Math.max(1,Math.abs(a),Math.abs(b));
try{
 for(const [method,fields,n,s,key,val,expectedPoints,expectedSections] of cases){
  const context=await browser.newContext({viewport:{width:1536,height:960},acceptDownloads:true});
  const page=await context.newPage();page.on("pageerror",e=>errors.push(method+": "+String(e)));
  const b=name=>page.getByRole("button",{name,exact:typeof name==="string"}).first(),tid=id=>page.getByTestId(id).first(),inp=name=>page.getByLabel(name,{exact:true}).first(),click=name=>b(name).click(),tc=id=>tid(id).click();
  const write=async(k,v)=>{const f=tid("geometry-"+k);await f.fill(String(v));await f.press("Enter");};
  const shot=name=>page.screenshot({path:resolve(out,method+"-"+name+".png")});
  const download=async(file,action)=>{const [d]=await Promise.all([page.waitForEvent("download"),action()]);const dest=resolve(out,method+"-"+file);await d.saveAs(dest);return JSON.parse(await readFile(dest,"utf8"));};
  const back=async()=>{if(await b("3D Piping").isVisible())await click("3D Piping");await click("Project");};
  const exp=async(name)=>{await back();return download(name+".json",()=>click("Export network JSON"));};
  const openMethod=async()=>{await click("EI templates");await tc("emp-nav-"+method);};
  try{
   await page.goto(process.env.APP_URL??"http://127.0.0.1:4194/");await click("3D Piping");await inp("Pipe section").waitFor();
   const before=await exp("before");check(method,"blank network",before.segments.length,0);
   await openMethod();await tc("start-blank-btn");await tc("subtab-2d");
   for(const [k,v] of Object.entries(fields))await write(k,v);
   if(method==="b313_elbow")await inp("Bend Local Plane").selectOption("YZ");
   await page.getByText(/Explicit geometry ready for transfer review/).first().waitFor();
   await shot("draft");await tc("subtab-3d");await shot("local-preview");
   await tc("insert-3d-btn");await page.getByRole("region",{name:"Transfer review"}).waitFor();await shot("review");await tc("confirm-transfer-btn");
   await page.getByText(/Inserted explicit local geometry/).first().waitFor();const authored=await exp("authored");
   check(method,"node count",authored.nodes.length,n);check(method,"segment count",authored.segments.length,s);
   check(method,"independent hand points",authored.nodes.every((p,j)=>p.positionM.every((x,k)=>near(x,expectedPoints[j][k]))),true);
   check(method,"independent section dimensions",authored.segments.every((p,j)=>near(p.outerDiameterMm,expectedSections[j][0])&&near(p.wallThicknessMm,expectedSections[j][1])),true);
   if(method==="aiv_t27")check(method,"explicit installed tee dimensions",[authored.nodes[1].installed.sizeMm,authored.nodes[1].installed.branchMm],[180,150]);
   if(method==="multiphase_slug"||method==="b313_elbow")check(method,"explicit installed radius",authored.nodes[1].installed.sizeMm,method==="multiphase_slug"?450:500);
   if(method==="cavitation")check(method,"explicit valve dimensions",[authored.nodes[1].installed.sizeMm,authored.nodes[1].installed.bodyOdMm],[400,400]);
   await click("3D Model");
   const rendered=page.getByText(/THREE-MSAA.* · [1-9][\d,]* tris/).first();await rendered.waitFor({timeout:30000});
   check(method,"common canvas rendered positive mesh triangles",/ · [1-9][\d,]* tris/.test(await rendered.innerText()),true);await click("Fit");await page.waitForTimeout(350);await shot("common-canvas");await back();
   await openMethod();await tc("subtab-2d");await inp("Source segment").selectOption(authored.segments[0].id);await tc("link-model-btn");
   await tid("push-3d-btn").waitFor();check(method,"reverse link field",Number(await tid("geometry-"+key).inputValue()),fields[key]);
   await tc("push-3d-btn");await page.getByText(/No geometry change/).first().waitFor();check(method,"no-op exact network",await exp("noop"),authored);
   await openMethod();await tc("subtab-2d");await write(key,val);await tc("push-3d-btn");await page.getByText(/Updated bound local geometry/).first().waitFor();
   const edited=await exp("edited");check(method,"geometry change preserves all service and segment identities",edited.segments,authored.segments);
   check(method,"node identity",edited.nodes.map(x=>x.id),authored.nodes.map(x=>x.id));check(method,"actual edited coordinates changed",JSON.stringify(edited.nodes)!==JSON.stringify(authored.nodes),true);
   await click("Undo");check(method,"undo exact",await exp("undo"),authored);await click("Redo");check(method,"redo exact",await exp("redo"),edited);
   await openMethod();await tc("link-model-btn");await inp("Source segment").selectOption(authored.segments[0].id);await tc("link-model-btn");await tc("subtab-2d");
   check(method,"3D→2D edited value",Number(await tid("geometry-"+key).inputValue()),val);await shot("linked-edited");
   await back();const saved=await download("project.g3d.json",()=>b(/^Save/).click());check(method,"saved geometry exact",saved.engineering.pipingNetwork,edited);
   await page.locator('input[type=file][accept*=".g3d"]').setInputFiles(resolve(out,method+"-project.g3d.json"));await page.getByText(/^Opened /).first().waitFor();check(method,"reopened geometry exact",await exp("reopened"),edited);
  }catch(e){checks.push({method,name:"browser failure",pass:false,error:String(e)});console.error(method,e);await shot("failure").catch(()=>{});throw e;}
  finally{await context.close();}
 }
 check("global","zero page errors",errors,[]);
}catch(e){process.exitCode=1;}
finally{await writeFile(resolve(out,"results.json"),JSON.stringify({checks,errors,browser:browser.version()},null,2));await browser.close();}
