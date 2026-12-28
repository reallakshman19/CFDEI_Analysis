import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { reviewNetworkForPipeStress, type PipingNetworkSpec, type NonlinearPipeStressSpec, type PipeStressReviewInput } from "@g3d/core-contracts";
import { parseUxmlToPipingNetwork } from "@g3d/ei-aviff";
import { solveNonlinearPipeStressTs } from "@g3d/solver-fea";
const material = { youngsModulusPa: 200e9, poissonsRatio: .3, metalDensityKgM3: 7850, thermalAlphaPerK: 12e-6, allowableScPa: 138e6, allowableShPa: 138e6, cyclicFactorF: 1, useLiberalAllowable: false };
const properties = { pressurePa: 0, deltaTempC: 0, fluidDensityKgM3: 0, insulationMassKgM: 0, corrosionAllowanceMm: 0 };
const basic: NonlinearPipeStressSpec = { ...material, nodesM: [[0,0,0],[8,0,0]], elements: [{ ...properties, id: "pipe-source-stable", startNode: 0, endNode: 1, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "straight" }], supports: [{ kind: "anchor", nodeIndex: 0 }], numModes: 2 };
const ro=.2191/2, ri=ro-.00818, w=7850*Math.PI*(ro*ro-ri*ri)*9.80665, I=Math.PI/4*(ro**4-ri**4), L=8;
describe("Pipe stress maturation independent falsifiers", () => {
  it("recovers deadweight fixed-end moment and sustained stress in cantilever", () => {
    const r=solveNonlinearPipeStressTs(basic);
    expect(r.supportReactions[0].susReactionN[1]).toBeCloseTo(w*L, 6);
    expect(r.supportReactions[0].opeMomentNm[2]).toBeCloseTo(w*L**2/2, 6);
    expect(r.elementStresses[0].susStressMpa).toBeCloseTo(w*L**2/2/(I/ro)/1e6, 7);
  });
  it("does not falsely pass fully fixed beam on 1 MPa falsification allowable", () => {
    const r=solveNonlinearPipeStressTs({...basic, allowableScPa: 1e6, allowableShPa: 1e6, supports: [...basic.supports,{kind:"anchor",nodeIndex:1}]});
    expect(r.elementStresses[0].susStressMpa).toBeCloseTo(w*L**2/12/(I/ro)/1e6, 8);
    expect(r.passesB313).toBe(false);
  });
  it("refuses duplicate members, isolated node, invalid walls, negative spring", () => {
    expect(()=>solveNonlinearPipeStressTs({...basic,elements:[...basic.elements,...basic.elements]})).toThrow(/duplicate/);
    expect(()=>solveNonlinearPipeStressTs({...basic,nodesM:[...basic.nodesM,[9,0,0]]})).toThrow(/isolated/);
    expect(()=>solveNonlinearPipeStressTs({...basic,elements:[{...basic.elements[0],wallThicknessMm:0}]})).toThrow(/properties/);
    expect(()=>solveNonlinearPipeStressTs({...basic,supports:[...basic.supports,{kind:"spring_hanger",nodeIndex:1,coldLoadN:-1,springRateNm:1}]})).toThrow(/spring/);
  });
  it("does not invent WT01 model mechanics or discard disconnected records", () => {
    const net=parseUxmlToPipingNetwork(readFileSync(new URL("./fixtures/uxml/WT01_C2.uxml",import.meta.url),"utf8")).network;
    const review=reviewNetworkForPipeStress(net);
    expect(review.nodeIds).toHaveLength(44);
    expect(review.supportRecordIds).toHaveLength(12);
    expect(review.issues.filter(x=>x.code==="ISOLATED_NODE")).toHaveLength(8);
    expect(review.issues.filter(x=>x.code==="FITTING_MECHANICS")).toHaveLength(13);
    expect(review.spec).toBeNull();
  });
  it("transfers exact reviewed stable IDs and explicit zero values; refuses new, incompatible or absent supports", () => {
    const net: PipingNetworkSpec={id:"review",name:"reviewed beam",nodes:[{id:"source-A",label:"anchor",positionM:[0,0,0],kind:"anchor",supports:[{id:"A1",family:"ANCHOR"}]},{id:"source-B",label:"tip",positionM:[8,0,0],kind:"free"}],segments:[{id:"pipe-source-stable",label:"duplicate label possible",startNodeId:"source-A",endNodeId:"source-B",npsLabel:"8",schedule:"40",outerDiameterMm:219.1,wallThicknessMm:8.18,fluidPhase:"gas",fluidDensityKgM3:25,fluidVelocityMs:20,speedOfSoundMs:420,operatingPressurePa:1e6,supportClass:"medium"}]};
    const reviewed: PipeStressReviewInput={material,operatingBySegment:{"pipe-source-stable":properties},supportsByRecord:{A1:{kind:"anchor",nodeIndex:0}}};
    const r=reviewNetworkForPipeStress(net,reviewed); expect(r.issues).toEqual([]); expect(r.spec?.elements[0].pressurePa).toBe(0); expect(r.spec?.elements[0].id).toBe("pipe-source-stable"); expect(r.spec?.supports).toHaveLength(1);
    expect(r.spec?.reviewedSource?.nodeIds).toEqual(["source-A","source-B"]);
    expect(reviewNetworkForPipeStress(net).spec).toBeNull();
    expect(reviewNetworkForPipeStress(net,{...reviewed,supportsByRecord:{...reviewed.supportsByRecord,invented:{kind:"anchor",nodeIndex:1}}}).spec).toBeNull();
    expect(reviewNetworkForPipeStress(net,{...reviewed,supportsByRecord:{A1:{kind:"rest_y",nodeIndex:0,gapM:0,frictionMu:0,stiffnessNm:1e9}}}).spec).toBeNull();
    expect(solveNonlinearPipeStressTs(r.spec!).elementStresses[0].susStressMpa).toBeCloseTo(48.4567665695,7);
  });
});
