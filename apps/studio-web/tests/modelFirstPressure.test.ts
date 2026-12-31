import {it,expect,describe} from "vitest";
import {installPiping} from "@g3d/core-contracts";
import {buildBeamBenchmarkNetwork} from "../src/ui/piping/pipeStressBenchmarkCatalog";
import {initial,assembly} from "../src/ui/piping/assembly";
import {applyThrust,sumWrench} from "../src/ui/piping/thrust";
import {projectRows,resolveRows,sourceMaterial} from "../src/ui/piping/assemblySources";
import {domain} from "../src/ui/piping/flowProjection";
import {bindFlow,insertLength,settingsFor} from "../src/ui/piping/installedDomain";
import {changeKind,emptyNetwork,route} from "../src/ui/piping/modelCommands";

function control(){
 const n=buildBeamBenchmarkNetwork("CA-B03");
 const v={...initial(n),basis:"geometry control",load:"B",gauge:"1",thrust:"closed"} as Record<string,string>;
 return {n,v,build:()=>assembly(n,installPiping(n),v)};
}
describe("axial end ownership",()=>{
 it("preserves the sign at both ends and combines applied forces",()=>{
   const {build,v}=control();
   v.fx="50";
   const {deck,thrust}=build(),force=Math.PI*.20274**2/4*1e6;
   expect(thrust!.applied.forceN[0]).toBeCloseTo(0);
   expect(deck.occasionalForces![0].forceN[0]).toBeCloseTo(force+50);
   expect(deck.occasionalForces![1].forceN[0]).toBeCloseTo(-force);
   expect(deck.elements[0].pressurePa).toBe(0);
 });
 it("keeps the excluded end moment and reverses the cut",()=>{
   const {n,v,build}=control();
   n.nodes.forEach(q=>q.positionM[1]=2);
   v.thrust="cut";expect(build).toThrow(/terminal/);
   v["cut:A"]="yes";const r=build().thrust!;
   expect(r.excluded.forceN[0]).toBeLessThan(0);
   expect(r.applied.momentNm[2]).toBeCloseTo(2*r.excluded.forceN[0]);
   v["cut:B"]="yes";expect(build().thrust!.applied.forceN).toEqual([0,0,0]);
 });
 it("refuses to count pressure twice",()=>{
   const {n,v,build}=control();v.thrust="off";
   const {deck}=build();deck.elements[0].pressurePa=1;
   v.thrust="closed";expect(()=>applyThrust(n,installPiping(n),deck,v)).toThrow(/already/);
   v.gauge="-1";expect(build).toThrow(/gauge/);
 });
 it("includes free couples and all three components",()=>{
   const r=sumWrench([{pointM:[1,2,3],forceN:[3,2,1],momentNm:[1,2,3]}]);
   expect(r.momentNm).toEqual([-3,10,-1]);
 });
});
describe("project data and control boundaries",()=>{
 it("retains tabulated hot and cold properties and warns on extrapolation",()=>{
   const {v,build}=control();
   v.grade="SA_106_B";v.tempC="200";v.young="1";
   expect(build().deck.youngsModulusPa).toBeCloseTo(192.4e9);
   v.tempC="1000";expect(sourceMaterial(v)!.warnings).toBeTruthy();
   v.grade="unknown";expect(build).toThrow(/grade/);
 });
 it("rejects stale rigid mass offsets after a change of axis or size",()=>{
   let n=emptyNetwork();
   const s=buildBeamBenchmarkNetwork("CA-B03").segments[0];
   for(const od of [60,40])n=route(n,n.nodes.at(-1)!.id,[1,0,0],{...s,outerDiameterMm:od,wallThicknessMm:2}).net;
   n=changeKind(n,n.nodes[0].id,"anchor");
   const q=n.nodes[1];q.kind="reducer";q.installed={kind:"reducer",sizeMm:200,reference:"control"};
   const l=installPiping(n),v=initial(n);v.basis="specified mass";v[q.id+":0"]="2";
   const rows=JSON.parse(JSON.stringify(projectRows(n,l,v)));
   expect(resolveRows(n,l,rows).fields[q.id+":0"]).toBe("2");
   rows[q.id].axes.reverse();expect(resolveRows(n,l,rows).fields).toEqual({});
   rows[q.id].axes.reverse();rows[q.id].wallMm[0]=1;expect(resolveRows(n,l,rows).fields).toEqual({});
 });
 it("preserves submillimetre host dimensions entered in the workbench",()=>{
   const n=emptyNetwork(),s=control().n.segments[0];
   expect(route(n,n.nodes[0].id,[insertLength,0,0],s).net.nodes[1].positionM[0]).toBeCloseTo(insertLength,9);
 });
 it("maps the insert datum on a reversed host and refuses a mismatched bore",()=>{
   const {n}=control();n.nodes[1].positionM=[-insertLength,0,0];
   const v={...settingsFor("insert"),regime:"bubbly"};
   const bind=()=>bindFlow(domain(n,installPiping(n)),"insert",v,4);
   expect(bind).toThrow(/50 mm/);
   Object.assign(n.segments[0],{outerDiameterMm:54,wallThicknessMm:2});
   const m=bind().mapping;expect(m.zAxis[2]).toBe(-1);
   expect(m.stations[2].xM).toBeCloseTo(-m.inletLocalX);
   expect(m.patches.walls[0].id).toBe("beam-control");
 });
});
