import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {it,expect} from "vitest";
import {auditPriorColdEvidence,canonicalPriorEvidenceJson,verifyPriorColdSchedule,buildPriorColdMechanicalSpec} from "@g3d/core-contracts";
import {preparePriorColdProjection} from "@g3d/solver-fea";
const read=(name:string)=>readFileSync(new URL("./fixtures/pipe-stress/"+name,import.meta.url));
const sha=(v:string|Buffer)=>createHash("sha256").update(v).digest("hex"),digest=async(v:string)=>sha(v);
const original=read("fabricated-prior-control.cii"),source=JSON.parse(read("fabricated-prior-projection.json").toString()),peer=JSON.parse(read("fabricated-prior-paired-result.json").toString()),audit=(e:any)=>auditPriorColdEvidence(e,sha(original),sha(canonicalPriorEvidenceJson(e.input)));
const rehash=(e:any)=>{e.inputSha256=sha(canonicalPriorEvidenceJson(e.input));return e;};
it("read-only source geometry, exact proper rotation, arc station mass, taper, body, CNode and support ownership",()=>{
 const bytes=canonicalPriorEvidenceJson(source),i=audit(source);expect(i.verifiedCustody).toBe(true);
 const p=preparePriorColdProjection(source,i);expect(p.nodesM).toHaveLength(22);expect(p.elements).toHaveLength(19);expect(p.arcChildren).toBe(18);expect(p.rigidBodies).toHaveLength(1);expect(p.kinematicLinks).toHaveLength(1);expect(p.supports).toHaveLength(3);
 expect(p.nodesM[1]).toEqual([0,0,-1]);expect(p.supports[1]).toMatchObject({kind:"normal_constraint",direction:[0,1,0],frictionMu:.3});expect(p.supports[2]).toMatchObject({kind:"fixed_dof",dof:2});expect(p.rigidBodies[0].cogM).toEqual([-1.5,0,-1]);expect(p.mechanicalMaterial["E::arc:1"]).toEqual({youngsModulusPa:202710e6,poissonsRatio:.292,metalDensityKgM3:7800});
 const section=(od:number,w:number)=>7800*Math.PI/4*(od**2-(od-2*w)**2)+900*Math.PI/4*(od-2*w)**2+140*Math.PI/4*((od+.04)**2-od**2);
 const body=25+.9+140*Math.PI/4*((.1683+.04)**2-.1683**2);const total=Math.PI/2*section(.2191,.00818)+(section(.2191,.00818)+4*section((.2191+.1683)/2,(.00818+.00711)/2)+section(.1683,.00711))/6+body;
 expect(p.rigidMassKg).toBeCloseTo(body,10);expect(p.massKg).toBeCloseTo(total,10);expect(canonicalPriorEvidenceJson(source)).toBe(bytes);
});
it("holds stale and nonrepresented source fields rather than silently projecting",()=>{
 const tamper=structuredClone(source);tamper.input.geometry.nodes[0].x+=1;expect(()=>preparePriorColdProjection(tamper,audit(tamper))).toThrow(/digests/);
 const unsupported=structuredClone(source);unsupported.input.geometry.segments[2].meta.massCenter={offsetLocalMm:[2,3,4]};rehash(unsupported);expect(()=>preparePriorColdProjection(unsupported,audit(unsupported))).toThrow(/rigid member fields/);
 const bad=structuredClone(source);bad.input.geometry.nodes[4].x+=1;rehash(bad);expect(()=>preparePriorColdProjection(bad,audit(bad))).toThrow(/noncoincident CNode/);
 const pressure=structuredClone(source);pressure.input.settings.pressureMPa=2;rehash(pressure);expect(()=>preparePriorColdProjection(pressure,audit(pressure))).toThrow(/digests/);
});
it("checks prior paired raw result receipt and refuses any altered schedule",async()=>{
 const i=audit(source),p=await verifyPriorColdSchedule(source,undefined,peer,i,digest);expect(p.fractions).toEqual([.1,1]);expect(p.integrityBasis).toBe("PAIRED_RAW_RESULT_DIGEST");
 const preview=preparePriorColdProjection(source,i),spec=buildPriorColdMechanicalSpec(preview,p);expect(spec.mechanicalReferenceMaterialByElement).toEqual(preview.mechanicalMaterial);expect(spec.thermalAlphaPerK).toBeUndefined();expect(spec.allowableScPa).toBeUndefined();expect(spec.allowableShPa).toBeUndefined();expect(spec.reviewedSource?.priorCanonical?.inputSha256).toBe(i.inputSha256);expect(()=>buildPriorColdMechanicalSpec(preview,{...p,inputSha256:sha("other")})).toThrow(/stale source/);
 const peer2=structuredClone(peer);peer2.attempts[0].mechanicalFactor=.2;await expect(verifyPriorColdSchedule(source,undefined,peer2,i,digest)).rejects.toThrow(/must match/);
 const bad=structuredClone(source);bad.resultReceipt.attempts[0].mechanicalFactor="0.1";await expect(verifyPriorColdSchedule(bad,undefined,bad.resultReceipt,i,digest)).rejects.toThrow(/convergence failed/);
});
it("validates the actual source and baseline hash self-digest of a W+H accepted schedule",async()=>{
 const e=structuredClone(source);e.input.settings.nodeOverrides={B:{loads:{z:36}}};rehash(e);const i=audit(e);expect(i.caseFormula).toBe("W+H");const r={schema:"fabricated W+H",sourceSha256:e.sourceSha256,baselineInputSha256:e.inputSha256,inputSha256:sha("history wrapper"),precisionManifestSha256:sha("manifest"),status:"REFERENCE_CALCULATED",engineeringQualified:false,sourceRelease:"BLOCKED",lastConvergedStep:"SUS_WH_ONLY",checks:[{mechanicalFactor:.1,passed:true,contactConverged:true,wrench:{passed:true}},{mechanicalFactor:1,passed:true,contactConverged:true,wrench:{passed:true}}]};
 const sealed={...r,resultSha256:sha(canonicalPriorEvidenceJson(r))};const p=await verifyPriorColdSchedule(e,sealed,sealed,i,digest);expect(p.integrityBasis).toBe("SELF_DIGEST_AND_PAIRED_RECEIPT");expect(p.fractions).toEqual([.1,1]);const bad={...sealed,lastConvergedStep:"other"};await expect(verifyPriorColdSchedule(e,bad,bad,i,digest)).rejects.toThrow(/self-digest/);
});
