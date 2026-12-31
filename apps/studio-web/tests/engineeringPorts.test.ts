import {describe,it,expect} from "vitest";
import {installPiping,modelInputs,type PipingNetworkSpec as Net} from "@g3d/core-contracts";
import {emptyNetwork,changeKind} from "../src/ui/piping/modelCommands";
import {makeRecipe,routeAssembly,moveSupport,placeSupport,restraint,supportRun} from "../src/ui/piping/routeAssembly";
import {reviewMass} from "../src/ui/piping/massReview";
import {initial,assembly} from "../src/ui/piping/assembly";
import {compareValue,differences} from "../src/ui/piping/Refinements";
import series from "../src/ui/piping/refinementRecords.json";
import {heading,workAudit,probeRecovery} from "../src/ui/piping/transferChecks";
import {closedBranches,runScreen,spanFields} from "../src/ui/piping/screeningSetup";
import {readPressure,requestedLocations,pressureUpdate,unseenPressure} from "../../../services/openfoam-daemon/probeHistory.mjs";
import {parseProbePressureText} from "@g3d/solver-cfd-lbm";

import {EmpiricalEngine} from "@g3d/ei-empirical";
const engine=new EmpiricalEngine();
const pipe={npsLabel:'4"',schedule:"40",outerDiameterMm:114.3,wallThicknessMm:6.02,sectionSource:"documented test",
 fluidPhase:"gas",fluidDensityKgM3:18,fluidVelocityMs:24,speedOfSoundMs:420,supportClass:"medium",operatingPressurePa:2000000} as const;
