import {it,expect,describe} from "vitest";
import {installPiping} from "@g3d/core-contracts";
import {buildBeamBenchmarkNetwork} from "../src/ui/piping/pipeStressBenchmarkCatalog";
import {changeKind,emptyNetwork,route} from "../src/ui/piping/modelCommands";
import {initial,assembly} from "../src/ui/piping/assembly";
import {domain,evaluateFlow,flowSettings,type Params} from "../src/ui/piping/flowProjection";
import {projectLoads} from "../src/ui/piping/lineLoads";
import {comparisons} from "../src/ui/piping/convergence";

function line(bores=[40,20,40]){
 const template=buildBeamBenchmarkNetwork("CA-B03").segments[0];
 let n=emptyNetwork();
 for(const bore of bores)n=route(n,n.nodes.at(-1)!.id,[1,0,0],{...template,outerDiameterMm:bore+4,wallThicknessMm:2}).net;
 n=changeKind(n,n.nodes[0].id,"anchor");
 for(const node of n.nodes.slice(1,-1)){
   node.kind="reducer";node.installed={kind:"reducer",sizeMm:200,reference:"test control"};
 }
 return n;
}
function review(){
 const n=line(),v=initial(n);v.load=n.nodes.at(-1)!.id;v.basis="specified masses";
 v[n.nodes[1].id+":0"]="4";v[n.nodes[2].id+":0"]="2";v[n.nodes[1].id+":3"]="40";
 return {n,v,build:()=>assembly(n,installPiping(n),v)};
}
const params=Object.fromEntries(Object.entries(flowSettings).map(([k,v])=>[k,v[1]])) as Params;

describe("face-to-face structural projection",()=>{
 it("retains source IDs and trims both clear spans without adding duplicate weight",()=>{
   const {n,build}=review(),before=structuredClone(n),r=build();
   expect(n).toEqual(before);
   expect(r.deck.reviewedSource!.supportRecordIds).toEqual([n.nodes[0].supports![0].id]);
   expect(r.deck.rigidBodies!.map(b=>b.massKg)).toEqual([4,2]);
   expect(r.deck.rigidBodies![0].cogM[2]).toBeCloseTo(.04,10);
   expect(r.members.reduce((a,b)=>a+b.lengthM,0)).toBeCloseTo(2.6,10);
   expect(r.deck.elements.every(e=>e.pressurePa===0)).toBe(true);
   expect(r.processPa[0].pressure).toBe(n.segments[0].operatingPressurePa);
 });
 it("rejects unspecified mass or an unreviewed load port",()=>{
   const {v,n,build}=review();
   v[n.nodes[2].id+":0"]="";expect(build).toThrow();
   v[n.nodes[2].id+":0"]="0";v.load=n.nodes[2].id;expect(build).toThrow(/load port/);
 });
 it("never silently projects a missing law or obsolete host",()=>{
   const {n,build}=review();
   n.nodes[0].supports![0].hostSegmentId="removed";expect(build).toThrow(/host/);
   n.nodes[0].supports=[];expect(build).toThrow(/missing restraint/);
 });
 it("rebuilds eccentric ports after edits and rejects a lost support",()=>{
   const {n,build}=review();
   n.nodes[1].installed!.flatSide=[0,1,0];
   const d=build().deck,link=d.rigidBodies![0];
   expect(d.nodesM[link.endNode][1]-d.nodesM[link.startNode][1]).toBeCloseTo(.01,10);
   n.nodes[2].supports=[{family:"REST",id:"extra"}];expect(build).toThrow(/restraints/);
 });
 it("transfers integrated forces, first moment and work on the clear span",()=>{
   const {n,v,build}=review();
   Object.assign(v,{loaded:n.segments[0].id,patches:"0.1,10\n0.8,-3",ua:"-3",ub:"2"});
   const r=build(),q=r.transfer!;
   expect(q.forceResidualN).toBeCloseTo(0,10);expect(q.momentResidualNm).toBeCloseTo(0,10);
   expect(q.workResidualJ).toBeCloseTo(0,10);
   expect(r.deck.occasionalForces!.reduce((s,f)=>s+f.forceN[1],0)).toBeCloseTo(7,10);
   expect(()=>projectLoads("0.95,8",.9,0,0)).toThrow(/outside/);
 });
});
describe("installed flow domain",()=>{
 it("orders zones by inlet ID and follows both face diameters",()=>{
   const n=line();n.segments.reverse();n.nodes.reverse();
   const d=domain(n,installPiping(n));
   expect(d.walls.length).toBe(5);expect(d.lengthM).toBeCloseTo(3,10);
   expect(d.inlet).toBe(n.nodes[3].id);expect(d.outlet).toBe(n.nodes[0].id);
   const r=evaluateFlow(d,"venturi",32,params);
   expect(r.throat!.speedMs).toBeCloseTo(4,10);expect(r.throat!.deltaPa).toBeCloseTo(-7500,9);
 });
 it("warns about a missing transition or unsupported eccentric flow",()=>{
   const n=line();n.nodes[1].installed!.flatSide=[0,1,0];
   expect(()=>domain(n,installPiping(n))).toThrow(/concentric/);
   delete n.nodes[1].installed;expect(()=>domain(n,installPiping(n))).toThrow();
 });
 it("balances nonperiodic inventory and rejects impossible phase fractions",()=>{
   const n=line([20]),d=domain(n,installPiping(n));
   const r=evaluateFlow(d,"slug",33,{...params,time:.23});
   expect(Math.abs(r.storageKgS!)).toBeGreaterThan(.001);
   expect(r.inKgS-r.outKgS).toBeCloseTo(r.storageKgS!,10);
   expect(()=>evaluateFlow(d,"slug",16,{...params,amplitude:1})).toThrow(/void/);
 });
 it("converges by refinement and conserves wall momentum",()=>{
   const n=line([20]),d=domain(n,installPiping(n));
   const err=[16,32,64].map(g=>{
     const r=evaluateFlow(d,"laminar",g,{...params,speed:.05});
     expect(r.outKgS).toBeCloseTo(r.inKgS,10);
     expect(r.pressureN!+r.wallN!).toBeCloseTo(0,10);
     return Math.abs(r.deltaPa!+4);
   });
   expect(err[2]).toBeLessThan(err[0]/15);expect(comparisons([])).toEqual([]);
 });
});
