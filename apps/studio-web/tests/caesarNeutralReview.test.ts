import {describe,it,expect} from "vitest";
import {inspectCaesarNeutralCii,parseCiiFloats} from "@g3d/core-contracts";
import {parseCaesarCiiText} from "@g3d/solver-fea";
describe("PR5 neutral source review; no inferred mechanical authority",()=>{
 it("recovers glued signed Fortran exponents exactly",()=>expect(parseCiiFloats("1.5D+02-2.02E+00 5.5e-01")).toEqual([150,-2.02,.55]));
 it("preserves raw sections and source line identity, does not invent anchors or collapse CNodes",()=>{
  const raw=["#$ VERSION","14.0","#$ CONTROL","1","#$ ELEMENTS","10 11 1.0 0.0 0.0 100",...Array(14).fill("0"),"#$ RESTRANT","10 1 0 0 0 11","#$ UNITS","SI"].join("\n");
  const review=inspectCaesarNeutralCii(raw)!;
  expect(review.disposition).toBe("HOLD_SOURCE_REVIEW");
  expect(review.completeElementBlocks).toBe(1);
  expect(review.sections.find(s=>s.name==="RESTRANT")?.rows[0].tokens).toEqual([10,1,0,0,0,11]);
  expect(review.issues).toEqual(expect.arrayContaining([expect.stringContaining("RESTRANT")]));
  expect(()=>parseCaesarCiiText(raw)).toThrow(/review required/);
  expect(review).not.toHaveProperty("supports");
 });
 it("does not reinterpret simplified card fixtures as neutral blocks",()=>expect(inspectCaesarNeutralCii("#$ ELEMENTS\n1 2 100 0 0 80 5")).toBeNull());
});
