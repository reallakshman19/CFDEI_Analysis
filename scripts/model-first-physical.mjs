import assert from "node:assert/strict";
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+" expected "+b);

export async function physical({page,click,choose,fill,summary,shot,download,save,checks,selectNode}){
  const edit=async(i,k,values)=>{
    await selectNode(i);
    await page.locator("summary").filter({hasText:"Dimension "+k}).click();
    for(const [name,v] of Object.entries(values))await fill(name+" · mm",v);
    if(k==="reducer")await choose("Flat side","+Y");
    await fill("Dimension source","Explicit study dimensions · geometric control");
    await click("Apply dimensions");
  };
  if(process.env.SCHEDULE){
    await summary("Dimension multiple fittings");
    await fill("Fitting rows","N-2,tee,250,200\nN-3,reducer,200,+Y\nN-4,flange,30,280\nN-5,valve,300,260\nN-6,flange,30,280\nN-8,elbow,150");
    await fill("Schedule reference","Explicit study dimensions · geometric control");
    await click("Apply fitting schedule");
  }else{
  await edit(2,"tee",{"Run takeout":250,"Branch takeout":200});
  await edit(3,"reducer",{"Axial length":200});
  await edit(4,"flange",{"Face thickness":30,"Body OD":280});
  await edit(5,"valve",{"Face to face":300,"Body OD":260});
  await edit(6,"flange",{"Face thickness":30,"Body OD":280});
  await edit(8,"elbow",{"Bend radius":150});
  }
  await selectNode(7);
  await summary("Supports & attachments");
  await choose("Local up","+Y");await fill("Gap · mm",3);await fill("Stiffness · N/mm",200);
  await click("Bind rest + guide");
  await page.getByText(/Guide normal/).waitFor();
  for(const [motion,force] of [[2,0],[3,0],[5,-400],[-5,400]]){
    await fill("Trial normal motion · mm",motion);
    await page.getByText("Guide only · force on pipe (N) · 0, 0, "+force,{exact:true}).waitFor();
  }
  await click("ISO");await click("Fit");await page.waitForTimeout(350);await shot("assembly");
  const installed=await save("installed");
  await click("Project");
  const map=JSON.parse(await download("Export installed geometry","installed.json"));
  const net=installed.pipingNetwork;
  assert.deepEqual(map.issues,[]);
  assert.equal(map.bodies.length,6);
  const [tee,reducer,f1,valve,f2,bend]=map.bodies;
  assert.deepEqual(tee.ports.map(p=>p.odMm),[273.1,273.1,114.3]);
  near(tee.ports[0].point[0],3.75);near(tee.ports[1].point[0],4.25);near(tee.ports[2].point[1],1);
  near(reducer.offset[1],.0524);near(reducer.ports[1].point[1],.8524);
  near(map.centers[net.nodes[6].id][1],.8524);
  for(const [b,L] of [[reducer,.2],[f1,.03],[valve,.30],[f2,.03]])near(b.ports[1].point[0]-b.ports[0].point[0],L);
  near(bend.sweep,Math.PI/2);near(bend.radiusMm,150);near(bend.center[1],1.65);near(bend.center[2],.15);
  near(map.spans[net.segments[7].id].length,1.35);
  assert.deepEqual(map.supports.map(s=>s.family),["ANCHOR","REST","GUIDE"]);
  const guide=map.supports[2];
  assert.equal(guide.hostSegmentId,net.segments[5].id);
  assert.deepEqual(guide.sourceAttrs.direction,[0,0,1]);near(guide.gapMm,3);near(guide.localGuide.stiffnessNmm,200);
  await click("Validate");await page.getByText("6 installed parts · 0 geometry warnings").waitFor();await shot("validate");
  checks.push({bodies:6,guide:guide.id,offsetMm:52.4,arcMm:150*bend.sweep,faceExtentMm:560});
  return net;
}
