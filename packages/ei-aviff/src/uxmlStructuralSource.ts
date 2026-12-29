import type {PipingStructuralSource} from "@g3d/core-contracts";
import {rec,numOrNull,strVal,type RawRecord} from "./uxmlModel";

/** Source UXML numeric attributes are accepted only in their declared units.
 * Missing fields remain absent, not zero. The component's original ID is retained
 * when its graph representation contains multiple pipe spans. */
export function structuralSourceFromUxml(component:RawRecord,units:RawRecord):PipingStructuralSource|undefined {
 const a=rec(component.rawAttributes),sourceComponentId=strVal(component.id);
 if(!sourceComponentId)return;
 const value=(key:string,valid:(n:number)=>boolean)=>{const v=numOrNull(a[key]);return v!==null&&valid(v)?v:undefined;};
 const positive=(n:number)=>n>0,nonnegative=(n:number)=>n>=0,all=()=>true;
 const c=strVal(units.temperature).toUpperCase()==="C",mm=strVal(units.length).toUpperCase()==="MM",kg=strVal(units.weight).toUpperCase()==="KG";
 const out:PipingStructuralSource={sourceComponentId};
 const fields:Partial<PipingStructuralSource>={material:strVal(a.MATERIAL)||undefined,metalDensityKgM3:value("MATERIAL-DENSITY-KG-M3",positive),installedTempC:c?value("INSTALLATION-TEMPERATURE",all):undefined,operatingTempC:c?value("TEMPERATURE-1",all):undefined,corrosionAllowanceMm:mm?value("CORROSION-ALLOWANCE",nonnegative):undefined,insulationThicknessMm:mm?value("INSULATION-THICKNESS",nonnegative):undefined,insulationDensityKgM3:value("INSULATION-DENSITY-KG-M3",positive),componentDryMassKg:kg?value("WEIGHT",nonnegative):undefined};
 for(const [k,v] of Object.entries(fields))if(v!==undefined)Object.assign(out,{[k]:v});
 return Object.keys(out).length>1?out:undefined;
}
export function checkedStructuralSource(value:unknown):PipingStructuralSource{
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid structural source metadata.");
 const q=rec(value),id=q.sourceComponentId;if(typeof id!=="string"||!id)throw Error("Missing source component identity.");
 const out:PipingStructuralSource={sourceComponentId:id};
 if(q.material!==undefined){if(typeof q.material!=="string")throw Error("Invalid source material.");out.material=q.material;}
 for(const k of ["metalDensityKgM3","installedTempC","operatingTempC","corrosionAllowanceMm","insulationThicknessMm","insulationDensityKgM3","componentDryMassKg"] as const){
  const v=q[k];if(v===undefined)continue;
  if(typeof v!=="number"||!Number.isFinite(v)||(!["installedTempC","operatingTempC"].includes(k)&&v<0)||(["metalDensityKgM3","insulationDensityKgM3"].includes(k)&&v<=0))throw Error("Invalid structural source field "+k);
  out[k]=v;
 }
 return out;
}
