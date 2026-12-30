import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {transferSurfaceTraction} from "../packages/solver-fea/src/surfaceTractionTransfer.ts";
const root=resolve(process.argv[2]);const summaries=[];
for(const basis of ["pressure","total"]){
 let ledger;try{ledger=JSON.parse(readFileSync(resolve(root,"surface-traction-"+basis+"-comparison.json"),"utf8"));}catch(e){if(basis==="total"&&process.argv.includes("--pressure-only"))continue;throw e;}
 assert.equal(ledger.length,5);
 for(const row of ledger){
  const dir=resolve(root,row.case),spec=JSON.parse(readFileSync(resolve(dir,"surface-traction-"+basis+"-source.json"),"utf8"));
  const result=transferSurfaceTraction({...spec,fullPatchReviewed:true});
  assert.equal(result.nodalLoads.length,row.vertices);assert.equal(result.source.expectedFaceCount,row.faces);
  assert(result.referenceForceErrorPct<=1&&result.referenceMomentErrorPct<=1);
  assert(result.forceResidualRelative<=1e-10&&result.momentResidualRelative<=1e-10&&result.virtualWorkResidualRelative<=1e-10);
  writeFileSync(resolve(dir,"surface-traction-"+basis+"-receipt.json"),JSON.stringify(result));
  summaries.push({case:row.case,basis,faces:row.faces,nodes:row.vertices,forceRefErrorPct:result.referenceForceErrorPct,momentRefErrorPct:result.referenceMomentErrorPct,
   forceResidualRelative:result.forceResidualRelative,momentResidualRelative:result.momentResidualRelative,virtualWorkResidualRelative:result.virtualWorkResidualRelative});
 }
}
writeFileSync(resolve(root,"surface-traction-transfer-summary.json"),JSON.stringify(summaries,null,2));console.log(summaries);
