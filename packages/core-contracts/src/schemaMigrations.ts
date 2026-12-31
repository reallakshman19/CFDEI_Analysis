import {G3D_SCHEMA_VERSION} from "./version";
import {validateDocument,type Generic3dDocument} from "./sceneModel";
const record=(v:unknown):v is Record<string,unknown>=>typeof v==="object"&&v!==null&&!Array.isArray(v);
/** Adapt only provably metadata-equivalent revisions. Do not manufacture transforms or material. */
export function migrateDocumentToCurrent(input:unknown):{ok:true;doc:Generic3dDocument;appliedSteps:string[]}|{ok:false;errors:string[]}{
 if(!record(input))return {ok:false,errors:["Project must be a JSON object."]};
 const raw=structuredClone(record(input.document)&&input.nodes===undefined?input.document:input);
 const steps:string[]=[];
 if(raw.schemaVersion===1||raw.schemaVersion==="1"||raw.schemaVersion==="v1"){
  raw.schemaVersion=G3D_SCHEMA_VERSION;steps.push("Explicit v1 metadata version normalized");
 }
 if(raw.schemaVersion!==G3D_SCHEMA_VERSION)return {ok:false,errors:["Unknown/unsupported schema version; source unchanged."]};
 if(raw.pipingNetwork!==undefined){
  if(raw.engineering!==undefined&&!record(raw.engineering))return {ok:false,errors:["Invalid engineering envelope."]};
  const eng=record(raw.engineering)?raw.engineering:{};
  if(eng.pipingNetwork!==undefined)return {ok:false,errors:["Conflicting top-level and engineering piping networks; review source."]};
  raw.engineering={...eng,pipingNetwork:raw.pipingNetwork};delete raw.pipingNetwork;steps.push("Preserved top-level pipingNetwork in engineering envelope");
 }
 const check=validateDocument(raw);if(!check.ok)return check;
 const doc=check.doc,errors:string[]=[];
 if(new Set(doc.rootNodeIds).size!==doc.rootNodeIds.length||doc.rootNodeIds.some(id=>!doc.nodes[id]))errors.push("Duplicate or orphaned root ID; source held.");
 for(const node of Object.values(doc.nodes)){
  if(Math.abs(Math.hypot(...node.transform.rotation)-1)>1e-6||node.transform.scale.some(s=>Math.abs(s)<1e-12))errors.push(node.id+": degenerate transform; source held.");
  if("materialId" in node&&!doc.materials[node.materialId])errors.push(node.id+": referenced material missing; no substitute.");
  if(node.type==="boolean"&&node.operandIds.some(id=>!doc.nodes[id]))errors.push(node.id+": missing boolean operand.");
 }
 if(doc.engineering?.pipingNetwork){
  const net=doc.engineering.pipingNetwork;
  if(!Array.isArray(net.nodes)||!Array.isArray(net.segments))errors.push("Invalid piping topology.");
  else {const ids=new Set(net.nodes.map(n=>n.id));if(ids.size!==net.nodes.length||net.segments.some(s=>!ids.has(s.startNodeId)||!ids.has(s.endNodeId)))errors.push("Invalid piping identities/connectivity.");}
 }
 return errors.length?{ok:false,errors}:{ok:true,doc,appliedSteps:steps};
}
