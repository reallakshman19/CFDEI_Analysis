import {describe,expect,it} from "vitest";
import type {SurfaceTractionSource,Vec3} from "@g3d/core-contracts";
import {transferSurfaceTraction,quadCentroidWeights} from "../../../packages/solver-fea/src/surfaceTractionTransfer";
function fixture():SurfaceTractionSource {
 const positions:Vec3[]=[[0,0,0],[2,0,0],[2,1,0],[0,1,0]];
 return {sourceId:"hand",sourceMeshId:"mesh:fluid",targetMeshId:"mesh:structure",frameId:"xyz",patchId:"wall",evidenceRef:"hand",timeS:1,loadBasis:"TOTAL_TRACTION",pressureBasis:"synthetic",fullPatchReviewed:true,expectedFaceCount:1,maxOffsetM:.05,momentOriginM:[0,0,0],sourceVertices:positions.map((positionM,i)=>({id:"p"+i,positionM})),sourceFaces:[{id:"f",vertices:["p0","p1","p2","p3"],forceN:[2,-4,10],centroidM:[1,.5,0]}],targetNodes:positions.map((p,i)=>({id:"n"+i,sourceVertexId:"p"+i,positionM:[p[0],p[1],.05]})),targetFaces:[{sourceFaceId:"f",nodes:["n0","n1","n2","n3"]}],referenceForceN:[2,-4,10],referenceMomentNm:[5,-10,-5]};
}
describe("conforming signed face transfer",()=>{
 it("matches exact force, moment and offset couple; reversed load and shifted moment origin",()=>{
  const s=fixture(),r=transferSurfaceTraction(s);
  expect(r.targetForceN).toEqual([2,-4,10]);expect(r.targetMomentNm).toEqual([5,-10,-5]);expect(r.nodalLoads[0].forceN).toEqual([.5,-1,2.5]);
  expect(r.nodalLoads[0].coupleNm).toEqual([-.05,-.025,0]);expect(r.virtualWorkResidualRelative).toBeLessThan(1e-12);
  s.sourceFaces[0].forceN=[-2,4,-10];s.referenceForceN=[-2,4,-10];s.momentOriginM=[1,0,0];s.referenceMomentNm=[-5,0,1];
  expect(transferSurfaceTraction(s).targetMomentNm).toEqual([-5,0,1]);
 });
 it("preserves affine virtual work on asymmetric convex quad",()=>{
  const p:Vec3[]=[[0,0,0],[3,0,0],[2,2,0],[0,2,0]],q=quadCentroidWeights(p);
  // Polygon shoelace reference: area 5, centroid 19/15,14/15.
  expect(q.centroid[0]).toBeCloseTo(19/15,13);expect(q.centroid[1]).toBeCloseTo(14/15,13);expect(q.w.reduce((a,b)=>a+b,0)).toBeCloseTo(1,14);
  const s=fixture();s.sourceVertices=p.map((positionM,i)=>({id:"p"+i,positionM}));s.targetNodes=p.map((v,i)=>({id:"n"+i,sourceVertexId:"p"+i,positionM:[v[0],v[1],.05]}));
  s.sourceFaces[0].centroidM=[19/15,14/15,0];s.referenceMomentNm=[140/15,-190/15,-104/15];
  expect(transferSurfaceTraction(s).virtualWorkResidualRelative).toBeLessThan(1e-12);
 });
 for(const [title,alter] of [
  ["unreviewed",(s:SurfaceTractionSource)=>s.fullPatchReviewed=false],
  ["missing face",(s:SurfaceTractionSource)=>s.expectedFaceCount=2],
  ["wrong vertex order",(s:SurfaceTractionSource)=>s.targetFaces[0].nodes=["n1","n0","n2","n3"]],
  ["duplicate source identity",(s:SurfaceTractionSource)=>s.sourceVertices[1].id="p0"],
  ["unmapped vertex",(s:SurfaceTractionSource)=>s.targetNodes[1].sourceVertexId="p9"],
  ["excess offset",(s:SurfaceTractionSource)=>s.targetNodes[1].positionM[2]=.1],
  ["wrong source centroid",(s:SurfaceTractionSource)=>s.sourceFaces[0].centroidM=[1.01,.5,0]],
  ["false resultant",(s:SurfaceTractionSource)=>s.referenceForceN=[2,-4,9]],
  ["false moment",(s:SurfaceTractionSource)=>s.referenceMomentNm=[5,-10,-4]],
  ["folded face",(s:SurfaceTractionSource)=>s.sourceVertices[2].positionM=[-2,1,0]]
 ] as const){it("rejects "+title,()=>{const s=fixture();alter(s);expect(()=>transferSurfaceTraction(s)).toThrow();});}
});
