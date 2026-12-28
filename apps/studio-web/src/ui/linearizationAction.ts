import type {FeaResultPayload,FeaStudySpec,VolumeMeshPayload,Vec3,StressLinearizationPayload,Generic3dDocument} from "@g3d/core-contracts";
import {useEffect} from "react";
import type {SimulationActions} from "./SimulateInspector";
export function makeLinearizationAction(mesh:VolumeMeshPayload|null,result:FeaResultPayload|null,actions:SimulationActions|undefined,setBusy:(b:boolean)=>void,setError:(s:string|null)=>void,setValue:(v:StressLinearizationPayload|null)=>void){
 return async (pointA:Vec3,pointB:Vec3,numSamples:number)=>{
  if(!mesh||!result||!actions?.linearizeStress)return;
  setBusy(true);setError(null);
  try{setValue(await actions.linearizeStress(mesh,result,pointA,pointB,numSamples));}
  catch(err){setError(err instanceof Error?err.message:String(err));}
  finally{setBusy(false);}
 };
}
/** Geometry, material and study edits invalidate numerical output.
 * Camera-only changes and same-generation result renders do not. */
export function useInvalidateFeaResults(doc:Generic3dDocument,study:FeaStudySpec,_meshCached:boolean,reset:()=>void){
 useEffect(()=>{reset();},[doc.nodes,doc.materials,study]);
}
