import {describe,expect,it} from "vitest";
import {EmpiricalEngine} from "@g3d/ei-empirical";
import {buildCylinderHarmonicMesh} from "../../../packages/solver-fea/src/shellHarmonicCylinder";
import type {DirectCylinderHarmonicResult} from "@g3d/core-contracts";
import {benchmarkRegistry,benchmarkCapabilities,checkEmpiricalBenchmark,cylinderSpec,cylinderPreview,cylinderReference,compareCylinderResult,AIV_CYLINDER_ID,AIV_CYLINDER_MESHES} from "../src/ui/piping/benchmarkStudies";

describe("MF-B AIV benchmark registry",()=>{
 const engine=new EmpiricalEngine(),entries=benchmarkRegistry(engine);
 it("lists all 35 individual original controls before any run and replays sealed expected metrics",()=>{
   const empirical=entries.filter(e=>e.empirical);expect(empirical).toHaveLength(35);
   expect(new Set(entries.map(e=>e.id)).size).toBe(36);
   for(const e of empirical)expect(checkEmpiricalBenchmark(engine,e.empirical!).status,e.id).toBe("PASS");
   expect(engine.runReferenceBatch().passedCases).toBe(35);
 });
 it("does not silently plant geometry, CFD or FEA on the two source-power AIV references",()=>{
   const source=entries.filter(e=>e.mechanism==="AIV"&&e.kind==="empirical");expect(source).toHaveLength(2);
   for(const e of source){
     const caps=benchmarkCapabilities(e);expect(caps).toEqual({check:"READY",geometry:"SOURCE_REQUIRED",cfd:"SOURCE_REQUIRED",fea:"SOURCE_REQUIRED",coupled:"SOURCE_REQUIRED"});
     expect(e.empirical?.expected.lof).toBeNull();
   }
   expect(benchmarkCapabilities(entries.find(e=>e.id===AIV_CYLINDER_ID)!)).toEqual({check:"ANALYTICAL_REFERENCE",geometry:"READY",cfd:"NOT_APPLICABLE",fea:"READY",coupled:"NOT_APPLICABLE"});
 });
 it("preserves exact frozen real physical source and signed pressure, and matches independently built native mesh",()=>{
   for(const mesh of AIV_CYLINDER_MESHES){
     const s=cylinderSpec(mesh),view=cylinderPreview(s),native=buildCylinderHarmonicMesh(s);
     expect(s.outerDiameterMm).toBe(505);expect(s.wallThicknessMm).toBe(5);expect(s.lengthM).toBe(.5);
     expect(Array.from(view.quadConnU32)).toEqual(native.quad_conn);
     expect(Array.from(view.nodeCoordsF32)).toEqual(Array.from(Float32Array.from(native.node_coords)));
     expect(native.pressure_real_pa.every(v=>v===1e5)).toBe(true);expect(native.pressure_imag_pa.every(v=>v===0)).toBe(true);
     expect(native.supports.every(v=>v.fixed_dofs[2])).toBe(true);
   }
 });
 it("rejects stale source and mesh, rejects signed error while distinguishing numerical pass from engineering qualification",()=>{
   const s=cylinderSpec(),m=buildCylinderHarmonicMesh(s);
   const result:DirectCylinderHarmonicResult={method:"DIRECT_COMPLEX_MITC4_FACE_PRESSURE",runtime:"ISOLATED_RUST_WASM",status:"HOLD_JUNCTION_FATIGUE_QUALIFICATION",source:s,
     nodeCoordsM:m.node_coords,quads:m.quad_conn,realU:[],imagU:[],realTop:[],realBottom:[],imagTop:[],imagBottom:[],
     radialRealM:cylinderReference.realM,radialImagM:cylinderReference.imagM,relativeEquationResidual:1e-8};
   expect(compareCylinderResult(s,result)).toMatchObject({status:"PASS",engineeringStatus:"HOLD_JUNCTION_FATIGUE_QUALIFICATION"});
   expect(compareCylinderResult(s,{...result,radialRealM:-result.radialRealM}).status).toBe("FAIL");
   expect(compareCylinderResult(s,{...result,relativeEquationResidual:1e-3}).status).toBe("FAIL");
   expect(()=>compareCylinderResult(s,{...result,source:{...s,pressureRealPa:90000}})).toThrow();
   expect(()=>compareCylinderResult({...s,pressureRealPa:90000},{...result,source:{...s,pressureRealPa:90000}})).toThrow();
   expect(()=>compareCylinderResult(s,{...result,nodeCoordsM:[...m.node_coords.slice(0,-1),123]})).toThrow();
 });
});
