import { describe, expect, it } from "vitest";
import type { PipingSegmentSpec } from "@g3d/core-contracts";
import { evaluateSegmentFit, evaluatePipingNetwork, evaluateDeadLegResonance } from "@g3d/ei-aviff";
const base: PipingSegmentSpec = {id:"s",label:"Pipe",startNodeId:"a",endNodeId:"b",npsLabel:"6",schedule:"40",outerDiameterMm:168.3,wallThicknessMm:7.11,fluidPhase:"liquid",fluidDensityKgM3:998,fluidVelocityMs:30,speedOfSoundMs:1400,operatingPressurePa:1e6,supportClass:"stiff"};
const calc = (props:Partial<PipingSegmentSpec> = {}) => evaluateSegmentFit({...base,...props},[0,0,0],[6,0,0]);
describe("Wave 3 network FIT authority",()=>{
 it("preserves raw LOF above 1.5 using independent stiff formula",()=>{const d=168.3,t=7.11,fv=(446187+646*d+0.000917*d**3)*(d/t)**(0.1*Math.log(d)-1.3739);const r=calc();expect(r.fitLof).toBeCloseTo(998*30**2/fv,12);expect(r.fitLof).toBeGreaterThan(1.5);expect(r.fitBand).toBe("high");});
 it("holds invalid fluid, geometry and missing gas viscosity",()=>{for(const props of [{fluidDensityKgM3:0},{outerDiameterMm:59},{wallThicknessMm:95},{fluidPhase:"gas" as const},{fluidVelocityMs:Infinity}]){const r=calc(props);expect(r.fitLof).toBeNull();expect(r.fitStatus).toBe("held");expect(r.fitBand).toBe("unassessed");}});
 it("distinguishes zero flow from missing input and provisional low risk",()=>{expect(calc({fluidVelocityMs:0}).fitLof).toBe(0);expect(calc({fluidVelocityMs:0}).fitStatus).toBe("assessed");const r=calc({fluidVelocityMs:0,fitInputBasis:"provisional"});expect(r.fitStatus).toBe("provisional");expect(r.fitBand).toBe("unassessed");});
 it("uses neutral network band for held or provisional-only FIT",()=>{const spec={id:"n",name:"n",nodes:[{id:"a",label:"a",kind:"free" as const,positionM:[0,0,0] as [number,number,number]},{id:"b",label:"b",kind:"free" as const,positionM:[6,0,0] as [number,number,number]}],segments:[{...base,fluidDensityKgM3:0}]};const r=evaluatePipingNetwork(spec);expect(r.fitUnassessedCount).toBe(1);expect(r.governingBand).toBe("unassessed");expect(r.nodeResults.a.governingBand).toBe("unassessed");});
});

describe("Wave 3 FIP authority",()=>{
 it("does not change raw bore or invent viscosity",()=>{const dl={lengthM:5.1,branchIdMm:182.55};const r=evaluateDeadLegResonance(dl,9.15,456.4,{densityKgM3:62,viscosityPaS:2e-5,mainIdMm:182.549});expect(r.t26Status).toBe("held");expect(r.t26Lof).toBeUndefined();expect(r.t26Reason).toContain("Branch ID");expect(evaluateDeadLegResonance({...dl,branchIdMm:100},9.15,456.4,{densityKgM3:62,mainIdMm:182.549}).t26Status).toBe("held");});
 it("keeps EI T2.6 independent from quarter-wave and chamfer diagnostic",()=>{const dl={lengthM:1,branchIdMm:50};const host={densityKgM3:5,viscosityPaS:2e-5,mainIdMm:200};const plain=evaluateDeadLegResonance(dl,20,340,host);const chamfer=evaluateDeadLegResonance({...dl,chamferedEntrance:true},20,340,host);expect(plain.t26Lof).toBe(.2);expect(chamfer.t26Lof).toBe(.2);expect(plain.qwLof).toBe(.38);expect(chamfer.qwLof).toBeCloseTo(.38*.65,12);const high=evaluateDeadLegResonance({lengthM:2,branchIdMm:50,chamferedEntrance:true},50,400,{densityKgM3:50,viscosityPaS:2e-5,mainIdMm:150});expect(high.t26Lof).toBe(1);});
});
