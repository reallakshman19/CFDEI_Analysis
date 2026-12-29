/** Named, explicitly reviewed mechanical-only replay; not a licensed code load case by inference. */
export interface PipeStressReferenceCase {
 id:string;formula:"W"|"W+H";authority:"OWNER_BENCHMARK_REFERENCE"|"CAESAR_REPORTED_CASE";evidenceRef:string;verified:true;
}
export const validPipeStressReferenceCase=(v:PipeStressReferenceCase|undefined):v is PipeStressReferenceCase=>!!v&&typeof v.id==="string"&&v.id.trim().length>0&&v.id.length<=100&&["W","W+H"].includes(v.formula)&&["OWNER_BENCHMARK_REFERENCE","CAESAR_REPORTED_CASE"].includes(v.authority)&&typeof v.evidenceRef==="string"&&v.evidenceRef.trim().length>0&&v.verified===true;
