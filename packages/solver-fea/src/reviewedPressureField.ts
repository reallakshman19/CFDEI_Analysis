import type {ReviewedPressureFieldSpec,ReviewedPressureFieldResult} from "@g3d/core-contracts";
/** Spatial pressure diagnostic only. Reference pressure explicitly applied to kinematic/dynamic
 * gauge p; p_rgh and pressure energy variables are not accepted. No phase-change or erosion prediction. */
export function reviewPressureField(s:ReviewedPressureFieldSpec):ReviewedPressureFieldResult{
 const {cells,basis,referenceAbsolutePa:ref,densityKgM3:rho,vaporPressurePa:pv,pressureUncertaintyPa:u}=s;
 const gauge=basis==="KINEMATIC_GAUGE_M2S2"||basis==="DYNAMIC_GAUGE_PA";
 if(!s.sourceId.trim()||!s.meshId.trim()||!s.fullFieldAndDatumReviewed||
  !["p","pAbsolute"].includes(s.fieldName)||!["KINEMATIC_GAUGE_M2S2","DYNAMIC_GAUGE_PA","ABSOLUTE_PA"].includes(basis)||
  (gauge&&(s.fieldName!=="p"||!Number.isFinite(ref)||ref!<=0))||(!gauge&&(s.fieldName!=="pAbsolute"||ref!==undefined))||
  (basis==="KINEMATIC_GAUGE_M2S2"&&(!Number.isFinite(rho)||rho!<=0))||
  ![pv,s.temperatureK,u].every(Number.isFinite)||pv<=0||s.temperatureK<=0||u<0||
  cells.length!==s.expectedCellCount||cells.length<1||cells.length>250000||new Set(cells.map(c=>c.cellId)).size!==cells.length)
  throw Error("Complete reviewed pressure field, explicit absolute datum and vapor property/temperature/uncertainty required; p_rgh is not p.");
 const result:ReviewedPressureFieldResult["cells"]=[];let min=Infinity,minIndex=-1,total=0,below=0,near=0;
 for(const [i,c] of cells.entries()){
  if(!c.cellId.trim()||c.positionM.length!==3||!c.positionM.every(Number.isFinite)||!Number.isFinite(c.volumeM3)||c.volumeM3<=0||!Number.isFinite(c.pressure))throw Error("Invalid cell identity, coordinate, volume or pressure");
  const p=basis==="KINEMATIC_GAUGE_M2S2"?ref!+rho!*c.pressure:basis==="DYNAMIC_GAUGE_PA"?ref!+c.pressure:c.pressure;
  if(!Number.isFinite(p)||p<=0)throw Error("Nonphysical absolute pressure; single-phase field outside validity.");
  const margin=p-pv,eps=32*Number.EPSILON*Math.max(1,Math.abs(p),pv,u),cls=margin< -u-eps?"BELOW":margin<=u+eps?"UNCERTAIN":"ABOVE";
  total+=c.volumeM3;if(cls==="BELOW")below+=c.volumeM3;if(cls==="UNCERTAIN")near+=c.volumeM3;
  if(p<min){min=p;minIndex=i;}
  result.push({cellId:c.cellId,positionM:c.positionM,absolutePa:p,marginPa:margin,class:cls});
 }
 if(!Number.isFinite(total))throw Error("Non-finite mesh volume.");
 return {method:"SPATIAL_ABSOLUTE_PRESSURE_VAPOR_DIAGNOSTIC",status:below>0?"HOLD_PHASE_CHANGE_MODEL":near>0?"REVIEW_SATURATION_UNCERTAINTY":"NO_SUBSATURATION_IN_REVIEWED_CELLS_ONLY",
  source:JSON.parse(JSON.stringify(s)),minAbsolutePa:min,minCellId:cells[minIndex].cellId,minPositionM:cells[minIndex].positionM,totalVolumeM3:total,subsaturationVolumeM3:below,nearSaturationVolumeM3:near,cells:result};
}
