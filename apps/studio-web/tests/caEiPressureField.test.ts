import {describe,it,expect} from "vitest";
import {FluidDynamicsEngine} from "@g3d/solver-fea";
import type {ReviewedPressureFieldSpec} from "@g3d/core-contracts";
const engine=new FluidDynamicsEngine();
const x:ReviewedPressureFieldSpec={sourceId:"synthetic allowed source",meshId:"mesh",fieldName:"p",basis:"KINEMATIC_GAUGE_M2S2",referenceAbsolutePa:100000,densityKgM3:1000,vaporPressurePa:100000,temperatureK:373.15,pressureUncertaintyPa:10,fullFieldAndDatumReviewed:true,expectedCellCount:3,
 cells:[{cellId:"a",positionM:[0,0,0],volumeM3:1,pressure:.02},{cellId:"b",positionM:[1,0,0],volumeM3:2,pressure:-.005},{cellId:"c",positionM:[2,0,0],volumeM3:3,pressure:-.02}]};
describe("CA-EI07 physical pressure datum and localized vapor margin",()=>{
 it("preserves SI absolute pressure and volume-weighted classified zones",()=>{
  const r=engine.reviewPressureField(x);expect(r.status).toBe("HOLD_PHASE_CHANGE_MODEL");expect(r.minAbsolutePa).toBe(99980);expect(r.minPositionM).toEqual([2,0,0]);expect(r.subsaturationVolumeM3).toBe(3);expect(r.nearSaturationVolumeM3).toBe(2);
  expect(r.cells.map(c=>c.class)).toEqual(["ABOVE","UNCERTAIN","BELOW"]);
  const abs=engine.reviewPressureField({...x,fieldName:"pAbsolute",basis:"ABSOLUTE_PA",referenceAbsolutePa:undefined,cells:r.cells.map((c,i)=>({cellId:c.cellId,positionM:c.positionM,volumeM3:x.cells[i].volumeM3,pressure:c.absolutePa}))});
  expect(abs.cells).toEqual(r.cells);
 });
 it("rejects incomplete fields or missing/mixed pressure datum",()=>{
  expect(()=>engine.reviewPressureField({...x,cells:x.cells.slice(0,2)})).toThrow();
  expect(()=>engine.reviewPressureField({...x,referenceAbsolutePa:undefined})).toThrow();
  expect(()=>engine.reviewPressureField({...x,basis:"ABSOLUTE_PA",fieldName:"pAbsolute"})).toThrow();
  expect(()=>engine.reviewPressureField({...x,fieldName:"p_rgh" as "p"})).toThrow();
 });
});
