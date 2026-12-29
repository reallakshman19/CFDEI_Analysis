import {it,describe,expect} from "vitest";
import {DynamicsCheckEngine} from "@g3d/solver-fea";
const engine=new DynamicsCheckEngine();
const b=(sourceId:string,values:number[],repetitions=1)=>({sourceId,repetitions,samples:values.map((stressMpa,timeS)=>({timeS,stressMpa}))});
const base={hotspotId:"B1 root",signedStressDefinition:"signed axial surface component in MPa",curveSourceId:"synthetic S-N",
  referenceRangeMpa:100,referenceCycles:100000,slope:3,nonOverlappingEventsConfirmed:true};
describe("CA-EI09 source-reviewed open record rainflow and Miner",()=>{
  it("counts two full repeated 100 MPa ranges and open residuals",()=>{
    const full=engine.evaluateReviewableFatigue({...base,blocks:[b("full",[0,100,0,100,0],100)]});
    expect(full.blockResults[0].cycles).toBe(200);expect(full.totalDamage).toBeCloseTo(.002,12);
    const half=engine.evaluateReviewableFatigue({...base,blocks:[b("open",[0,100],1)]});
    expect(half.blockResults[0].cycles).toBe(.5);expect(half.totalDamage).toBeCloseTo(.000005,12);
  });
  it("closes inner range and preserves signed mean; adds separate event damages",()=>{
    const nested=engine.evaluateReviewableFatigue({...base,blocks:[b("nested",[0,100,40,80,0],10),b("reverse",[-50,50,-50],10)]});
    // Inner full 40 MPa cycle + outer two half 100 MPa cycle; second independent full 100 MPa.
    expect(nested.totalDamage).toBeCloseTo((10*(.4**3+1)+10)/100000,12);
    expect(nested.blockResults[0].counted.some(c=>c.rangeMpa===40&&c.meanMpa===60&&c.cycles===10)).toBe(true);
    expect(nested.blockResults[1].counted.every(c=>c.meanMpa===0)).toBe(true);
    expect(nested.status).toBe("COMPUTED_NOT_QUALIFIED");
  });
  it("keeps zero-range history zero damage without inventing fatigue pass",()=>{
    const x=engine.evaluateReviewableFatigue({...base,blocks:[b("constant",[50,50,50])]});
    expect(x.totalDamage).toBe(0);expect(x.blockResults[0].cycles).toBe(0);
  });
  it("rejects unreviewed exposures, duplicated source or misordered timestamps",()=>{
    expect(()=>engine.evaluateReviewableFatigue({...base,nonOverlappingEventsConfirmed:false,blocks:[b("A",[0,100])]})).toThrow();
    expect(()=>engine.evaluateReviewableFatigue({...base,blocks:[b("A",[0,100]),b("A",[0,200])]})).toThrow();
    expect(()=>engine.evaluateReviewableFatigue({...base,blocks:[b("open repeat",[0,100],2)]})).toThrow();
    expect(()=>engine.evaluateReviewableFatigue({...base,blocks:[b("nonextremum repeat",[50,100,0,50],2)]})).toThrow();
    const block=b("A",[0,100]);block.samples[1].timeS=0;
    expect(()=>engine.evaluateReviewableFatigue({...base,blocks:[block]})).toThrow();
  });
});
