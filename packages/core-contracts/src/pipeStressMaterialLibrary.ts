import type {ReviewedMaterialReceipt} from "./pipeStressContracts";
export const MATERIAL_SOURCE_REVISION="933ea2d95cd03e6a7f6ad4e3854e2a787e5d542953b37aa0373868683089f77e";
export const B313_PACK_SHA256="3aa6f2f3a4f04e45620f3ae7176e7ea39cc807e46b6beb1da7c328d61ac9b78b";

export interface MaterialPackRow{number:number;name:string;ordinal:number;densityKgM3:number|null;poisson:number|null;rows:Array<[number,number|null,number|null,number|null,number|null,number|null]>;}
export interface B313MaterialPack{schema:string;revision:string;code:string;columns:string[];materials:MaterialPackRow[];}
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const nameKey=(v:string)=>v.toUpperCase().trim().replace(/^ASTM\s+/,"").replace(/\b(?:GRADE|GR)\.?\s*/g,"").replace(/[^A-Z0-9]/g,"");
export function materialIdentityMatches(source:{materialNumber?:number;materialId?:string},row:{number:number;name:string}){return (source.materialNumber!==undefined||!!source.materialId?.trim())&&(source.materialNumber===undefined||source.materialNumber===row.number)&&(!source.materialId?.trim()||nameKey(source.materialId)===nameKey(row.name));}
export function validateB313MaterialPack(p:unknown):B313MaterialPack{
 const b=p as B313MaterialPack;
 if(!b||b.schema!=="iso-material-library/v1"||b.revision!==MATERIAL_SOURCE_REVISION||b.code!=="3"||!Array.isArray(b.materials)||b.materials.length!==201||JSON.stringify(b.columns)!==JSON.stringify(["temperatureC","expansionPerC","allowableMPa","modulusMPa","yieldMPa","utsMPa"]))throw Error("B31.3 material source revision/schema/count mismatch.");
 const numericOrNull=(v:unknown)=>v===null||finite(v);
 for(const r of b.materials)if(!Number.isInteger(r.number)||!Number.isInteger(r.ordinal)||typeof r.name!=="string"||!r.name.trim()||!numericOrNull(r.densityKgM3)||!numericOrNull(r.poisson)||!Array.isArray(r.rows)||!r.rows.length||r.rows.some((x,i)=>!Array.isArray(x)||x.length!==6||!finite(x[0])||!x.slice(1).every(numericOrNull)||i>0&&x[0]<=r.rows[i-1][0]))throw Error("Source material row is malformed or unordered.");
 return b;
}
function interpolate(rows:MaterialPackRow["rows"],temperature:number,column:number):number|null{
 for(let i=0;i<rows.length;i++){const row=rows[i],t=row[0],v=row[column];if(t===temperature)return finite(v)?v:null;if(i+1<rows.length&&t<temperature&&temperature<rows[i+1][0]){const b=rows[i+1],w=b[column];return finite(v)&&finite(w)?v+(w-v)*(temperature-t)/(b[0]-t):null;}}
 return null;
}
export function matchColdMaterial(p:B313MaterialPack,identity:{number?:number;name?:string},temperatureC:number):{properties:ReviewedMaterialReceipt["properties"];receipt:ReviewedMaterialReceipt}|{reason:string}{
 if(!finite(temperatureC))return {reason:"Review installation/reference temperature explicitly."};
 const byNumber=identity.number!=null?p.materials.filter(r=>r.number===identity.number):p.materials;
 const byName=identity.name?.trim()?byNumber.filter(r=>nameKey(r.name)===nameKey(identity.name!)):byNumber;
 if(identity.number==null&&!identity.name?.trim())return {reason:"Original material number or exact designation missing."};
 const distinct=byName.filter((v,i)=>!byName.slice(0,i).some(r=>{const {ordinal:a,...x}=r,{ordinal:b,...y}=v;return JSON.stringify(x)===JSON.stringify(y);}));
 if(distinct.length!==1)return{reason:distinct.length?"Ambiguous source material identity.":"Source code 3 number/name not matched; no substitution."};
 const r=distinct[0],e=interpolate(r.rows,temperatureC,3),allow=interpolate(r.rows,temperatureC,2),alpha=interpolate(r.rows,temperatureC,1);
 if(!finite(e)||e<=0||!finite(allow)||allow<=0||!finite(alpha)||!finite(r.densityKgM3)||r.densityKgM3<=0||!finite(r.poisson)||r.poisson<0||r.poisson>=.5)return{reason:"Material source lacks exact/bracketed reference properties; no extrapolation or invented values."};
 const properties={youngsModulusPa:e*1e6,poissonsRatio:r.poisson,metalDensityKgM3:r.densityKgM3,thermalAlphaPerK:alpha,allowableScPa:allow*1e6,allowableShPa:allow*1e6};
 return{properties,receipt:{properties,code:"3",number:r.number,name:r.name,ordinal:r.ordinal,sourceRevision:MATERIAL_SOURCE_REVISION,temperatureC,evidenceRef:"Authorized B31.3 numeric code 3 material export; cold reference values, edition/thermal basis provisional."}};
}
