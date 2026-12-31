import {readFileSync} from "node:fs";import {describe,it,expect} from "vitest";
import {parseUxmlToPipingNetwork} from "@g3d/ei-aviff";
import {projectReviewedVisualMarkers,projectReviewedArcs,reviewNetworkForPipeStress,type PipingSegmentSpec,type PipingNetworkSpec,type PipeStressReviewInput} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs,PipeStressClient} from "@g3d/solver-fea";
describe("reviewed physical arc projection",()=>{
 it("projects four WT01 exact source arcs and retains every support/undisposed source record",()=>{
   const net=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network,before=JSON.stringify(net);
   const markers=projectReviewedVisualMarkers(net);const working=projectReviewedVisualMarkers(net,markers.proposals.map(p=>p.id)).network;
   const initial=projectReviewedArcs(working);expect(initial.proposals).toHaveLength(4);expect(initial.applied).toEqual([]);
   const p=projectReviewedArcs(working,initial.proposals.map(p=>p.id));expect(p.applied).toHaveLength(4);
   expect(p.network.nodes).toHaveLength(40);expect(p.network.segments).toHaveLength(38);
   expect(p.network.nodes.flatMap(n=>n.supports??[])).toHaveLength(12);expect(JSON.stringify(net)).toBe(before);
   expect(p.network.segments.filter(s=>s.id.startsWith("arc-projection:"))).toHaveLength(4);
   for(const x of p.applied){const a=p.network.nodes.find(n=>n.id===x.inletNodeId)!,b=p.network.nodes.find(n=>n.id===x.outletNodeId)!;expect(a.positionM).toEqual(x.geometry.startM);expect(b.positionM).toEqual(x.geometry.endM);}
   expect(projectReviewedArcs(working,[...initial.proposals.map(p=>p.id),"arbitrary"]).network).toBe(working);
 });
});

