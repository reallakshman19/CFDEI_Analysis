import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {describe,expect,it} from "vitest";
import {bindStress,modelInputs,networkLength,reviewNetworkForPipeStress,stressState} from "@g3d/core-contracts";
import {parseUxmlToPipingNetwork,exportPipingNetworkToUxml} from "@g3d/ei-aviff";
import {ASME_PIPE_SCHEDULES as db} from "../../../packages/ei-aviff/src/pipeSchedules";
import {buildBeamBenchmarkNetwork,beamBenchmarkReview} from "../src/ui/piping/pipeStressBenchmarkCatalog";
import {changeKind,emptyNetwork,resection,route,section,setGuideGap,splitSpan} from "../src/ui/piping/modelCommands";

function study(){
  const pipingNetwork=buildBeamBenchmarkNetwork("CA-B03");
  const pipeStressSpec=reviewNetworkForPipeStress(pipingNetwork,beamBenchmarkReview(pipingNetwork)!).spec!;
  return {pipingNetwork,pipeStressSpec,stressBinding:bindStress(pipingNetwork,pipeStressSpec)};
}
describe("study identity",()=>{
  it("invalidates a coordinate edit despite unchanged IDs and nominal lengths",()=>{
    const state=study();
    const n=state.pipingNetwork;
    expect(stressState(state)).toBe("current");
    n.nodes[1].positionM=[0,0,8];
    expect(networkLength(n)).toBe(8);
    expect(stressState(state)).toBe("historical");
  });
  it("distinguishes an unbound legacy review from an actual receipt",()=>{
    const {pipingNetwork,pipeStressSpec}=study();
    expect(stressState({pipingNetwork,pipeStressSpec})).toBe("unverified");
    expect(stressState({pipingNetwork})).toBe("none");
  });
  it("checks load, material, support, settings and section independently",()=>{
    const a=study();
    a.pipingNetwork.segments[0].operatingPressurePa=320000;
    expect(stressState(a)).toBe("historical");
    const b=study();
    b.pipeStressSpec.youngsModulusPa*=.9;
    expect(stressState(b)).toBe("historical");
    const c=study();
    c.pipingNetwork.nodes[0].supports=[];
    expect(stressState(c)).toBe("historical");
    expect(stressState({...study(),designTempC:100})).toBe("historical");
    const d=study();
    d.pipingNetwork.segments[0].wallThicknessMm-=.1;
    expect(stressState(d)).toBe("historical");
  });
  it("survives save, rename and duplicate display labels",()=>{
    const state=study();
    state.pipingNetwork.name="New name";
    state.pipingNetwork.nodes.forEach(n=>n.label="A");
    expect(stressState(JSON.parse(JSON.stringify(state)))).toBe("current");
  });
});

describe("section, connectivity and station commands",()=>{
  const part={...study().pipingNetwork.segments[0],...section(db,"10","40")!};
  it("requires an exact row and retains independent dimensions",()=>{
    expect(section(db,"10","not-a-schedule")).toBeUndefined();
    expect(section(db,"200","40")).toBeUndefined();
    expect(["10","6","4"].map(k=>section(db,k,"40")?.outerDiameterMm)).toEqual([273.1,168.3,114.3]);
    const n=study().pipingNetwork;
    const manual=resection(n,n.segments[0].id,{npsLabel:"Manual",outerDiameterMm:210,wallThicknessMm:8,sectionSource:"measurement"});
    expect(manual.segments[0].sectionSource).toBe("measurement");
    expect(n.segments[0].outerDiameterMm).toBe(219.1);
    expect(manual.nodes[1].branchOdMm).toBe(210);
  });
  it("splits within the span, retains IDs and leaves the parent untouched",()=>{
    const n=study().pipingNetwork, s=n.segments[0];
    const next=splitSpan(n,s.id,2.1).net;
    expect(next.segments[0].id).toBe(s.id);
    expect(next.segments[1].endNodeId).toBe(s.endNodeId);
    expect(networkLength(next)).toBeCloseTo(8,10);
    expect(n.segments).toHaveLength(1);
    for(const x of [0,-1,8,NaN])expect(()=>splitSpan(n,s.id,x)).toThrow();
    const attached=changeKind(n,n.nodes[1].id,"dead_leg");
    expect(()=>splitSpan(attached,s.id,3)).toThrow(/host/);
  });
  it("reconnects distinct ports, rejects duplicate and coincident joins",()=>{
    const n=emptyNetwork(), a=n.nodes[0].id;
    const b=route(n,a,[2,0,0],part);
    const c=route(b.net,b.id,[0,-3,0],part);
    const d=route(c.net,c.id,[0,0,0],part,a);
    expect(d.net.nodes).toHaveLength(3);
    expect(d.net.segments).toHaveLength(3);
    expect(()=>route(d.net,a,[0,0,0],part,c.id)).toThrow(/already/);
    expect(()=>route(n,a,[0,0,0],part)).toThrow();
    expect(()=>route(n,a,[0,0,0],part,a)).toThrow();
    expect(()=>route(n,a,[0,0,0],part,"removed")).toThrow();
  });
});
describe("source topology",()=>{
  const xml=readFileSync(resolve("apps/studio-web/tests/fixtures/uxml/WT01_C2.uxml"),"utf8");
  const n=parseUxmlToPipingNetwork(xml).network;
  it("passes the untouched original and a changed S-05 law through reimport",()=>{
    expect(exportPipingNetworkToUxml(n)===xml).toBe(true);
    const edited=setGuideGap(n,"S-05#2",7);
    const copy=exportPipingNetworkToUxml(edited);
    const restored=parseUxmlToPipingNetwork(copy).network;
    expect(restored.structuralSource!.supports).toHaveLength(11);
    expect(restored.structuralSource).toEqual(edited.structuralSource);
    const laws=restored.nodes.flatMap(node=>node.supports??[]);
    expect(new Set(laws.map(s=>s.id)).size).toBe(12);
    expect(laws.find(s=>s.id==="S-05#2")?.gapMm).toBe(7);
    expect(restored.segments.every(s=>!/^\d{3}"/.test(s.npsLabel))).toBe(true);
    expect(modelInputs(edited)).not.toBe(modelInputs(n));
    expect(exportPipingNetworkToUxml(setGuideGap(restored,"S-05#2",3))===xml).toBe(true);
  });
  it("does not guess a missing, inconsistent, or negative source law",()=>{
    expect(()=>setGuideGap(n,"absent",0)).toThrow();
    expect(()=>setGuideGap(n,"S-05#2",-1)).toThrow();
    const damaged=structuredClone(n);
    damaged.structuralSource!.supports=[];
    expect(()=>setGuideGap(damaged,"S-05#2",7)).toThrow();
    expect(()=>splitSpan(n,n.segments[0].id,0.2)).toThrow();
  });
});
