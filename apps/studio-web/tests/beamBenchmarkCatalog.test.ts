import {expect,it} from "vitest";
import {BEAM_BENCHMARKS,buildBeamBenchmarkNetwork,beamBenchmarkReview,matchBeamBenchmark} from "../src/ui/piping/pipeStressBenchmarkCatalog";
import {reviewNetworkForPipeStress} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs} from "@g3d/solver-fea";
it("loadable exact source beam controls stage only reviewed values, and edited geometry loses reference authority",()=>{
 for(const c of BEAM_BENCHMARKS){
  const n=buildBeamBenchmarkNetwork(c.id),review=beamBenchmarkReview(n)!;
  expect(matchBeamBenchmark(n)?.id).toBe(c.id);
  const projected=reviewNetworkForPipeStress(n,review);expect(projected.issues).toEqual([]);
  const solved=solveNonlinearPipeStressTs(projected.spec!);
  expect(solved.elementStresses[0].susStressMpa).toBeCloseTo(c.referenceMpa,7);
  expect(solved.passesB313).toBe(c.id!=="CA-B04");
  if(c.referenceHz!==null){expect(Math.abs(solved.coldModesHz[0]-c.referenceHz)/c.referenceHz).toBeLessThan(.05);expect(Math.abs(solved.coldModesHz[1]-c.referenceHz)/c.referenceHz).toBeLessThan(.05);}
  const modified=structuredClone(n);modified.nodes[1].positionM[0]=7.9;
  expect(matchBeamBenchmark(modified)).toBeUndefined();expect(beamBenchmarkReview(modified)).toBeUndefined();
 }
});
