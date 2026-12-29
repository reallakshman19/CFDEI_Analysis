import {readFileSync} from "node:fs";
import {beforeAll,it,expect} from "vitest";
import {createDefaultDocument,type NonlinearPipeStressSpec} from "@g3d/core-contracts";
import {PipeStressClient,solveNonlinearPipeStressTs} from "@g3d/solver-fea";
import {buildComplianceMatrix,buildSignOffCalculationDossierHtml} from "../src/ui/calculationDossierExporter";
import * as wasm from "../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs.js";
beforeAll(async()=>await wasm.default({module_or_path:readFileSync(new URL("../../../packages/solver-fea/src/wasm-pkg-seq/fea_kernel_rs_bg.wasm",import.meta.url))}));
const m1={youngsModulusPa:200e9,poissonsRatio:.3,metalDensityKgM3:7800},m2={youngsModulusPa:100e9,poissonsRatio:.28,metalDensityKgM3:8000};
const base={outerDiameterMm:219.1,wallThicknessMm:8.18,fittingKind:"straight" as const,pressurePa:0,deltaTempC:0,fluidDensityKgM3:0};
const spec:NonlinearPipeStressSpec={...m1,referenceCase:{id:"W",formula:"W",authority:"OWNER_BENCHMARK_REFERENCE",evidenceRef:"Independent mixed material cold mechanical-only reference",verified:true,beamTheory:"EULER_BERNOULLI_SOURCE_REFERENCE",loadFractions:[.25,.5,1]},supportStabilityProfile:"EXACT_NORMAL_REFERENCE",nodesM:[[0,0,0],[2,0,0],[4,0,0]],elements:[{...base,id:"P1",startNode:0,endNode:1},{...base,id:"P2",startNode:1,endNode:2}],supports:[{kind:"anchor",nodeIndex:0}],mechanicalReferenceMaterialByElement:{P1:m1,P2:m2}};
it("uses exact native mechanical properties without alpha or allowables and never outputs code values",async()=>{
 const a=Math.PI/4*(.2191**2-(.2191-2*.00818)**2),i=Math.PI/64*(.2191**4-(.2191-2*.00818)**4),q1=7800*a*9.80665,q2=8000*a*9.80665;
 const g1=(x:number)=>(q1*(2-x)**2/2+2*q2*(3-x))*(4-x)/(200e9*i),g2=(x:number)=>q2*(4-x)**3/(2*100e9*i),disp=-(g1(0)+4*g1(1)+g1(2)+g2(2)+4*g2(3)+g2(4))/3;
 for(const r of [solveNonlinearPipeStressTs(spec),await new PipeStressClient().solvePipeStressWasm(spec)]){
  expect(r.caseResults![0].nodeDofs[2][1]).toBeCloseTo(disp,11);expect(r.caseResults![0].supportReactions[0].forceN[1]).toBeCloseTo(2*q1+2*q2,7);expect(r.caseResults![0].supportReactions[0].momentNm[2]).toBeCloseTo(2*q1+6*q2,7);expect(r.passesB313).toBeNull();expect(r.maxSusRatio).toBeNull();expect(r.maxExpRatio).toBeNull();expect(r.maxOccRatio).toBeNull();
  expect(r.elementStresses.every(x=>x.susAllowableMpa===null&&x.susRatio===null&&x.expStressMpa===null&&x.expAllowableMpa===null&&x.expRatio===null&&x.occStressMpa===null&&x.occAllowableMpa===null&&x.occRatio===null&&x.susStressMpa>0)).toBe(true);
  const input={doc:createDefaultDocument("Cold reference dossier"),unitSystem:"SI_MPA" as const,asmeMaterialId:"SA_106_B",designTempC:20,meta:{projectNumber:"CONTROL",lineOrTagNumber:"W",clientName:"Synthetic",preparedBy:"Test",checkedBy:"Test",revisionCode:"0",notes:"Not engineering qualification"},pipeStressResult:r};const row=buildComplianceMatrix(input).find(x=>x.module==="3D Nonlinear Pipe Stress");expect(row?.status).toBe("NOT_RUN");expect(row?.governingMetric).toContain("NOT EVALUATED");const html=buildSignOffCalculationDossierHtml(input);expect(html).toContain("Named Mechanical Reference (NOT A B31.3 CODE CHECK)");expect(html).not.toContain("Candidate peak util");expect(html).not.toContain("<th>EXP %</th>");expect(html).not.toContain("COMPLIANT (PASS)");expect(html).not.toContain("ASME Section II Part D Material Properties (");
 }
 const ordinary={...spec,referenceCase:undefined,supportStabilityProfile:undefined,mechanicalReferenceMaterialByElement:undefined,thermalAlphaPerK:12e-6,allowableScPa:138e6,allowableShPa:138e6};expect(solveNonlinearPipeStressTs(ordinary).maxSusRatio).not.toBeNull();
});
it("refuses missing or ambiguous mechanical authority and incomplete normal code inputs",async()=>{
 for(const bad of [{...spec,referenceCase:undefined},{...spec,allowableShPa:138e6},{...spec,mechanicalReferenceMaterialByElement:{P1:m1}},{...spec,referenceCase:{...spec.referenceCase!,beamTheory:undefined}},{...spec,mechanicalReferenceMaterialByElement:undefined,referenceCase:undefined,supportStabilityProfile:undefined}]){
  expect(()=>solveNonlinearPipeStressTs(bad)).toThrow(/material/);await expect(new PipeStressClient().solvePipeStressWasm(bad)).rejects.toThrow(/material/);
 }
});
