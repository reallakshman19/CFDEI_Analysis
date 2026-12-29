import type {PipingNetworkSpec,PipingSegmentSpec} from "./pipingContracts";
import type {RawPipeSourceRecord} from "./pipeStressSourceEvidence";
import type {Vec3} from "./math3d";
const num=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:typeof v==="string"&&v.trim()&&Number.isFinite(Number(v))?Number(v):undefined;
const obj=(v:unknown):RawPipeSourceRecord=>v&&typeof v==="object"?v as RawPipeSourceRecord:{};
export interface CiiRigidEvidence{typeCode:number;typeName:string;weightN:number;massKg:number;lengthMm:number;midpointM:Vec3;sourceComponentId:string;sourceSegmentId:string;}
export function isCiiRigid(c:RawPipeSourceRecord|undefined){const raw=obj(c?.rawAttributes);return raw.SOURCE==="cii-to-uxml"&&raw["CII-ELEMENT-TYPE"]==="RIGID";}
export function getCiiRigidEvidence(net:PipingNetworkSpec,s:PipingSegmentSpec,c:RawPipeSourceRecord):CiiRigidEvidence|{reason:string}{
 const src=net.structuralSource,bind=s.sourceBinding,raw=obj(c.rawAttributes);
 if(!src||!bind||!isCiiRigid(c)||String(src.units.length).toUpperCase()!=="MM"||String(src.units.coordinates).toUpperCase()!=="MM"||String(src.units.weight).toUpperCase()!=="KG")return{reason:"Original CII rigid ownership and exact original MM/kg units required."};
 const code=num(raw["CII-RIGID-TYPE"]),t=String(c.normalizedType??c.type??"").toUpperCase(),expected=code===1?"VALVE":code===2?"FLANGE":"UNKNOWN",kind=code===1?"VALVE_AXIS":code===2?"FLANGE_AXIS":"RIGID_AXIS";
 const rows=src.segments.filter(q=>q.componentId===c.id);
 if(code===undefined||![0,1,2,3,4].includes(code)||t!==expected||rows.length!==1||rows[0].id!==bind.segmentId||!Array.isArray(c.segmentIds)||c.segmentIds.length!==1||c.segmentIds[0]!==bind.segmentId||rows[0].type!==kind||raw.RIGID===false||
   !((rows[0].startAnchorId===bind.startAnchorId&&rows[0].endAnchorId===bind.endAnchorId)||(rows[0].endAnchorId===bind.startAnchorId&&rows[0].startAnchorId===bind.endAnchorId)))return{reason:"Original CII rigid type, axis and exact segment ownership need review."};
 const a=net.nodes.find(n=>n.id===s.startNodeId),b=net.nodes.find(n=>n.id===s.endNodeId),lengthMm=num(raw.LENGTH),weightN=num(raw["CII-RIGID-WEIGHT-N"]),weightKg=num(raw.WEIGHT),massKg=weightN===undefined?NaN:weightN/9.80665;
 if(!a||!b||lengthMm===undefined||lengthMm<=0||Math.abs(Math.hypot(...a.positionM.map((x,i)=>(x-b.positionM[i])*1000))-lengthMm)>.02)return{reason:"Original CII rigid length differs from the reviewed exact source endpoints."};
 if(weightN===undefined||weightN<0||weightKg!==undefined&&Math.abs(weightKg-massKg)>1e-6||raw.WEIGHT!=null&&weightKg===undefined)return{reason:"Original CII rigid weight is missing or conflicts with reported kg; no substitute mass."};
 const typeName=String(raw["CII-RIGID-TYPE-NAME"]??"Source rigid");
 return {typeCode:code,typeName,weightN,massKg,lengthMm,midpointM:a.positionM.map((x,i)=>(x+b.positionM[i])/2) as Vec3,sourceComponentId:bind.componentId,sourceSegmentId:bind.segmentId};
}
