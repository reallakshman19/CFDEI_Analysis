import { describe,expect,it } from "vitest";
import { buildRustShellStaticConfig } from "../../../packages/solver-fea/src/rustConfigAdapter";
import { resolveStudyMaterial } from "../../../packages/solver-fea/src/memoryEstimator";
import type { Generic3dDocument,FeaStudySpec,VolumeMeshPayload } from "@g3d/core-contracts";
const doc={nodes:{p:{id:"p",materialId:"steel"}},materials:{steel:{name:"Explicit steel",engineering:{youngsModulusPa:200e9,poissonsRatio:.3,densityKgM3:7850,yieldStrengthPa:250e6}}}} as unknown as Generic3dDocument;
const target={nodeId:"p",kind:"face" as const,entityId:1};
const mesh={nodeCoordsF64:new Float64Array([0,0,0,1,0,0,1,1,0,0,1,0]),elementConn:new Int32Array([0,1,2,3]),elementType:"quad4",physicalGroups:[{tag:1,name:"face_1",dim:2,nodeIndices:new Uint32Array([0,1,2,3]),surfaceTris:new Uint32Array([0,1,2,0,2,3]),nodesPerSurfaceTri:3,averageNormal:[0,0,1]}],boundaryTriIndices:new Uint32Array([0,1,2,0,2,3]),shellThicknessM:.01} as unknown as VolumeMeshPayload;
const base={id:"x",targetNodeIds:["p"],meshSettings:{shellThicknessM:.01},constraints:[{id:"f",kind:"fixed",targets:[target]}],loads:[{id:"p",kind:"pressure",targets:[target],pressurePa:1000}]} as FeaStudySpec;
describe("Wave 5 signed shell input authority",()=>{
 it("positive pressure has negative normal resultant on 1 m2 face",()=>{const c=buildRustShellStaticConfig(doc,base,mesh);expect(c.nodal_loads.reduce((s,r)=>s+r.load_6dof[2],0)).toBeCloseTo(-1000,8);});
 it("total force distributes by integrated trib area, not equal nodes",()=>{const c=buildRustShellStaticConfig(doc,{...base,loads:[{id:"f",kind:"force",targets:[target],vectorN:[0,0,-1000]}]},mesh);const f=new Map(c.nodal_loads.map(v=>[v.node_index,v.load_6dof[2]]));expect([...f.values()].reduce((a,b)=>a+b,0)).toBeCloseTo(-1000,8);expect(f.get(0)).toBeCloseTo(-1000/3,8);expect(f.get(1)).toBeCloseTo(-1000/6,8);});
 it("refuses oblique/elastic and unresolved targets instead of substitution",()=>{const invalid=[{id:"slide",kind:"sliding",targets:[target],normalOverride:[Math.SQRT1_2,Math.SQRT1_2,0]},{id:"spring",kind:"elastic",targets:[target],stiffnessNm3:1e8}] as FeaStudySpec["constraints"];for(const c of invalid)expect(()=>buildRustShellStaticConfig(doc,{...base,constraints:[c]},mesh)).toThrow();expect(()=>buildRustShellStaticConfig(doc,{...base,loads:[{id:"missing",kind:"pressure",targets:[{...target,entityId:999}],pressurePa:1000}]},mesh)).toThrow(/Unresolved/);});
 it("does not use unrelated engineering material for a missing target",()=>{expect(()=>resolveStudyMaterial(doc,{...base,targetNodeIds:["other"]})).toThrow(/no assigned/);});
});
