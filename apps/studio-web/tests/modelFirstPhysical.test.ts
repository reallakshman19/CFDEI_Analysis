import {describe,it,expect} from "vitest";
import {
 installPiping,pipeFrame,updateInstalledHosts,reviewNetworkForPipeStress,bindStress,
 type Vec3,type PipingNetworkSpec,
} from "@g3d/core-contracts";
import {Raycaster,Vector3,Color} from "three";
import {spanBatch,pickInstance} from "../../../packages/viewport-gpu/src/installedGraphic";
import {buildBeamBenchmarkNetwork,beamBenchmarkReview} from "../src/ui/piping/pipeStressBenchmarkCatalog";
import {levels,branchAcoustic,branchPath,localTee,gapResponse,beamDeck} from "../src/ui/piping/studyProjection";
import {changeKind,emptyNetwork,route} from "../src/ui/piping/modelCommands";

function assembly(){
 const template=buildBeamBenchmarkNetwork("CA-B03").segments[0];
 let net=emptyNetwork();
 function span(index:number,d:Vec3,od=273.1,t=9.27){
   net=route(net,net.nodes[index].id,d,{...template,outerDiameterMm:od,wallThicknessMm:t,speedOfSoundMs:420,
     fluidPhase:"gas",fluidDensityKgM3:18,operatingPressurePa:2000000}).net;
 }
 span(0,[4,0,0]);span(1,[2,0,0]);span(2,[2,0,0],168.3,7.11);
 span(1,[0,1,0],114.3,6.02);span(4,[0,0,1.5],114.3,6.02);
 net=changeKind(net,net.nodes[5].id,"dead_leg");
 const reference="Independent geometry control";
 net.nodes[1].kind="tee";net.nodes[1].installed={kind:"tee",sizeMm:250,branchMm:200,reference};
 net.nodes[2].kind="reducer";net.nodes[2].installed={kind:"reducer",sizeMm:200,flatSide:[0,1,0],reference};
 net.nodes[4].kind="elbow";net.nodes[4].installed={kind:"elbow",sizeMm:150,reference};
 return net;
}
const issues=(net:PipingNetworkSpec)=>installPiping(net).issues.map(i=>i.message).join(" ");
const material={youngsModulusPa:192.4e9,poissonsRatio:.3,densityKgM3:7850};
describe("installed dimensions and host changes",()=>{
 it("keeps the flat face tangent across reversed storage order",()=>{
   const n=assembly(),before=structuredClone(n);
   expect(issues(n)).toBe("");expect(n).toEqual(before);
   n.segments.reverse();
   const layout=installPiping(n),[a,b]=layout.bodies.get(n.nodes[2].id)!.ports;
   expect(a.point[1]+a.odMm/2000).toBeCloseTo(b.point[1]+b.odMm/2000,12);
   expect(b.point[0]-a.point[0]).toBeCloseTo(.2,12);
   expect(layout.centers.get(n.nodes[3].id)![1]).toBeCloseTo(.0524,12);
   expect(layout.centers.get(n.nodes[5].id)![1]).toBe(1);
 });
 it("finds coincident ends even with a separate island",()=>{
   const n=assembly();
   n.nodes.push({id:"isolated",kind:"free",label:"loose",positionM:[0,0,0]});
   expect(issues(n)).toMatch(/Detached island/);expect(issues(n)).toMatch(/Coincident/);
 });
 it("warns on overlap, incorrect bore, missing host and invalid clocking",()=>{
   const n=assembly();
   n.nodes[2].installed!.sizeMm=5000;n.nodes[2].installed!.flatSide=[1,0,0];
   n.nodes[5].deadLeg!.hostSegmentId="unknown";
   n.segments[3].wallThicknessMm=60;
   for(const text of ["Overlapping","unit normal","annulus","host is no longer"])expect(issues(n)).toContain(text);
 });
 it("rejects a skew tee and a folded bend",()=>{
   const n=assembly();
   n.nodes[4].positionM=[4.1,1,0];expect(issues(n)).toMatch(/perpendicular/);
   n.nodes[4].positionM=[4,1,0];n.nodes[5].positionM=[4,2,0];expect(issues(n)).toMatch(/elbow angle/);
 });
 it("recomputes guide and rest after a route edit, preserves original",()=>{
   const n=assembly(),hostSegmentId=n.segments[2].id;
   n.nodes[3].supports=[{family:"REST",id:"r",hostSegmentId},{family:"GUIDE",id:"g",hostSegmentId,
     gapMm:3,localGuide:{stiffnessNmm:200,up:[0,1,0],restId:"r"}}];
   const first=updateInstalledHosts(n);
   expect(first.nodes[3].supports![1].sourceAttrs?.direction).toEqual([0,0,1]);
   n.nodes[3].positionM=[6,0,1];n.nodes[2].installed=undefined;
   const next=updateInstalledHosts(n);
   expect(next.nodes[3].supports![1].sourceAttrs?.direction).toEqual([-1,0,0]);
   expect(n.nodes[3].supports![1].sourceAttrs).toBeUndefined();
   n.nodes[3].positionM=[6,1,0];expect(issues(n)).toMatch(/parallel/);
 });
 it("does not alias a collinear up vector",()=>{
   expect(()=>pipeFrame([1,0,0],[-1,0,0])).toThrow();
   for(const [x,R] of [[2,0],[3,0],[5,-400],[-5,400]]){
     expect(gapResponse([0,0,1],[3,9,x],3,200)[2]).toBeCloseTo(R);
   }
 });
});
describe("projection scope",()=>{
 it("measures the arc once, in either traversal, and updates terminal reach",()=>{
   const n=updateInstalledHosts(assembly()),id=n.nodes[4].id;
   expect(n.nodes[5].deadLeg?.lengthM).toBeCloseTo(1.35,12);
   const direct=branchPath(n,installPiping(n),id,4);
   n.segments.reverse();const reversed=branchPath(n,installPiping(n),id,4);
   expect(reversed.pts).toEqual(direct.pts);
   expect(reversed.lengths.reduce((a,b)=>a+b,0)).toBeCloseTo(2+.15*Math.PI/2,12);
   expect(reversed.pts[6][2]).toBeCloseTo(.15*(1-Math.SQRT1_2),12);
   n.nodes[5].kind="free";expect(()=>branchPath(n,installPiping(n),id,4)).toThrow(/blind/);
 });
 it("does not combine two different acoustic fluids",()=>{
   const n=assembly();n.segments.at(-1)!.speedOfSoundMs=500;
   expect(()=>branchAcoustic(n,installPiping(n),n.nodes[4].id,2,.001,5,150,291,.012,.000012)).toThrow(/consistent/);
 });
 it("rejects remote tee cuts and inadmissible grids",()=>{
   const n=assembly(),layout=installPiping(n);
   const project=(m:number,h:number)=>localTee(layout,n.nodes[1].id,m,material,h,.5,1e6,0);
   expect(project(24,1).mesh.branchWallMm).toBe(6.02);
   expect(()=>project(24,5)).toThrow(/cuts/);
   expect(()=>project(19,1)).toThrow(/multiples/);
   for(const text of ["2,1,3","0,2,4","1,2,2","1,,3","0.5,2,4","1,2"])expect(()=>levels(text)).toThrow();
 });
 it("keeps original loads and support indices, requires current binding",()=>{
   const pipingNetwork=buildBeamBenchmarkNetwork("CA-B03");
   const pipeStressSpec=reviewNetworkForPipeStress(pipingNetwork,beamBenchmarkReview(pipingNetwork)!).spec!;
   const state={pipingNetwork,pipeStressSpec,stressBinding:bindStress(pipingNetwork,pipeStressSpec)};
   const d=beamDeck(state,4);
   expect(d.supports).toEqual(pipeStressSpec.supports);
   expect(d.elements).toHaveLength(pipeStressSpec.elements.length*4);
   expect(d.nodesM.slice(0,pipeStressSpec.nodesM.length)).toEqual(pipeStressSpec.nodesM);
   pipingNetwork.nodes[0].positionM=[4,5,6];
   expect(()=>beamDeck(state,4)).toThrow(/reviewed beam/);
 });
 it("resolves a 10000-instance ray to its own ID",()=>{
   const b=spanBatch(10000),c=new Color(0x137795);
   for(let i=0;i<10000;i++)b.add([i,0,0],[i,1,0],.1,"s"+i,c);
   b.finish();b.mesh.updateMatrixWorld();
   for(const i of [0,500,9999]){
     const ray=new Raycaster(new Vector3(i,.5,3),new Vector3(0,0,-1));
     expect(pickInstance(ray.intersectObject(b.mesh)[0])?.id).toEqual("s"+i);
   }
 });
});