const recipe=(command:string)=>makeRecipe("line","controlled test",command,pipe);
const start=emptyNetwork();
const make=(cmd:string)=>routeAssembly(start,start.nodes[0].id,recipe(cmd));
const valve="+X 2 V:200:180:12.5:2:3:4 3 !G:1:+Y:0:2:1000 R:250 +Z 2";
describe("Route templates · #52",()=>{
 it("retains specified viscosity and rejects incomplete process metadata",()=>{
   const section={...pipe,fluidViscosityPaS:2.3e-5},r=makeRecipe("V","process","+X 2",section);
   const run=()=>routeAssembly(start,start.nodes[0].id,r);
   expect(run().net.segments[0].fluidViscosityPaS).toBe(2.3e-5);
   r.section.fluidDensityKgM3=-2;
   expect(run).toThrow("section");
   r.section.fluidDensityKgM3=18;
   r.section.fluidViscosityPaS=0;
   expect(run).toThrow("section");
 });
 it.each(["+X 2 3","+Y 1 R:250 +X 3",valve])("places twice in new identity · %s",command=>{
   const a=make(command),b=routeAssembly(a.net,a.id,recipe(command));
   const ids=[...b.net.nodes,...b.net.segments,...b.net.nodes.flatMap(n=>n.supports??[])].map(x=>x.id);
   expect(new Set(ids).size).toBe(ids.length);
   expect(b.issues).toEqual([]);expect(start.nodes).toHaveLength(1);
 });
 it("measures from installed faces and preserves IDs during repair",()=>{
   const a=make(valve),n=a.net.nodes.at(-1)!;
   expect(a.positions[0]).toEqual([3.1,0,0]);
   const moved=moveSupport(a.net,n.id,1.3),next=moved.nodes.at(-1)!;
   expect(next.positionM[0]).toBeCloseTo(3.4);expect(supportRun(moved,n.id).station).toBeCloseTo(1.3);
   expect(next.supports!.map(s=>s.id)).toEqual(n.supports!.map(s=>s.id));
   expect(next.supports![0].sourceAttrs?.stationHistory).toHaveLength(1);
   expect(()=>moveSupport(moved,n.id,2.9)).toThrow();
 });
 it("projects the inclusive mass once with the specified CG and both support laws",()=>{
   const a=make(valve),net=changeKind(a.net,start.nodes[0].id,"anchor");
   const result=assembly(net,installPiping(net),{...initial(net),load:a.id,basis:"manual inclusive test"});
   expect(result.deck.rigidBodies!.map(b=>b.massKg)).toEqual([12.5]);
   expect(result.deck.rigidBodies![0].cogM).toEqual([2.002,.003,.004]);
   expect(result.deck.supports.map(s=>s.kind).sort()).toEqual(["anchor","guide_gap","rest_y"]);
 });
 it("translates without changing mass, invalidates resized or rotated fittings",()=>{
   const a=make(valve).net,node=a.nodes[1],k=node.id+":0";
   const b=structuredClone(a);b.nodes.forEach(n=>n.positionM[1]+=5);
   expect(reviewMass(a,b).assemblyInputs![k]).toBe("12.5");
   b.nodes[1].installed!.sizeMm++;
   const c=reviewMass(a,b);
   expect(c.assemblyInputs![k]).toBe("");expect(c.massChanges?.[0].kg).toBe("12.5");
   const rotated=structuredClone(a);rotated.nodes.forEach(n=>{const [x,y,z]=n.positionM;n.positionM=[-y,x,z];});
   expect(reviewMass(a,rotated).assemblyInputs![k]).toBe("");
   expect(modelInputs({...a,routeTemplates:[recipe(valve)]})).toEqual(modelInputs(a));
 });
 it.each(["+X 1 +Y 1","+X 1 !A:1","+X 1 !G:0.5:+X:0:1:200","+X 1 R:10 +Y 1","+X 1 V:200:180:-1:0:0:0 3","+X 1 -X 1","+X 1 V:200:180:1:0:0:0","+X 1 T:100:200 1"])("rejects ambiguous or unsafe command · %s",cmd=>{
   expect(()=>make(cmd)).toThrow();expect(start.segments).toHaveLength(0);
 });
 it("protects source models and explicit stations",()=>{
   const a=make("+X 2").net,s=a.segments[0];
   expect(()=>placeSupport(a,s.id,0,restraint("A"),"row")).toThrow();
   expect(()=>routeAssembly({...a,segments:[{...s,sourceBinding:{componentId:"a",segmentId:"b",startAnchorId:"c",endAnchorId:"d"}}]},a.nodes[1].id,recipe("+X 1"))).toThrow();
 });
});
const probe="# Probe 0 (0 0 0)\n# Probe 1 (0 1 0)\n# Time 0 1\n0 1 2\n1 3 4";
describe("Pressure recovery · #13",()=>{
 it.each([1,2,4])("preserves %s channels",n=>{
   const ids=Array.from({length:n},(_,i)=>i);
   const text=ids.map(i=>"# Probe "+i+" (0 0 "+i+")").join("\n")+"\n# Time "+ids.join(" ")+"\n1 "+ids.join(" ");
   expect(parseProbePressureText(text)[0].pressuresPa).toEqual(ids);
 });
 it("checks requested members and retains a labelled legacy table",()=>{
   const xyz=requestedLocations("acousticProbes { probeLocations ((0 0 0)(0 1 0)); }");
   expect(readPressure(probe,xyz)[0].identity).toBe("matched");
   expect(readPressure("0 0\n1 1")[0].identity).toBe("column-only");
   expect(()=>readPressure(probe,[[0,0,0],[0,0,1]])).toThrow();
   expect(probeRecovery(probe,"","m²/s²","1000").channels[1]).toMatchObject({meanPa:3000,rmsFluctuationPa:1000});
 });
 it.each([probe.replace("Time 0 1","Time 1 0"),probe.replace("Probe 1","Probe 0"),probe.replace("3 4","3"),probe.replace("3 4","3 NaN"),
   probe.replace("1 3 4","0 3 4"),probe.replace("0 1 0","0 0 0"),probe.replace("# Time 0 1","")])("warns on invalid native inputs",input=>expect(()=>parseProbePressureText(input)).toThrow());
 it("defers a split number during polling and checks the final row at exit",()=>{
   const sent=pressureUpdate([],probe,undefined,false);
   expect(sent).toHaveLength(1);
   expect(pressureUpdate(sent,probe+".5",undefined,false)).toEqual([]);
   expect(pressureUpdate(sent,probe+".5",undefined,true)[0].pressuresPa).toEqual([3,4.5]);
   expect(()=>pressureUpdate(sent,probe.slice(0,-2),undefined,true)).toThrow();
 });
 it("reconciles a repeated restart boundary only if values match",()=>{
   const prev=readPressure(probe);
   expect(unseenPressure(prev,readPressure(probe.replace("0 1 2\n","")+"\n2 4 5"))).toHaveLength(1);
   expect(()=>unseenPressure(prev,readPressure(probe.replace("0 1 2","0 1 8")))).toThrow();
   expect(unseenPressure(prev,readPressure(probe+"\n2 4 5"))).toHaveLength(1);
   expect(()=>unseenPressure(prev,readPressure(probe.replace("3 4","4 4")))).toThrow();
 });
});
const history=(b:number[])=>heading+"\n"+[["CFD",[0,.0008,.002]],["FEA",b]].flatMap(([side,values])=>
 (values as number[]).map((x,i)=>[side,i,i/2,"p",1,0,0,x,0,0].join(","))).join("\n");
