import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
// Supply independently reduced external records in CFD_RECORDS. No external solver is run here.
export async function foamTrial({page,click,choose,fill,summary,shot,download,save,checks,span},out,id){
 const dir=process.env.CFD_RECORDS??out+"/../checks";
 const tests=[
   ["insert",.15+.016665/Math.tan(Math.PI/10)+.016665/Math.tan(8*Math.PI/180)+.2,54,
    [[96,4,2,"venturi"],[144,6,3],[192,8,4]]],
   ["stratified",8,82,[[120,4,3,"coarse"],[160,6,4,"fine"],[240,8,6]]]
 ];
 for(const [kind,L,od,grids] of tests){
   if(kind==="stratified"){await click("Project");await click("New blank line");await click("3D Model");}
   await span(null,L,"4/40");
   await click(/^Tree/);await click(/^1 · 4"/);await summary("Manual dimensions");
   await fill("OD · mm",od);await fill("Wall · mm",2);await fill("Source and reason","OpenFOAM control bore");
   await click("Apply manual dimensions");
   await click("Analysis");await choose("Study type","flow");await summary("3D flow · OpenFOAM");
   await choose("3D flow case",kind);
   await summary("Reduced mass check");
   if(kind==="stratified")for(const [key,v] of Object.entries({c0:1.2,drift:.1,period:2,amplitude:.01}))
     await fill("Reference "+key,v);
   for(const [n,s,r,name] of grids){
     if(kind==="stratified"&&n===240)await fill("CFD step",.001);
     for(const [key,value] of [["axial",n],["section",s],["radial",r]])await fill("CFD "+key,value);
     assert.equal(await page.getByRole("button",{name:"Export correlation"}).count(),0);
     const [dl]=await Promise.all([page.waitForEvent("download"),click("Export OpenFOAM TAR")]);
     await dl.saveAs(out+"/"+id+"-"+kind+"-"+n+".tar");
     const reduced=JSON.parse(await download("Export reduced check",kind+"-"+n+"-reduced.json"));
     assert.ok(Math.abs(reduced.residual)<1);
     if(kind==="insert")assert.ok(Math.abs(reduced.row.throat.speedMs-13.7)<1e-7);
     else assert.ok(Number.isFinite(reduced.row.storageKgS));
     if(name && !process.env.HOSTS_ONLY){
       const file=dir+"/"+name+".json";
       const input=page.getByLabel("External history JSON");
       if(name==="venturi"){
         const record=JSON.parse(await readFile(file,"utf8"));
         const altered=async data=>input.setInputFiles({name:"altered.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
         await altered({...record,rho:record.rho+1});
         await page.getByText(/material or time controls differ/).waitFor();
         await altered({...record,pressureBasis:"gauge Pa"});
         await page.getByText(/Check the insert and pressure regime/).waitFor();
         const reversed=structuredClone(record);reversed.pressure[0].timeS.reverse();
         await altered(reversed);
         await page.getByText(/increasing seconds/).waitFor();
         record.meshDigest="0".repeat(64);
         await altered(record);
         await page.getByText(/recorded blockMeshDict differs/).waitFor();
         await shot("wrong-mesh");
       }
       await input.setInputFiles(file);
       await page.getByText(/Mesh matched ·/).waitFor({timeout:6000}).catch(async()=>{
         throw Error((await page.locator(".mf-panel").innerText()).slice(-930));
       });
       const a=JSON.parse(await download("Export correlation",name+".json"));
       assert.notEqual(a.mapping.patches.inlet??a.mapping.patches.inletAir,a.mapping.patches.outlet);
       if(kind==="insert"){
         assert.equal(a.result.traces.length,2);
         assert.equal(a.result.traces[0].timeS.length,33);
         assert.equal(a.result.traces[0].span,a.mapping.patches.walls[0].id);
       }else assert.ok(Math.abs(a.result.volumeResidualPct)<1);
       await page.getByText(/Mesh SHA-256 matched/).scrollIntoViewIfNeeded();await shot(name);
     }
     checks.push({kind,n,s,r,record:name});
   }
   await click("Store CFD inputs");
   const saved=await save(kind);assert.equal(saved.pipingNetwork.installedFlowInputs.kind,kind);
 }
}

// Reopen both authored hosts from H and bind every series to its installed mesh.
export async function phaseTrial({page,click,choose,fill,download,shot,summary,checks},out){
 for(const kind of ["insert","stratified"]){
   const insert=kind==="insert";
   await click("Project");
   const [chooser]=await Promise.all([page.waitForEvent("filechooser"),click("Open project or UXML")]);
   await chooser.setFiles(out+"/H-1366-1-"+kind+".g3d.json");
   await page.getByRole("button",{name:"Tree (2)",exact:true}).waitFor();
   await click("Analysis");await choose("Study type","flow");await summary("3D flow · OpenFOAM");
   await choose("3D flow case",kind);
   if(process.env.RAMP_STUDY)await fill("Inlet ramp",insert?.01:.5);
   if(process.env.PAIR)await fill("Pressure stations",insert?".125,.205,.32":"1.57,3.93,6.27");
   if(process.env.SIZE_RUN){
     if(insert)await fill("CFD interval",.01);
     else await fill("CFD step",.002);
     await summary("Size the run by residence time");
     await page.getByLabel("Residence times after ramp").fill("3");
     await click("Calculate duration");
     const v=Number(await page.getByLabel("CFD duration").inputValue());
     assert.ok(Math.abs(v-(insert?.86:4.572))<1e-8);
     await shot(kind+"-duration");
     checks.push({kind,calculated:v});
     for(const n of insert?[64,72,80]:[80,96,120])for(const half of [false,true]){
       for(const [key,value] of Object.entries({axial:n,section:8,radial:2,duration:insert?.86:4.6,step:(insert?.00004:.002)/(half?2:1)}))
         await fill("CFD "+key,value);
       const [dl]=await Promise.all([page.waitForEvent("download"),click("Export OpenFOAM TAR")]);
       await dl.saveAs(out+"/"+kind+"-"+n+(half?"-half":"")+".tar");
     }
     continue;
   }
   for(const n of insert?[64,72,80]:[80,96,120]){
     const tag=kind+"-"+n;
     const file=process.env.PHASE_DIR+"/"+tag+"/phase-series.json";
     const data=JSON.parse(await readFile(file,"utf8"));
     if(insert)await fill("CFD interval",data.spec.cavitationVenturi.pressureHistoryIntervalS);
     const opts=insert?data.spec.cavitationVenturi:data.spec.stratifiedSlugControl;
     for(const [key,value] of Object.entries({axial:n,section:8,radial:2,duration:opts.durationS,step:opts.maxDtS}))
       await fill("CFD "+key,value);
     await summary("Phase mass and boundary pressure");
     const input=page.getByLabel("Boundary series JSON");
     if(n===64){
       const lost=structuredClone(data);lost.rows.splice(5,1);
       await input.setInputFiles({name:"lost.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(lost))});
       await page.getByText(/Check time order or skipped steps/).waitFor();
     }
     await input.setInputFiles(file);
     const result=JSON.parse(await download("Export mass and pressures",tag+"-audit.json"));
     assert.equal(result.data.rows.length,data.rows.length);
     checks.push({tag,mass:result.result.massPct,inlet:result.result.inletPct,review:result.result.review});
     await shot(tag+"-mass");
     if(process.env.PAIR){
       await summary("Pressure stability · three sections");
       await fill("Window start · s",opts.durationS*.8);
       if(process.env.RAMP_STUDY||process.env.CONTROL_PAIRS||process.env.WINDOWS)await page.getByLabel("Subtract outlet pressure at each step").check();
       const fine=page.getByLabel("Smaller step JSON");
       await fine.setInputFiles(file);
       await page.getByText(/Choose a distinct smaller step/).waitFor();
       await fine.setInputFiles(process.env.PHASE_DIR+"/"+tag+"-half/phase-series.json");
       const {comparison}=JSON.parse(await download("Export pressure comparison",tag+"-pair.json"));
       assert.equal(comparison.rows.length,3);
       assert.ok(comparison.rows.every(x=>[x.firstPa,x.secondPa].every(Number.isFinite)));
       checks.push({tag,review:comparison.review,changes:comparison.rows.map(x=>x.deltaPct)});
       await shot(tag+"-pair");
     }
     if(process.env.WINDOWS){
       await summary("Residence time and phase transport");
       for(const span of process.env.WINDOWS.split(",")){
         await fill("Trailing residence times",span);
         assert.equal(await page.getByRole("button",{name:"Export residence window"}).count(),0);
         await click("Check residence window");
         const r=JSON.parse(await download("Export residence window",tag+"-window-"+span+".json")).result;
         assert.equal(r.requested,Number(span));assert.equal(r.pressure.rows.length,3);
         assert.equal(!!r.refined.transport,!insert);
         await page.getByText(/residence times ·/).last().scrollIntoViewIfNeeded();
         if(span==="1")await shot(tag+"-residence");
       }
     }
     if(process.env.CONTROL_PAIRS){
       await summary("Isolate ramp or duration");
       const input=page.getByLabel("Control pair JSON");
       await input.setInputFiles(process.env.CONTROL_PAIRS+"/"+tag+"-pair.json");
       const report=JSON.parse(await download("Export control comparison",tag+"-control.json"));
       assert.equal(report.rows.length,3);
       assert.equal(report.factor,process.env.CONTROL_FACTOR);
       await shot(tag+"-control");
     }
     await fill("CFD axial",n+1);
     assert.equal(await page.getByRole("button",{name:"Export mass and pressures"}).count(),0);
   }
   if(process.env.INSERT_ONLY)return;
 }
}
