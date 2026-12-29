import {readFileSync} from "node:fs";import {beforeAll,describe,it,expect} from "vitest";
import type {NonlinearPipeStressSpec,PhysicalPipeMemberSpec} from "@g3d/core-contracts";
import {solveNonlinearPipeStressTs,solvePhysicalMemberCandidateTs,PipeStressClient} from "@g3d/solver-fea";
import {MultiPhysicsOverlayLayer} from "@g3d/viewport-gpu";
import * as THREE from "three";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>{await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))});});
const arc={centerM:[0,0,0] as [number,number,number],normal:[0,0,1] as [number,number,number],sweepRad:Math.PI/2,inPlaneFlexibility:1,outOfPlaneFlexibility:1,torsionFlexibility:1,sifInPlane:1,sifOutOfPlane:1};
const spec:NonlinearPipeStressSpec={nodesM:[[1,0,0],[0,1,0]],elements:[{id:"physical-arc",startNode:0,endNode:1,outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"welding_elbow",physicalArc:arc,pressurePa:0,deltaTempC:100,fluidDensityKgM3:0,insulationMassKgM:0}],supports:[{kind:"anchor",nodeIndex:0}],youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7850,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6,numModes:2};
describe("physical arc in full accepted case assembly",()=>{
 it("matches exact gravitational force/moment, free tip motion, thermal strain and section recovery",async()=>{
  const A=Math.PI/4*(.2191**2-(.2191-2*.00818)**2),I=Math.PI/64*(.2191**4-(.2191-2*.00818)**4),Z=I/(.2191/2),w=7850*A*9.80665,L=Math.PI/2,M=w*(Math.PI/2-1);
  const standalone:PhysicalPipeMemberSpec={path:{kind:"arc",start_m:spec.nodesM[0],end_m:spec.nodesM[1],center_m:arc.centerM,normal:arc.normal,sweep_rad:arc.sweepRad},od_m:.2191,wall_m:.00818,youngs_modulus_pa:200e9,shear_modulus_pa:200e9/2.6,in_plane_flexibility:1,out_of_plane_flexibility:1,torsion_flexibility:1,uniform_load_n_per_m:[0,-w,0],uniform_axial_strain:0};
  const expected=solvePhysicalMemberCandidateTs(standalone);
  const ts=solveNonlinearPipeStressTs(spec),rust=await new PipeStressClient().solvePipeStressWasm(spec);
  for(const r of [ts,rust]){
   expect(r.elementStresses[0].physicalLengthM).toBeCloseTo(L,10);
   const sus=r.caseResults!.find(x=>x.caseId==="SUS")!,ope=r.caseResults!.find(x=>x.caseId==="OPE")!;
   expect(sus.supportReactions[0].forceN[1]).toBeCloseTo(w*L,5);expect(sus.supportReactions[0].momentNm[2]).toBeCloseTo(-M,5);
   expected.free_tip_motion.forEach((x,i)=>expect(sus.nodeDofs[1][i]).toBeCloseTo(x,9));
   expect(ope.nodeDofs[1][0]-sus.nodeDofs[1][0]).toBeCloseTo(-.0012,9);expect(ope.nodeDofs[1][1]-sus.nodeDofs[1][1]).toBeCloseTo(.0012,9);
   expect(r.elementStresses[0].susStressMpa).toBeCloseTo((w*L/A+M/Z)/1e6,5);
   expect(r.coldModesHz).toEqual([]);expect(r.modalStatus).toContain("HOLD");expect(r.elementStresses[0].stressRecoveryBasis).toContain("129_STATION");
  }
  for(let k=0;k<3;k++)ts.caseResults![k].nodeDofs.flat().forEach((v,i)=>expect(rust.caseResults![k].nodeDofs.flat()[i]).toBeCloseTo(v,8));
  const overlay=new MultiPhysicsOverlayLayer();overlay.setPipeStressResult(spec,rust,1);
  const lines:THREE.Line[]=[];overlay.root.traverse(x=>{if(x instanceof THREE.Line)lines.push(x);});
  expect(lines.some(l=>l.geometry.getAttribute("position").count===33)).toBe(true);overlay.dispose();
 });
 it("refuses wrong arc radius/end closure rather than falling back to a chord",async()=>{
   const invalid={...spec,elements:[{...spec.elements[0],physicalArc:{...arc,centerM:[.1,0,0] as [number,number,number]}}]};
   expect(()=>solveNonlinearPipeStressTs(invalid)).toThrow(/arc endpoint mismatch/);
   await expect(new PipeStressClient().solvePipeStressWasm(invalid)).rejects.toThrow(/arc endpoint mismatch/);
 });
});
