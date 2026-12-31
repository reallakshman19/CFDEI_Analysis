import {migrateDocumentToCurrent,type Generic3dDocument,type FeaStudySpec} from "@g3d/core-contracts";
export const blankStudy=():FeaStudySpec=>({id:"study_default",name:"Static Structural 1",analysisType:"linear_static",targetNodeIds:[],meshSettings:{preset:"standard",elementOrder:2,curvatureRefinement:true},constraints:[],loads:[],modalSettings:{numModes:6,shiftOmegaSq:0},thermalSettings:{referenceTempC:20,boundaries:[]}});
function withoutResultHashes(s:FeaStudySpec):FeaStudySpec{const {cachedMeshAssetHash:_m,cachedResultAssetHash:_r,...rest}=s;return rest;}
export function prepareProjectSave(doc:Generic3dDocument,study:FeaStudySpec):Generic3dDocument{
 const studies=Object.fromEntries(Object.entries({...doc.studies,[study.id]:study}).map(([id,s])=>[id,withoutResultHashes(s)]));
 return {...doc,studies,metadata:{...doc.metadata,activeStudyId:study.id}};
}
export function parseAndMigrateProjectJson(text:string){
 const r=migrateDocumentToCurrent(JSON.parse(text));if(!r.ok)throw Error(r.errors.join("; "));
 if(Object.values(r.doc.nodes).some(n=>n.type==="imported_mesh"))throw Error("Imported mesh assets require a complete project archive; JSON opening held.");
 const studies=r.doc.studies??{},active=typeof r.doc.metadata?.activeStudyId==="string"?r.doc.metadata.activeStudyId:"";
 const study=studies[active]??Object.values(studies)[0]??blankStudy();
 if(!Array.isArray(study.targetNodeIds)||!Array.isArray(study.constraints)||!Array.isArray(study.loads)||!study.meshSettings||
  study.targetNodeIds.some(id=>!r.doc.nodes[id]))throw Error("Study targets or settings invalid; source unchanged.");
 return {...r,doc:prepareProjectSave(r.doc,study),study:withoutResultHashes(study)};
}
export function triggerEmergencyBackupDownload(doc:Generic3dDocument):string{
 const filename=(doc.name||"project").replace(/[^A-Za-z0-9_-]/g,"_").slice(0,48)+"_emergency.g3d.json";
 const url=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)+"\n"],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return filename;
}
