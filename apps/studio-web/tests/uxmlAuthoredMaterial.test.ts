import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { exportPipingNetworkToUxml, parseUxmlToPipingNetwork } from "@g3d/ei-aviff";
import { decodeRawUxml, parseXmlElementTree } from "../../../packages/ei-aviff/src/uxmlModel";
import { createBlankAivFivNetwork, extrudePipeRun } from "../src/ui/piping/aivFivNetworkOps";
import { cascadeLineClassDefaults } from "../src/ui/piping/isoDrawOpsExtra";
const authored=()=>{
  const base=createBlankAivFivNetwork("Material control");
  return extrudePipeRun(base,{fromNodeId:base.nodes[0].id,deltaM:[2,0,0],endLabel:"Free",endKind:"free",
    npsLabel:'4"',schedule:"40",outerDiameterMm:114.3,wallThicknessMm:6.02,fluidPhase:"gas",
    fluidDensityKgM3:18,fluidVelocityMs:24,speedOfSoundMs:420,operatingPressurePa:2000000.125,supportClass:"medium"}).network;
};
const decode=(net:ReturnType<typeof authored>)=>decodeRawUxml(parseXmlElementTree(exportPipingNetworkToUxml(net)));
describe("authored exchange authority",()=>{
  it.each([["SA_106_B","ASME SA-106 Gr. B",7850],["SA_312_316L","ASME SA-312 TP316L",8000]])("keeps exact selected %s grade and density", (grade,name,rho)=>{
    const net={...authored(),lineClass:{nps:"4",schedule:"40",grade,tempC:155.125,designPressureBar:30,ratingClass:300 as const}};
    const xml=exportPipingNetworkToUxml(net); const raw=decode(net);
    expect(raw.header.cfdeiLineClass).toEqual(net.lineClass);
    expect(raw.components[0].rawAttributes).toMatchObject({"CFDEI-MATERIAL-ID":grade,"MATERIAL-NAME":name,"MATERIAL-DENSITY-KG-M3":rho,"PRESSURE-1":2000.000125});
    const imported=parseUxmlToPipingNetwork(xml).network;
    expect(imported.lineClass).toEqual(net.lineClass);
    expect(imported.segments[0].operatingPressurePa).toBeCloseTo(2000000.125,7);
    expect(exportPipingNetworkToUxml(imported)).toBe(xml);
  });
  it("does not invent material or density when no grade was selected",()=>{
    const raw=decode(authored()).components[0].rawAttributes as Record<string,unknown>;
    expect(raw).not.toHaveProperty("MATERIAL-NAME");
    expect(raw).not.toHaveProperty("MATERIAL-DENSITY-KG-M3");
  });
  it("retains an unfamiliar exact grade without guessing density",()=>{
    const raw=decode({...authored(),lineClass:{nps:"4",schedule:"40",grade:"OWNER_CUSTOM"}}).components[0].rawAttributes;
    expect(raw).toMatchObject({"CFDEI-MATERIAL-ID":"OWNER_CUSTOM","MATERIAL-NAME":"OWNER_CUSTOM"});
    expect(raw).not.toHaveProperty("MATERIAL-DENSITY-KG-M3");
  });
  it("does not overwrite the original source when handling a line grade",()=>{
    const xml=readFileSync(resolve(__dirname,"fixtures/uxml/WT01_C2.uxml"),"utf8");
    const net=parseUxmlToPipingNetwork(xml).network;
    expect(exportPipingNetworkToUxml(net)).toBe(xml);
  });
  it("keeps the selected root instead of switching to the most recent tip",()=>{
    const net=authored(),selection={kind:"node" as const,id:net.nodes[0].id};
    const next=cascadeLineClassDefaults(net,{grade:"SA_106_B"},selection)!;
    expect(next.selection).toEqual(selection);
    expect(next.net.nodes).toEqual(net.nodes);
    expect(next.net.segments).toEqual(net.segments);
  });
});

describe("explicit authored support exchange",()=>{
  const build=(laws:NonNullable<ReturnType<typeof authored>["nodes"][number]["supports"]>)=>{
    const net=authored(),host=net.segments[0].id;
    net.nodes[0]={...net.nodes[0],supports:laws.map(l=>({...l,hostSegmentId:l.hostSegmentId??host}))};
    return {net,raw:decode(net)};
  };
  it("retains explicit pipe-local guide and line stop as separate laws",()=>{
    const {net,raw}=build([{id:"g",family:"GUIDE",gapMm:2.125},{id:"s",family:"LINE_STOP",gapMm:3.25}]);
    expect(raw.supports[0].restraint).toMatchObject({kind:"GUIDE",frame:"PIPE",direction:"LATERAL",gap:2.125,
      additionalRestraints:[{kind:"LINESTOP",frame:"PIPE",direction:"AXIAL",gap:3.25}]});
    const comp=raw.components.find(c=>c.type==="SUPPORT")!;
    expect(JSON.parse((comp.rawAttributes as Record<string,string>)["SUPPORTS-JSON"])).toEqual(net.nodes[0].supports);
  });
  it("transforms signed scene axes without converting a signed restraint into a pipe-local guide",()=>{
    const {raw}=build([{id:"signed",family:"GUIDE",axis:"Z",sign:"+",gapMm:1.25}]);
    expect(raw.supports[0].restraint).toMatchObject({kind:"RESTRAINT",frame:"GLOBAL",direction:"Y-",unilateral:true,gap:1.25});
  });
  it("preserves unresolved springs and does not silently assign a guide or anchor",()=>{
    const {raw}=build([{id:"spring",family:"SPRING_CAN",axis:"Y",sign:"+",springResolved:false,sourceAttrs:{coldLoadN:123}}]);
    expect(raw.supports[0].restraint).toMatchObject({kind:"REVIEW_REQUIRED",cfdeiLaws:[{kind:"REVIEW_REQUIRED",cfdeiLaw:{id:"spring"}}]});
    expect(raw.supports[0].diagnostics).toMatchObject([{code:"AUTHORED_RESTRAINT_REVIEW"}]);
  });
  it("does not create an engineering guide for a source-only EI attachment",()=>{
    const net=authored();net.nodes[0].kind="free";net.nodes[0].deadLeg={lengthM:1,branchIdMm:100,chamferedEntrance:false};
    expect(decode(net).supports[0].restraint).toMatchObject({kind:"REVIEW_REQUIRED"});
  });
});
