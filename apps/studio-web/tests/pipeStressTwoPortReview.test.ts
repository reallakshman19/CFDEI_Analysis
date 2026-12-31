import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {reviewTwoPortFittings,reviewNetworkForPipeStress,type PipingNetworkSpec,type PipeStressReviewInput} from "@g3d/core-contracts";
import {parseUxmlToPipingNetwork} from "@g3d/ei-aviff";
import {solveNonlinearPipeStressTs} from "@g3d/solver-fea";
const wt01=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network;
const base={npsLabel:"8",schedule:"40",outerDiameterMm:219.1,wallThicknessMm:8.18,fluidPhase:"gas" as const,fluidDensityKgM3:0,fluidVelocityMs:0,speedOfSoundMs:420,operatingPressurePa:0,supportClass:"medium" as const};
const net:PipingNetworkSpec={id:"authored-rigid",name:"reviewed authored body",nodes:[{id:"A",label:"A",kind:"anchor",positionM:[0,0,0],supports:[{id:"A1",family:"ANCHOR"}]},{id:"B",label:"B",kind:"free",positionM:[2,0,0]},{id:"C",label:"C",kind:"valve",positionM:[3,0,1]}],segments:[{...base,id:"E1",label:"Pipe",startNodeId:"A",endNodeId:"B"},{...base,id:"V1",label:"Valve",componentClass:"VALVE",startNodeId:"B",endNodeId:"C"}]};
const material={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:false};
const op={pressurePa:0,deltaTempC:100,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
const review:PipeStressReviewInput={material,operatingBySegment:{E1:op,V1:op},supportsByRecord:{A1:{kind:"anchor",nodeIndex:0}},rigidBySegment:{V1:{massKg:30,cogM:[2.4,.2,.6],zeroThermalStrainReviewed:true,evidenceRef:"Authored test control"}}};
describe("two-port source review, no source mutation",()=>{
 it("holds all actual WT01 two-port fitting mechanics where original pressure or source closure is unresolved",()=>{
  const before=JSON.stringify(wt01),p=reviewTwoPortFittings(wt01);
  expect(p.filter(x=>x.kind==="rigid").length).toBeGreaterThanOrEqual(5);
  expect(p.filter(x=>x.kind==="taper")).toHaveLength(1);
  console.log("WT01_TWO_PORT_REVIEW",JSON.stringify(p.map(x=>({kind:x.kind,componentId:x.componentId,reasons:x.reasons}))));
  expect(p.every(x=>!x.geometryEligible)).toBe(true);
  expect(p.find(x=>x.kind==="taper")?.reasons.length).toBeGreaterThan(0);
  expect(JSON.stringify(wt01)).toBe(before);
 });
 it("only transfers explicit reviewed authored body mass & COG with exact port IDs and no assumed pipe stiffness",()=>{
  expect(reviewNetworkForPipeStress(net).spec).toBeNull();
  const before=JSON.stringify(net);
  const r=reviewNetworkForPipeStress(net,review);expect(r.issues).toEqual([]);expect(r.spec?.rigidBodies?.[0]).toMatchObject({id:"V1",startNode:1,endNode:2,massKg:30,cogM:[2.4,.2,.6],evidenceRef:"Authored test control"});
  expect(r.spec?.elements.map(x=>x.id)).toEqual(["E1"]);
  expect(solveNonlinearPipeStressTs(r.spec!).caseResults![0].supportReactions[0].forceN[1]).toBeCloseTo(1128.728180902765,7);
  expect(JSON.stringify(net)).toBe(before);
  expect(reviewNetworkForPipeStress(net,{...review,rigidBySegment:{V1:{...review.rigidBySegment!.V1,evidenceRef:""}}}).spec).toBeNull();
  expect(reviewNetworkForPipeStress(net,{...review,operatingBySegment:{...review.operatingBySegment,E1:{...op,pressurePa:1e6}}}).spec).toBeNull();
 });
});

it("transfers an explicitly source-bound concentric reducer only after approved geometry and factors",()=>{
 const p=(id:string,a:string,b:string,d:number,t:number,kind:"PIPE"|"REDUCER")=>({...base,id,label:id,startNodeId:a,endNodeId:b,outerDiameterMm:d,wallThicknessMm:t,componentClass:kind,sourceBinding:{componentId:id,segmentId:id+":seg",startAnchorId:id+":a",endAnchorId:id+":b"}});
 const x=[0,1,1.2,2.2],n:PipingNetworkSpec={id:"authored-source-taper",name:"authored-source-taper",nodes:x.map((v,i)=>({id:"N"+i,label:"N"+i,positionM:[v,0,0],kind:i===0?"anchor":"free",sourceAnchorIds:[...(i===0?["P1:a"]:i===1?["P1:b","R:a"]:i===2?["R:b","P2:a"]:["P2:b"])],supports:i===0?[{id:"A1",family:"ANCHOR"}]:undefined})),segments:[p("P1","N0","N1",219.1,8.18,"PIPE"),p("R","N1","N2",219.1,8.18,"REDUCER"),p("P2","N2","N3",168.3,7.11,"PIPE")],structuralSource:{version:"uxml-structural-source/1",units:{coordinates:"MM"},axes:{version:"1",storedUp:"+Y",storedUnit:"mm"},components:[{id:"P1",type:"PIPE",anchorIds:["P1:a","P1:b"],derived:{engineeringGeometry:{odMm:219.1,wallThicknessMm:8.18}}},{id:"R",type:"REDUCER",anchorIds:["R:a","R:b"],rawAttributes:{SUBTYPE:"CONCENTRIC"},derived:{engineeringGeometry:{reducerSmallOdMm:168.3,reducerSmallWallThicknessMm:7.11}}},{id:"P2",type:"PIPE",anchorIds:["P2:a","P2:b"],derived:{engineeringGeometry:{odMm:168.3,wallThicknessMm:7.11}}}],anchors:[["P1","a",0],["P1","b",1000],["R","a",1000],["R","b",1200],["P2","a",1200],["P2","b",2200]].map(([c,e,v])=>({id:c+":"+e,componentId:c,role:e==="a"?"EP1":"EP2",point:{x:v,y:0,z:0}})),ports:[{id:"P1b",componentId:"P1",anchorId:"P1:b",connectsTo:"Ra",bore:200},{id:"Ra",componentId:"R",anchorId:"R:a",connectsTo:"P1b",bore:200},{id:"Rb",componentId:"R",anchorId:"R:b",connectsTo:"P2a",bore:150},{id:"P2a",componentId:"P2",anchorId:"P2:a",connectsTo:"Rb",bore:150}],segments:[],supports:[],topologyHints:[],lossContract:[],operatingEvidence:{R:{componentId:"R",componentKind:"REDUCER",pressure1Pa:0}}}};
 const baseReview:PipeStressReviewInput={material,operatingBySegment:{P1:op,R:op,P2:op},supportsByRecord:{A1:{kind:"anchor",nodeIndex:0}}};
 expect(reviewTwoPortFittings(n)[0]).toMatchObject({geometryEligible:true,inletOdMm:219.1,outletOdMm:168.3});
 expect(reviewNetworkForPipeStress(n,baseReview).spec).toBeNull();
 const reviewed={...baseReview,taperBySegment:{R:{reviewed:true as const,sifInPlane:1,sifOutOfPlane:1}}};
 const r=reviewNetworkForPipeStress(n,reviewed);expect(r.issues).toEqual([]);expect(r.spec?.elements[1].physicalTaper?.endWallThicknessMm).toBe(7.11);
 expect(solveNonlinearPipeStressTs(r.spec!).caseResults).toHaveLength(3);
 const mismatch=structuredClone(n);mismatch.structuralSource!.ports.find(p=>p.id==="Rb")!.bore=200;
 expect(reviewNetworkForPipeStress(mismatch,reviewed).spec).toBeNull();
});