describe("Signed window work · #12",()=>{
 it("finds cancellation despite matching signed totals",()=>{
   const r=workAudit(history([0,.001,.002]));expect(r.cfdJ).toBe(r.feaJ);expect(r.relative).toBeCloseTo(.2,12);
   expect(r.peakRelative).toBeCloseTo(1/6,12);
 });
 it("reports opposite signs, zero scale and trapezoidal force",()=>{
   expect(workAudit(history([0,-.0008,-.002])).relative).toBeCloseTo(2);
   expect(workAudit(history([0,0,0]).replaceAll(",1,0,0,",",0,0,0,")).relative).toBeNull();
   expect(workAudit(history([0,.001,.002]).replace("0.5,p,1","0.5,p,3")).windows[0].cfdJ).toBeCloseTo(.0016,12);
 });
 const raw=history([0,.001,.002]);
 it.each([raw.split("\n").slice(0,-1).join("\n"),raw.replace("0.5,p","0.4,p"),raw.replace("0.5,p","0.5,q"),raw.replace(".001","NaN"),raw.replace("CFD,1","CFD,3"),raw.replace("fx_N","fx_kN")])("rejects inconsistent paired data",s=>expect(()=>workAudit(s)).toThrow());
});
describe("Refinement · #9",()=>{
 it("retains the complete signed registry and all adverse statuses",()=>{
   const rows=series.groups.flatMap(g=>g.rows as {status:string;receipt_sha256:string|null}[]);
   expect(series.groups).toHaveLength(9);expect(rows).toHaveLength(45);
   expect(rows.filter(r=>r.status==="REFERENCE_DISCREPANCY")).toHaveLength(21);
   expect(rows.filter(r=>r.status==="EXECUTED_SCOPE_NOT_QUALIFIED")).toHaveLength(24);
   expect(rows.every(r=>r.receipt_sha256?.length===64)).toBe(true);
 });
 it("changes one refinement dimension at a time",()=>{
   const g=series.groups[0] as unknown as Parameters<typeof differences>[0];
   const space=differences(g,"drag",false),time=differences(g,"drag",true);
   expect(space[3].prior).toBe(g.rows[0].id);expect(space[1].delta).toBeNull();
   expect(time[3].delta).toBeNull();expect(time[1].prior).toBe(g.rows[0].id);
 });
 it.each([[null,"Unassessed"],[NaN,"Unassessed"],[1,"Outside range"],[-1,"Inside range"],[-2,"Inside range"]] as const)("scores signed bounds",(v,status)=>expect(compareValue(v,[-2,-1])).toBe(status));
 it("keeps unbounded metrics diagnostic",()=>expect(compareValue(0,null)).toBe("Diagnostic only"));
});
describe("Engineering setup and explicit sweeps · #5",()=>{
 const inputs={density_kg_m3:18,velocity_m_s:24,viscosity_pa_s:.00002,sound_m_s:420,main_id_m:.2,diameter_m:.1,length_m:1,end_correction_factor:.4};
 it("binds only a single tee-to-blind leg",()=>{
   const net:Net=make("+X 2 2").net;
   net.nodes[1]={...net.nodes[1],kind:"tee",installed:{kind:"tee",sizeMm:180,branchMm:150,reference:"test"}};
   net.nodes.push({id:"end",kind:"dead_leg",label:"Closed",positionM:[2,2,0]});
   net.segments.push({...net.segments[0],id:"branch",startNodeId:net.nodes[1].id,endNodeId:"end"});
   const l=installPiping(net),s=net.segments[0],opts=closedBranches(net,l,s);
   expect(opts).toHaveLength(1);expect(spanFields("fip_t26",s,l,opts[0]).length_m).toBeCloseTo(1.85);
   net.nodes[3].kind="elbow";expect(closedBranches(net,l,s)).toEqual([]);
 });
 it("evaluates each row without mutating the baseline, including adverse velocities",()=>{
   expect(runScreen(engine,"fip_t26",inputs,"length_m","1,2,4").map(v=>v.result.values.acoustic_hz)).toEqual([86.52,43.26,21.63]);
   expect(inputs.length_m).toBe(1);
   expect(runScreen(engine,"fip_t26",inputs,"velocity_m_s","0,24,421").at(-1)!.result.domainStatus).toBe("out_of_domain");
 });
 it.each(["1","1,1","1,","NaN,1","-1,2","1,2,3,4,5,6,7,8,9,10,11,12,13"])("rejects malformed sweep %s",raw=>expect(()=>runScreen(engine,"fip_t26",inputs,"length_m",raw)).toThrow());
});

