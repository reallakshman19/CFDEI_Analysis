import type {FeaStudySpec,Generic3dDocument} from "@g3d/core-contracts";
import {historyManager,useSceneStore,parseProjectJson} from "../state";

/** A study is document-owned and undoable. Results are deliberately not persisted. */
export const DEFAULT_STATIC_STUDY:FeaStudySpec={
  id:"study_default",name:"Static Structural 1",analysisType:"linear_static",targetNodeIds:[],
  meshSettings:{preset:"standard",elementOrder:2,curvatureRefinement:true},constraints:[],loads:[],
  modalSettings:{numModes:6,shiftOmegaSq:0},thermalSettings:{referenceTempC:20,boundaries:[]}
};
export function currentStudy(doc:Generic3dDocument):FeaStudySpec{
  return Object.values(doc.studies??{})[0]??DEFAULT_STATIC_STUDY;
}
export function commitStudy(next:FeaStudySpec):void{
  const doc=useSceneStore.getState().document, prev=doc.studies?.[next.id];
  historyManager.execute({id:`study_${Date.now().toString(36)}`,label:"Edit analysis study",
    forwardOps:[{type:"setStudy",study:next}],
    inverseOps:prev?[{type:"setStudy",study:prev}]:[{type:"deleteStudy",studyId:next.id}]});
}
/** Explicit project format only; native CAD files and piping JSON retain their own importer. */
export async function importNativeStudyProject(file:File):Promise<Generic3dDocument|null>{
  if(!file.name.toLowerCase().endsWith(".g3d.json"))return null;
  const doc=parseProjectJson(await file.text());
  if(Object.values(doc.nodes).some(n=>n.type==="imported_mesh"))throw new Error("Imported mesh assets require the G3D archive; geometry-only JSON cannot restore them.");
  if(doc.studies && (typeof doc.studies!=="object" || Array.isArray(doc.studies)))throw new Error("Invalid saved study record.");
  for(const [key,st] of Object.entries(doc.studies??{})){
    if(!st || key!==st.id || !Array.isArray(st.targetNodeIds) || !Array.isArray(st.constraints) || !Array.isArray(st.loads) || !st.meshSettings || !["linear_static","modal","thermal_steady","coupled_thermal_static"].includes(st.analysisType))
      throw new Error("Invalid saved analysis study.");
    if(st.targetNodeIds.some(id=>!doc.nodes[id]))throw new Error("Saved study references missing CAD geometry.");
  }
  return doc;
}

export async function restoreNativeStudyProject(doc:Generic3dDocument,persistence:{saveBaseSnapshot(doc:Generic3dDocument,revision:number):Promise<unknown>}){
 historyManager.clear();useSceneStore.getState().loadDocument(doc,0);
 await persistence.saveBaseSnapshot(doc,0);
}
