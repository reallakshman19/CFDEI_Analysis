import assert from "node:assert/strict";
export async function service({page,click,choose,fill,download,shot,save,checks,summary,selectNode}){
 await click("Analysis");await choose("Study type","assembly");
 await fill("Load & mass reference","Explicit combined-load control, inclusive masses");
 await choose("Assembly grade","SA_106_B");await fill("Table temperature · °C",200);
 await choose("Assembly study","service");await choose("Pressure transfer","cut");
 await page.getByLabel("External N-7").check();
 await summary("Component and support records");await fill("Catalog revision","R1");
 const file=JSON.parse(await download("Export reviewed catalog","catalog.json"));
 assert.equal(file.geometry.parts.length,6);assert.equal(file.geometry.supports.length,3);
 const upload=record=>page.getByLabel("Import reviewed catalog").setInputFiles({name:"catalog.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(record))});
 await fill("N-5 Mass kg",81);
 await upload({...file,revision:"R2"});await page.getByText(/Revision mismatch/).waitFor();
 const moved=structuredClone(file);moved.geometry.parts[1].body.offset[1]=.1;
 await upload(moved);await page.getByText(/Geometry or support laws changed/).waitFor();
 assert.equal(await page.getByLabel("N-5 Mass kg").inputValue(),"81");
 await upload(file);await page.getByText(/Applied reviewed catalog/).waitFor();
 assert.equal(await page.getByLabel("N-5 Mass kg").inputValue(),"80");
 await summary("Component and support records");
 await fill("Gauges · MPa","0,1,2");await fill("Temperature rises · K","0,110");
 await choose("Service boundaries","both");await click("Store assembly inputs");await save("service");
 await click("Analysis");await choose("Study type","assembly");
 await page.getByRole("checkbox",{name:/I reviewed the service/}).check();await shot("service-inputs");
 await click("Run service combinations");await page.getByRole("button",{name:"Export service matrix"}).waitFor({timeout:90000});
 const m=JSON.parse(await download("Export service matrix","matrix.json"));
 assert.equal(m.rows.length,12);
 for(const r of m.rows){
   assert.ok(r.service,r.issue);const {check,response}=r.service;
   assert.ok(Math.max(check.forcePct,check.momentPct)<1);
   assert.equal(response.rigidBodyPortLoads.length,7);
   const p=r.case.thrust==="cut"?r.case.gauge:0;
   assert.ok(Math.abs(response.supportReactions[0].forceN[0]-p*1e6*Math.PI*.15408**2/4)<1e-4);
   assert.equal(r.input.sources.catalog,"linked");
 }
 await choose("Service case","11");await choose("Probe","0");
 await download("Export signed reactions","on-pipe.csv");await shot("service");
 await click("On support");await download("Export signed reactions","on-support.csv");
 await summary("Axial stress · tension positive");await shot("axial");
 checks.push({cases:m.rows.length,maxPct:Math.max(...m.rows.map(r=>r.service.check.forcePct))});
 for(const axis of ["+Y","-Y","+Z","-Z"]){
   await click("3D Model");await selectNode(7);await summary("Supports & attachments");
   await choose("Local up",axis);await click("Bind rest + guide");
   await click("Analysis");await choose("Study type","assembly");await choose("Assembly study","native");
   await summary("Component and support records");
   if(axis!=="+Y"){
     await upload(file);await page.getByText(/Geometry or support laws changed/).waitFor();
   }
   await click("Accept current values as manual");await summary("Component and support records");
   await fill("Gauge · MPa",1);await fill("OCC Fx · N",-1300);await fill("OCC Fy · N",-1800);await fill("OCC Fz · N",3500);
   await page.getByRole("checkbox",{name:/I reviewed axial/}).check();await click("Solve assembly");
   await page.getByRole("button",{name:"Export assembly results"}).waitFor();
   const r=JSON.parse(await download("Export assembly results","frame-"+axis+".json"));
   assert.equal(r.sources.supports.length,3);assert.ok(r.checks.every(c=>Math.max(c.forcePct,c.momentPct)<1));
   checks.push({axis,forces:r.response.result.caseResults[2].supportReactions.map(s=>s.forceN)});
   await shot("frame-"+axis);
 }
}
export async function reopenService(args,path){
 const {click,page}=args;
 await click("Project");
 const [file]=await Promise.all([page.waitForEvent("filechooser"),click("Open project or UXML")]);
 await file.setFiles(path);await page.getByRole("button",{name:"Tree (9)",exact:true}).waitFor();
 return args.paths?args.paths():service(args);
}

export async function contactTrial({page,click,choose,fill,download,shot,checks},out){
 await click("Project");
 const [file]=await Promise.all([page.waitForEvent("filechooser"),click("Open project or UXML")]);
 await file.setFiles(out+"/P-1366-1-with-inputs.g3d.json");
 await page.getByRole("button",{name:"Tree (9)",exact:true}).waitFor();
 await click("Analysis");await choose("Study type","assembly");
 await fill("Load & mass reference","Pressure and strain · independent reaction check");
 await choose("Assembly grade","SA_106_B");await fill("Table temperature · °C",200);
 await choose("Assembly study","service");await choose("Pressure transfer","cut");await page.getByLabel("External N-7").check();
 await fill("Gauges · MPa","0,1,2");await fill("Temperature rises · K","0,110");
 await choose("Service boundaries","both");await choose("Load path","combined");
 for(const mu of [0,.2]){
   await fill("Rest friction μ",mu);
   await page.getByRole("checkbox",{name:/I reviewed the service/}).check();
   await shot("path-"+mu);await click("Run service combinations");
   await page.getByRole("button",{name:"Export service matrix"}).waitFor({timeout:120000});
   const m=JSON.parse(await download("Export service matrix","contact-"+mu+".json"));
   assert.equal(m.rows.length,12);
   const ok=m.rows.filter(r=>r.service);
   checks.push({mu,solved:ok.length,issues:[...new Set(m.rows.map(r=>r.issue).filter(Boolean))]});
   await choose("Service case","11");await shot("contact-"+mu);
   if(mu===0)await click("Service inputs");
 }
 assert.equal(checks.filter(q=>q.solved===12).length,2,JSON.stringify(checks));
}

export async function sweepTrial(args,out){
 const {page,click,choose,fill,download,shot,checks}=args;
 await reopenService({...args,paths:async()=>{}},out+"/P-1366-1-with-inputs.g3d.json");
 await click("Analysis");await choose("Study type","assembly");
 await fill("Load & mass reference","Endpoint load cycles, frictionless elastic study");
 await choose("Assembly grade","SA_106_B");await fill("Table temperature · °C",200);
 await choose("Assembly study","service");await choose("Pressure transfer","cut");await page.getByLabel("External N-7").check();
 await fill("Gauges · MPa","0,1,2");await fill("Temperature rises · K","0,110");
 await choose("Service boundaries","both");await choose("Load path","sweep");
 await page.getByLabel("Sweep port").selectOption({label:"N-7"});
 await fill("Scale factors","1,1.25");await fill("Rest friction μ",0);
 await fill("Fx, Fy, Fz per step · N",["0,0,0","0,3500,0","0,3500,900","0,0,900","0,-500,0","0,-500,-900","0,3500,-900","0,0,0"].join("\n"));
 await page.getByRole("checkbox",{name:/I reviewed the service/}).check();
 await shot("sweep-input");await click("Run service combinations");
 await page.getByRole("button",{name:"Export service matrix"}).waitFor({timeout:300000});
 const m=JSON.parse(await download("Export service matrix","sequence.json"));
 assert.equal(m.rows.length,192);
 const failures=m.rows.filter(x=>!x.service);
 checks.push({cases:m.rows.length,failed:failures.length,issues:[...new Set(failures.map(x=>x.issue))]});
 assert.equal(failures.length,0,JSON.stringify(checks));
 for(const i of [2,3,5,191]){await choose("Service case",String(i));await shot("sweep-"+i);}
}

export async function restrainedTrial({page,click,choose,fill,download,shot,checks,selectNode,summary},out){
 await reopenService({page,click,paths:async()=>{}},out+"/P-1366-1-with-inputs.g3d.json");
 if(process.env.REST_LAYOUT){
   const [z,gap,stiffness,clearance]=process.env.REST_LAYOUT.split(",").map(Number);
   await selectNode(7);await summary("Supports & attachments");
   await fill("Gap · mm",gap);await fill("Rest gap · mm",clearance);await fill("Stiffness · N/mm",stiffness);
   await click("Bind rest + guide");
   await selectNode(9);await fill("Z · m",z);await page.getByLabel("Z · m",{exact:true}).first().press("Tab");
 }else await selectNode(9);
 await choose("Port type","anchor");await shot("anchor");
 await click("Analysis");await choose("Study type","assembly");
 await fill("Load & mass reference","Two restraints bounding the arc");
 await choose("Assembly grade","SA_106_B");await fill("Table temperature · °C",200);
 await choose("Assembly study","service");await choose("Pressure transfer","cut");await page.getByLabel("External N-7").check();
 await fill("Gauges · MPa","0,1,2");await fill("Temperature rises · K","0,110");
 await choose("Service boundaries","both");await choose("Load path","combined");
 await fill("Rest friction μ",0);
 await page.getByRole("checkbox",{name:/I reviewed the service/}).check();
 await shot("setup");await click("Run service combinations");
 await page.getByRole("button",{name:"Export service matrix"}).waitFor({timeout:90000});
 const m=JSON.parse(await download("Export service matrix","constrained.json"));
 assert.equal(m.rows.length,12);
 const ok=m.rows.filter(r=>r.service);
 checks.push({solved:ok.length,issues:[...new Set(m.rows.map(r=>r.issue).filter(Boolean))]});
 await choose("Service case","11");await page.getByText(/Thermal chord/).scrollIntoViewIfNeeded();await shot("constrained");
 assert.equal(ok.length,12,JSON.stringify(checks));
 assert.equal(ok.filter(r=>r.loads.tangents.length===1).length,6);
 await click("Service inputs");await choose("Load path","derived");
 await page.getByRole("checkbox",{name:/I reviewed the service/}).check();
 await click("Run service combinations");await page.getByRole("button",{name:"Export service matrix"}).waitFor({timeout:90000});
 const other=JSON.parse(await download("Export service matrix","derived.json"));
 assert.equal(other.rows.length,12);
 checks.push({derived:other.rows.filter(r=>r.service).length});
 await click("Service inputs");await choose("Load path","resolve");
 await page.getByRole("checkbox",{name:/I reviewed the service/}).check();
 await click("Run service combinations");await page.getByRole("button",{name:"Export service matrix"}).waitFor({timeout:90000});
 const resolved=JSON.parse(await download("Export service matrix","resolved.json"));
 assert.equal(resolved.rows.filter(r=>r.service).length,12,JSON.stringify(resolved.rows.map(r=>r.issue)));
 const changed=resolved.rows.findIndex(r=>r.transition);
 if(changed>=0){await choose("Service case",String(changed));await shot("resolved");}
 for(const [i,x] of resolved.rows.entries()){
   assert.equal(!!x.transition,!!other.rows[i].issue);
   if(x.transition)assert.deepEqual(x.service,m.rows[i].service);
 }
 checks.push({resolved:resolved.rows.filter(r=>r.transition).length});
}