it("builds a reviewed source-independent arc spec without guessed factors and solves the actual bounded static graph",async()=>{
 const material={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,cyclicFactorF:1,useLiberalAllowable:false};
 const attrs=(segment:string)=>({ROUTE_ID:"R",SEGMENT_ID:segment});
 const anchors=[{id:"p1a",role:"EP1",point:{x:-1000,y:0,z:0}},{id:"p1b",role:"EP2",point:{x:0,y:0,z:0}},{id:"p2a",role:"EP1",point:{x:0,y:0,z:0}},{id:"p2b",role:"EP2",point:{x:0,y:1000,z:0}},{id:"e1",role:"EP1",point:{x:-250,y:0,z:0}},{id:"ec",role:"CP",point:{x:0,y:0,z:0}},{id:"e2",role:"EP2",point:{x:0,y:250,z:0}}];
 const p=(id:string,startNodeId:string,endNodeId:string):PipingSegmentSpec=>({id,label:id,startNodeId,endNodeId,sourceBinding:{componentId:id,segmentId:id+":S",startAnchorId:id+"a",endAnchorId:id+"b",startStationMm:0,endStationMm:1000},npsLabel:"8",schedule:"40",outerDiameterMm:219.1,wallThicknessMm:8.18,fluidPhase:"gas",fluidDensityKgM3:0,fluidVelocityMs:0,speedOfSoundMs:420,operatingPressurePa:0,supportClass:"medium"});
 const n:PipingNetworkSpec={id:"source-arc-example",name:"source-arc-example",nodes:[{id:"A",label:"A",positionM:[-1,0,0],kind:"anchor",supports:[{id:"anchor-A",family:"ANCHOR"}]},{id:"C",label:"C",positionM:[0,0,0],kind:"elbow",sourceAnchorIds:["ec","p1b","p2a"]},{id:"B",label:"B",positionM:[0,1,0],kind:"free"}],segments:[p("p1","A","C"),p("p2","C","B")],structuralSource:{version:"uxml-structural-source/1",units:{coordinates:"MM"},axes:{version:"1",storedUp:"+Y",storedUnit:"mm"},components:[{id:"p1",type:"PIPE",anchorIds:["p1a","p1b"],rawAttributes:attrs("p1")},{id:"p2",type:"PIPE",anchorIds:["p2a","p2b"],rawAttributes:attrs("p2")},{id:"el",type:"ELBOW",anchorIds:["e1","ec","e2"],rawAttributes:{ROUTE_ID:"R",PREV_SEGMENT_ID:"p1",NEXT_SEGMENT_ID:"p2","BEND-RADIUS-MM":250,ANGLE:90}}],anchors,ports:[],segments:[],supports:[],topologyHints:[],lossContract:[],operatingEvidence:{p1:{componentId:"p1",componentKind:"PIPE",outerDiameterMm:219.1,wallThicknessMm:8.18},p2:{componentId:"p2",componentKind:"PIPE",outerDiameterMm:219.1,wallThicknessMm:8.18}}}};
 const p0=projectReviewedArcs(n);expect(p0.proposals).toHaveLength(1);const id=p0.proposals[0].id,arcId=p0.proposals[0].arcSegmentId;
 const cii=structuredClone(n),csource=cii.structuralSource!;
 for(const c of csource.components){const a=c.rawAttributes as Record<string,unknown>;delete a.ROUTE_ID;delete a.SEGMENT_ID;delete a.PREV_SEGMENT_ID;delete a.NEXT_SEGMENT_ID;Object.assign(a,{SOURCE:"cii-to-uxml","CII-ELEMENT-TYPE":c.id==="el"?"BEND":"PIPE","CII-FROM-NODE":c.id==="p2"?20:10,"CII-TO-NODE":c.id==="p2"?30:20});}
 const stations:Record<string,string>={p1a:"10",p1b:"20",p2a:"20",p2b:"30",ec:"20"};
 for(const a of csource.anchors){const id=String(a.id);a.componentId=id.startsWith("p1")?"p1":id.startsWith("p2")?"p2":"el";if(stations[id])a.meta={ciiStationId:stations[id]};}
 expect(projectReviewedArcs(cii).proposals).toHaveLength(1);
 const locked=structuredClone(cii);locked.nodes[1].supports=[{id:"corner-support",family:"ANCHOR"}];expect(projectReviewedArcs(locked).proposals).toHaveLength(0);

 const op={pressurePa:0,deltaTempC:50,fluidDensityKgM3:0,insulationMassKgM:0,corrosionAllowanceMm:0};
 const reviewed:PipeStressReviewInput={material,operatingBySegment:{p1:op,p2:op,[arcId]:op},supportsByRecord:{"anchor-A":{kind:"anchor",nodeIndex:0}},selectedArcProjectionIds:[id]};
 expect(reviewNetworkForPipeStress(n,reviewed).spec).toBeNull();
 const result=reviewNetworkForPipeStress(n,{...reviewed,arcFactorsByComponent:{el:{inPlaneFlexibility:1,outOfPlaneFlexibility:1,torsionFlexibility:1,sifInPlane:1,sifOutOfPlane:1}}});
 expect(result.issues).toEqual([]);expect(result.spec?.elements).toHaveLength(3);expect(result.spec?.nodesM).toHaveLength(4);
 const solved=solveNonlinearPipeStressTs(result.spec!);expect(solved.caseResults?.every(c=>c.equilibrium.forceRelative<=1e-6&&c.equilibrium.momentRelative<=1e-6)).toBe(true);
 expect(solved.elementStresses.find(e=>e.elementId===arcId)?.physicalLengthM).toBeCloseTo(Math.PI/8,9);expect(solved.modalStatus).toContain("HOLD");
 const wasm=await import("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js");await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});
 const ref=await new PipeStressClient().solvePipeStressWasm(result.spec!);
 expect(ref.caseResults?.length).toBe(3);
 solved.caseResults!.forEach((c,i)=>c.nodeDofs.flat().forEach((v,j)=>expect(ref.caseResults![i].nodeDofs.flat()[j]).toBeCloseTo(v,8)));
});
