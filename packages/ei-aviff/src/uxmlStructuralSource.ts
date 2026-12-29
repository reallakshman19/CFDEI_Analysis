import type { PipeSourceOperatingEvidence, PipingStructuralSource } from "@g3d/core-contracts";
import { numOrNull, rec, strVal, type ParsedUxmlDocument, type RawRecord } from "./uxmlModel";
const get=(v:unknown):number|undefined=>numOrNull(v)??undefined;
const finite=(v:number|undefined):v is number=>v!==undefined&&Number.isFinite(v);
function evidence(c:RawRecord,units:RawRecord):PipeSourceOperatingEvidence {
  const a=rec(c.rawAttributes),d=rec(c.derived),g=rec(d.engineeringGeometry),m=rec(d.dimensions);
  const materialId=strVal(a.MATERIAL)||undefined,materialNumber=a.SOURCE==="cii-to-uxml"?get(a["CII-MATERIAL-NUMBER"]):undefined;
  const outerDiameterMm=get(g.odMm??m.odMm??a["CONNECTION-OD-MM"]),wallThicknessMm=get(g.wallThicknessMm??m.wallThicknessMm??m.wallMm??a["CONNECTION-WALL-MM"]);
  const temperatureUnit=strVal(units.temperature).toUpperCase(),pressureUnit=strVal(units.pressure).toUpperCase();
  const temp=(v:unknown)=>{const n=get(v);if(n===undefined)return undefined;return ["C","DEGC","CELSIUS"].includes(temperatureUnit)?n:["F","DEGF","FAHRENHEIT"].includes(temperatureUnit)?(n-32)*5/9:temperatureUnit==="K"?n-273.15:undefined;};
  const factors:Record<string,number>={PA:1,KPA:1000,MPA:1e6,BAR:1e5,BARG:1e5,BARA:1e5,PSI:6894.757293168,PSIG:6894.757293168,PSIA:6894.757293168};
  const press=(v:unknown)=>{const n=get(v),scale=factors[pressureUnit];return n!==undefined&&scale!==undefined?n*scale:undefined;};
  const insulationThicknessMm=get(a["INSULATION-THICKNESS"]),insulationDensityKgM3=get(a["INSULATION-DENSITY-KG-M3"]);
  const insulationMassKgM=insulationThicknessMm===0?0:finite(outerDiameterMm)&&finite(insulationThicknessMm)&&finite(insulationDensityKgM3)&&outerDiameterMm>0&&insulationThicknessMm>=0&&insulationDensityKgM3>=0
    ?Math.PI*((outerDiameterMm/2000+insulationThicknessMm/1000)**2-(outerDiameterMm/2000)**2)*insulationDensityKgM3:undefined;
  return {componentId:strVal(c.id),componentKind:strVal(c.normalizedType||c.type),materialId,materialNumber,outerDiameterMm,wallThicknessMm,
    installationTempC:temp(a["INSTALLATION-TEMPERATURE"]),temperature1C:temp(a["TEMPERATURE-1"]),temperature2C:temp(a["TEMPERATURE-2"]),
    pressure1Pa:press(a["PRESSURE-1"]),pressure2Pa:press(a["PRESSURE-2"]),corrosionAllowanceMm:get(a["CORROSION-ALLOWANCE"]),
    fluidDensityKgM3:get(a["FLUID-DENSITY-KG-M3"]??m.fluidDensityKgM3),metalDensityKgM3:get(a["MATERIAL-DENSITY-KG-M3"]??m.materialDensityKgM3),
    insulationThicknessMm,insulationDensityKgM3,insulationMassKgM,bendRadiusMm:get(g.bendRadiusMm??a["BEND-RADIUS-MM"]),geometryStatus:strVal(d.engineeringGeometryStatus)||undefined};
}
export function preserveStructuralSource(doc:ParsedUxmlDocument):PipingStructuralSource {
  return structuredClone({version:"uxml-structural-source/1",units:doc.units,axes:doc.axes,components:doc.components,anchors:doc.anchors,ports:doc.ports,segments:doc.segments,supports:doc.supports,topologyHints:doc.topologyHints,lossContract:doc.lossContract,
    operatingEvidence:Object.fromEntries(doc.components.map(c=>[strVal(c.id),evidence(c,doc.units)]))});
}