import {discrepancyReview} from "../src/ui/piping/Refinements";
describe("Paired recovery follow-up",()=>{
 it("keeps all historical discrepancies and their source IDs",()=>{
   const rows=discrepancyReview();
   expect(rows).toHaveLength(21);
   expect(new Set(rows.map(r=>r.id)).size).toBe(21);
   expect(rows.every(r=>r.receipt)).toBe(true);
 });
 for(const part of ["B:150:150:+Y:1:114.3:6.02","B:150:130:+Z:1:88.9:5.49","D:200:88.9:5.49"]){
   it.each(["!A:0.75","!G:0.75:+Y:0:2:1000"])("places "+part+" and %s",law=>{
     const r=make("+X 2 "+part+":12.5:2:3:4 3 "+law);
     expect(r.issues).toEqual([]);
     expect(r.positions[0][0]).toBeCloseTo(part.startsWith("B")?2.9:2.85,10);
     expect(r.net.assemblyInputs?.[r.net.nodes[1].id+":0"]).toBe("12.5");
   });
 }
 it.each(["B:150:150:+X:1:114.3:6","B:150:150:+Y:0.1:114.3:6","D:200:114.3:5","D:0:88:4","D:200:88:50"])("rejects invalid %s",part=>{
   expect(()=>make("+X 2 "+part+":12:0:0:0 3")).toThrow();
 });
});

import {gridEffects} from "../src/ui/piping/Refinements";
import {momentHeading} from "../src/ui/piping/transferChecks";
describe("Offset moment and rotation work",()=>{
 const row=(side:string,i:number,m:number,r:number)=>[side,i,i,"p",0,0,0,0,0,0,0,0,m,0,0,r].join(",");
 const trace=(r:number)=>[momentHeading,row("CFD",0,2,0),row("CFD",1,4,.1),row("FEA",0,2,0),row("FEA",1,4,r)].join("\n");
 it("integrates varying torque with its signed small rotation",()=>{
   const r=workAudit(trace(.1));expect(r.feaRotationJ).toBeCloseTo(.3,12);
   expect(r.relative).toBe(0);expect(r.windows[0].feaTranslationJ).toBe(0);
 });
 it("retains opposite and missing work",()=>{
   expect(workAudit(trace(-.1)).reversals).toBe(1);
   expect(workAudit(trace(0)).relative).toBe(1);
 });
 it.each(["NaN","Infinity","0,0",""])("refuses malformed rotations %s",x=>{
   expect(()=>workAudit(trace(.1).replace(/0\.1$/,x))).toThrow();
 });
 it("keeps the mesh and step contrasts additive",()=>{
   expect(gridEffects()).toHaveLength(18);
   for(const r of gridEffects())for(const m of r.metrics){
     if(m.finest==null)continue;
     expect(m.finest+m.meshDelta!+m.timeDelta!+m.interaction!).toBeCloseTo(m.value!,12);
     if(r.mesh===r.fine||r.step===r.dt)expect(m.interaction).toBeCloseTo(0,12);
   }
 });
});
