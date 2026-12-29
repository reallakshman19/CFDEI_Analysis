import {readFileSync} from "node:fs";import {createHash} from "node:crypto";import {it,expect} from "vitest";
import {auditPriorColdEvidence,canonicalPriorEvidenceJson} from "@g3d/core-contracts";
const receipt=JSON.parse(readFileSync(new URL("./fixtures/pipe-stress/fabricated-prior-control.json",import.meta.url),"utf8")),h=(x:string|Buffer)=>createHash("sha256").update(x).digest("hex"),source=h(readFileSync(new URL("./fixtures/pipe-stress/fabricated-prior-control.cii",import.meta.url)));
it("matches prior canonical digest and original source bytes but explicitly does not solve or release",()=>{
 const a=auditPriorColdEvidence(receipt,source,h(canonicalPriorEvidenceJson(receipt.input)));
 expect(a).toMatchObject({verifiedCustody:true,nodeCount:2,memberCount:1,positiveFriction:1,caseFormula:"W",issues:[]});
 expect(a.capabilityHolds).toContain("Explicit source-bound transfer/review and signed reaction, displacement, stress comparison not yet qualified.");
 expect(auditPriorColdEvidence(receipt,"f".repeat(64),receipt.inputSha256).verifiedCustody).toBe(false);
 const c=structuredClone(receipt);c.input.geometry.nodes[0].x=1;
 expect(auditPriorColdEvidence(c,source,h(canonicalPriorEvidenceJson(c.input))).verifiedCustody).toBe(false);
 const hot=structuredClone(receipt);hot.input.settings.thermalEnabled=true;hot.inputSha256=h(canonicalPriorEvidenceJson(hot.input));expect(auditPriorColdEvidence(hot,source,hot.inputSha256).verifiedCustody).toBe(false);
});
