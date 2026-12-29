import {describe,it,expect} from "vitest";
import {extractUxmlSupportRecords} from "../../../packages/ei-aviff/src/uxmlExtractors";
import {reviewCiiSupportProposals,reviewNetworkForPipeStress,type PipeStressReviewInput,type PipingNetworkSpec} from "@g3d/core-contracts";
const raw=(kind:string,dir:string,unilateral:boolean,code:number,gap:number|null,mu:number)=>({kind,frame:"GLOBAL",direction:dir,unilateral,gap,stiffness:null,ciiRigidStiffnessNPerCm:1.75127e12,frictionCoefficient:mu,ciiRestraintCode:code});
const records=[...extractUxmlSupportRecords({supportKind:"RESTRAINT",restraint:raw("RESTRAINT","Y-",true,2,null,0)},undefined,"R1","+Z"),...extractUxmlSupportRecords({supportKind:"REST",restraint:raw("REST","Z",false,14,2,0)},undefined,"R2","+Z")];
const net:PipingNetworkSpec={id:"cii-control",name:"synthetic CII source law controls",nodes:[{id:"A",label:"A",kind:"anchor",positionM:[0,0,0],supports:[{id:"A1",family:"ANCHOR"}]},{id:"B",label:"B",kind:"free",positionM:[2,0,0],supports:records}],segments:[{id:"E1",label:"E1",startNodeId:"A",endNodeId:"B",outerDiameterMm:219.1,wallThicknessMm:8.18,npsLabel:"8",schedule:"40",fluidPhase:"gas",fluidDensityKgM3:0,fluidVelocityMs:0,speedOfSoundMs:420,operatingPressurePa:0,supportClass:"medium"}]};
const material={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:false};
const op={pressurePa:0,deltaTempC:0,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
const review:PipeStressReviewInput={material,operatingBySegment:{E1:op},supportsByRecord:{A1:{kind:"anchor",nodeIndex:0},R1:{kind:"limit_stop",nodeIndex:1,direction:[0,0,1],posGapM:0,stiffnessNm:1.75127e14},R2:{kind:"guide_gap",nodeIndex:1,direction:[0,1,0],gapM:.002,stiffnessNm:1.75127e14}}};
describe("source CII signed and bilateral restraints",()=>{
 it("maps suffix signs through source Z-up and preserves source stiffness/gap without inventing undefined gap",()=>{
  expect(records[0].axis).toBe("+Z");expect(records[0].sign).toBe("+");
  expect(records[1].axis).toBe("Y");expect(records[1].gapMm).toBe(2);
  const p=reviewCiiSupportProposals(net);
  expect(p[0]).toMatchObject({kind:"limit_stop",direction:[0,0,1],gapUnspecified:true,stiffnessNm:1.75127e14});expect(p[0].gapMm).toBeUndefined();
  expect(p[1]).toMatchObject({kind:"guide_gap",direction:[0,1,0],gapMm:2,bilateral:true,stiffnessNm:1.75127e14});
  expect(p.every(x=>!x.reason)).toBe(true);
 });
 it("admits explicit reviewed source law, refuses wrong sign or changed source stiffness, and leaves source data unchanged",()=>{
  const before=JSON.stringify(net),r=reviewNetworkForPipeStress(net,review);expect(r.issues).toEqual([]);expect(r.spec?.supports).toHaveLength(3);
  const wrong={...review,supportsByRecord:{...review.supportsByRecord,R1:{kind:"limit_stop" as const,nodeIndex:1,posGapM:0,stiffnessNm:1.75127e14,direction:[0,0,-1] as [number,number,number]}}};
  expect(reviewNetworkForPipeStress(net,wrong).spec).toBeNull();
  expect(reviewNetworkForPipeStress(net,{...review,supportsByRecord:{...review.supportsByRecord,R2:{kind:"guide_gap",nodeIndex:1,direction:[0,1,0],gapM:.002,stiffnessNm:1e9}}}).spec).toBeNull();
  expect(JSON.stringify(net)).toBe(before);
 });
});

it("retains exact source supports on rigid/fitting endpoints and exposes unresolved stations",async()=>{
 const {parseUxmlToPipingNetwork}=await import("@g3d/ei-aviff");
 const esc=(x:unknown)=>JSON.stringify(x).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");
 const item=(v:unknown)=>'<Item data="'+esc(v)+'"/>';
 const node=(id:string,componentId:string,role:string,x:number)=>({id,componentId,role,point:{x,y:0,z:0}});
 const make=(station=0)=>'<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL"><Header data="'+esc({modelId:"authored rigid endpoint controls",axes:{version:"uxml-axes/1",storedUp:"+Z",storedUnit:"mm"}})+'"/><Units data="'+esc({coordinates:"MM",length:"MM",bore:"MM",weight:"KG",pressure:"kPa",temperature:"C"})+'"/><Adapter data="'+esc({schema:"synthetic",idNamespace:"TEST"})+'"/><Components>'+[{id:"R",type:"UNKNOWN",normalizedType:"UNKNOWN",anchorIds:["R:a","R:b"],segmentIds:["R:SEG"],rawAttributes:{SOURCE:"cii-to-uxml","CII-ELEMENT-TYPE":"RIGID","CII-RIGID-WEIGHT-N":0}},{id:"A",type:"SUPPORT",anchorIds:["A:a"]},{id:"S",type:"SUPPORT",anchorIds:["S:a"]}].map(item).join("")+'</Components><Anchors>'+[node("R:a","R","EP1",0),node("R:b","R","EP2",2000),node("A:a","A","SUPPORT_POINT",0),node("S:a","S","SUPPORT_POINT",2000)].map(item).join("")+'</Anchors><Ports></Ports><Segments>'+item({id:"R:SEG",componentId:"R",type:"RIGID_AXIS",startAnchorId:"R:a",endAnchorId:"R:b"})+'</Segments><Supports>'+[{id:"A:SUPPORT",componentId:"A",supportAnchorId:"A:a",supportKind:"ANCHOR",hostCandidates:[{componentId:"R",segmentId:"R:SEG",stationMm:station,confidence:"EXPLICIT_ENGINEERING"}],restraint:raw("ANCHOR","",false,1,null,0)},{id:"S:SUPPORT",componentId:"S",supportAnchorId:"S:a",supportKind:"REST",hostCandidates:[{componentId:"R",segmentId:"R:SEG",stationMm:2000,confidence:"EXPLICIT_ENGINEERING"}],restraint:{...raw("REST","Z",true,14,0,.3),additionalRestraints:[raw("RESTRAINT","Y-",true,2,0,0)]}}].map(item).join("")+'</Supports></UXML>';
 const a=parseUxmlToPipingNetwork(make());expect(a.meta.unresolvedSupportCount).toBe(0);
 expect(a.network.nodes.flatMap(n=>n.supports??[]).map(r=>r.id).sort()).toEqual(["A","S","S#2"]);
 expect(a.network.nodes.find(n=>n.positionM[0]===0)?.supports?.[0].family).toBe("ANCHOR");
 expect(a.meta.diagnostics.some(d=>d.code==="STRUCTURAL_GRAPHIC_ANCHOR")).toBe(false);
 const b=parseUxmlToPipingNetwork(make(1));expect(b.meta.unresolvedSupportCount).toBe(1);expect(b.meta.diagnostics.some(d=>d.code==="STRUCTURAL_UNRESOLVED_FITTING_SUPPORT")).toBe(true);expect(b.network.nodes.flatMap(n=>n.supports??[])).toHaveLength(3);
});
