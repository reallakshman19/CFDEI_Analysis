import {expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {installPiping,updateInstalledHosts,type Vec3} from "@g3d/core-contracts";
import {buildBeamBenchmarkNetwork} from "../src/ui/piping/pipeStressBenchmarkCatalog";
import {emptyNetwork,route,changeKind} from "../src/ui/piping/modelCommands";
import {dimensionSchedule,supportFile,restoreSupports} from "../src/ui/piping/installationSchedule";
import {assembly,initial} from "../src/ui/piping/assembly";
import {pressureReceipt,addPoint} from "../src/ui/piping/thrust";
import {transferEnds} from "../src/ui/piping/reactionTransfer";
import {mapPorts} from "../src/ui/piping/portActions";
import {localTee} from "../src/ui/piping/studyProjection";
import {advanceContacts,contact} from "../src/ui/piping/contactPath";
import {relativeAdapter} from "../../../packages/solver-fea/src/teeRelative";
import {stationSolve} from "../../../packages/solver-fea/src/teeStations";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";

function network(){
 let n=emptyNetwork();
 const append=(i:number,d:Vec3,branch=false)=>{
   n=route(n,n.nodes[i].id,d,{...buildBeamBenchmarkNetwork("CA-B03").segments[0],
    outerDiameterMm:branch?114.3:273.1,wallThicknessMm:branch?6.02:9.27,speedOfSoundMs:420,
    fluidPhase:"gas",fluidDensityKgM3:18,operatingPressurePa:1e6}).net;
 };
 append(0,[2,0,0]);append(1,[2,0,0]);append(1,[0,0,-1],true);
 n=changeKind(n,n.nodes[0].id,"anchor");
 n=changeKind(n,n.nodes[1].id,"tee");
 return dimensionSchedule(n,"N-2,tee,250,200","trial").next;
}
it("maps an actual shell case including reverse run, cap shift and pressure ownership",async()=>{
 const bytes=(s:string)=>readFileSync(new URL("../../../packages/solver-fea/src/"+s,import.meta.url));
 await wasm.default({module_or_path:bytes("wasm-pkg-seq/fea_kernel_rs_bg.wasm")});
 const instance=new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(bytes("tee_relative.wasm"))),{});
 const solve=relativeAdapter(instance.exports as unknown as Parameters<typeof relativeAdapter>[0]);
 const n=network(),layout=installPiping(n),id=n.nodes[1].id;
 const mesh=wasm.generate_tee_shell_mesh_wasm({header_od_mm:273.1,header_wall_mm:9.27,header_length_m:1,
    branch_od_mm:114.3,branch_wall_mm:6.02,branch_length_m:.5,n_circ:24,n_rings:6,n_back:8,n_end:4,n_branch:6,pad_thickness_mm:0});
 const deck={...localTee(layout,id,24,{youngsModulusPa:192.4e9,poissonsRatio:.3,densityKgM3:7850},1,.5,1e6,-500),
   rightHand:true,borePressure:true,relativeRotation:true} as const;
 const result=stationSolve(mesh,deck,solve);
 const transfer=transferEnds({kind:"tee",n:24,deck,result,elapsedMs:0})!;
 const packet={deck,transfer,frame:"tee",action:"on adjacent bodies"};
 const v:Record<string,string>={...initial(n),actionFile:JSON.stringify(packet),actionPlus:n.segments[0].id,
  actionTee:id,actionRef:"unit",thrust:"closed",gauge:"1",load:n.nodes[2].id,basis:"unit",[id+":0"]:"46"};
 const q=mapPorts(layout,v);
 expect(q.axes[0][0]).toBe(-1);expect(q.axes[1][2]).toBe(-1);
 expect(q.applied.momentNm[0]).toBeCloseTo(500,-1);
 expect(q.errorNm).toBeLessThan(1e-8);
 expect(assembly(n,layout,v).actions).toBeUndefined();
 v.actionMode="apply";v.actionGeometry=q.geometry;
 expect(assembly(n,layout,v).actions!.ports).toHaveLength(2);
 expect(()=>assembly(n,layout,{...v,gauge:"2"})).toThrow(/gauge/);
 expect(()=>assembly(n,layout,{...v,actionGeometry:"moved"})).toThrow(/geometry/);
 const check=(patch:object)=>mapPorts(layout,{...v,actionFile:JSON.stringify({...packet,...patch})});
 expect(()=>check({units:"mm"})).toThrow();
 expect(()=>check({action:"on pipe"})).toThrow();
 expect(()=>check({transfer:[transfer[0],transfer[0]]})).toThrow();
 expect(()=>check({deck:{...deck,mesh:{...deck.mesh,branchWallMm:4}}})).toThrow(/bore/);
 transfer[0].atCapNm[2]+=1;
 expect(()=>check({})).toThrow(/transport/);
});
it("catches duplicated pressure pairs even when their net action vanishes",()=>{
 const n=network(),id=n.nodes[1].id;
 const {deck,thrust}=assembly(n,installPiping(n),{...initial(n),thrust:"closed",gauge:"1",
    basis:"trial",load:n.nodes[2].id,[id+":0"]:"12"});
 const faces=thrust!.faces;
 expect(pressureReceipt(deck,faces,[]).maxNodeErrorN).toBe(0);
 for(const f of faces)addPoint(deck,f.nodeIndex,f.forceN);
 expect(pressureReceipt(deck,faces,[]).maxNodeErrorN).toBeGreaterThan(50000);
 expect(()=>pressureReceipt(deck,[...faces,faces[0]],[])).toThrow(/Duplicate/);
});
it("keeps matching support IDs and rejects stale axes and colliding records",()=>{
 const n=network(),hostSegmentId=n.segments[1].id;
 n.nodes[2].supports=[{family:"REST",id:"rest",hostSegmentId,gapMm:0},{family:"GUIDE",id:"guide",hostSegmentId,
   gapMm:1,localGuide:{up:[0,1,0],stiffnessNmm:2,restId:"rest"}}];
 const net=updateInstalledHosts(n);
 const file=supportFile(net,4),parse=()=>restoreSupports(net,JSON.stringify(file));
 expect(parse().next.nodes).toEqual(net.nodes);
 file.ports[1].records[0].sourceAttrs!.direction=[1,0,0];
 expect(parse).toThrow(/direction/);
 file.ports[1].records[0].id=file.ports[0].records[0].id;
 expect(parse).toThrow(/duplicate/);
 file.network="other";expect(parse).toThrow(/network/);
});
it("rejects duplicate fitting rows without mutating the route",()=>{
 const n=network();
 expect(()=>dimensionSchedule(n,"N-2,tee,300,200\nN-2,tee,150,100","study")).toThrow();
 expect(n.nodes[1].installed!.sizeMm).toBe(250);
});
it("finds contact in physical order, independently of record ordering",()=>{
 const laws=[0,1].map(i=>contact({kind:"rest_y",nodeIndex:i,gapM:i?.001:.002,frictionMu:.25,stiffnessNm:1e6},i,.25,2e6));
 const C=Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>i===j?2e-6:i%3===j%3?1e-6:0));
 for(const order of [laws,laws.slice().reverse()]){
   const r=advanceContacts(order,[0,1],C,[.003,-.004,0,.002,-.004,0]);
   expect(r.events.map(e=>e.index)).toEqual([1,0]);
   expect(r.events[0].fraction).toBeCloseTo(.25,8);
   expect(r.events[1].fraction).toBeCloseTo(.625,8);
   expect(r.errorM).toBeLessThan(1e-10);
 }
});
