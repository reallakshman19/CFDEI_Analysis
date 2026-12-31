import {expect,it} from "vitest";
import {mkdirSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {createHash} from "node:crypto";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
import {MOHMMED_SLUG_SETTINGS,WASP_SLUG_SETTINGS} from "../src/ui/StratifiedSlugControlFields";
const bundle=(name:string,base:typeof MOHMMED_SLUG_SETTINGS|typeof WASP_SLUG_SETTINGS,axial:number,section:number,radial:number,dt:number,seed:number)=>
 generateOpenFoamCaseBundle({...base,caseName:name,domainMode:"stratified_slug_control",stratifiedSlugControl:{...base.stratifiedSlugControl,axialCells:axial,sectionCells:section,radialCells:radial,maxDtS:dt,perturbationMs:seed}} as OpenFoamCaseSpec);
it("preserves all 68 previously verified WASP deck bytes; new source is opt-in",()=>{
 const files:{name:string;content:string}[]=[];
 for(const [tag,a,n,m,dt,seed] of [["coarse",120,4,3,.002,0],["fine",160,6,4,.002,0],["fine_time",160,6,4,.001,0],["fine_seed",160,6,4,.002,.02]] as const){
  for(const f of bundle("slug_"+tag,WASP_SLUG_SETTINGS,a,n,m,dt,seed).files)files.push({name:"slug_"+tag+"/"+f.path,content:f.content});
 }
 const hash=createHash("sha256");
 // Independent aggregate from exact archived PR #14 deck artifact 18226345061.
 for(const f of files.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0))hash.update(f.name+"\0"+f.content+"\0");
 expect(files.length).toBe(68);expect(hash.digest("hex")).toBe("cada4b4597944cebd4ae11eb0a9a48eb4e3bb62b0ba1a6d5a46cb9dcd1468eb7");
});
it("authors the opt-in original 81D source, distinct diagnostics and real case artifacts",()=>{
 for(const [tag,a,n,m] of [["coarse",120,4,3],["fine",160,6,4]] as const){
  const name="h02_"+tag,b=bundle(name,MOHMMED_SLUG_SETTINGS,a,n,m,.002,0), get=(p:string)=>b.files.find(f=>f.path===p)!.content;
  const r=JSON.parse(get("slugGenerationReference.json"));
  expect(r.sourceMatchedReportedInputs).toBe(true);expect(r.sourceMatchedPrimitiveInputs).toBe(false);
  expect(r.source.observations).toEqual([{stationM:5.994,approxFrequencyHz:.671841,meanSlugLengthOverD:6.459}]);
  expect(r.source.translationSpeedMsUnspecifiedStation).toBe(3.94);expect(r.source.measurementDurationS).toBeNull();
  expect(r.virtualProbeLayout.points).toHaveLength(192);expect(r.virtualProbeLayout.stationsM).toContain(5.994);
  expect(r.virtualProbeLayout.commonObservationStartS).toBe(10);expect(r.geometry.durationS).toBe(40.1);
  expect(r.initialization).toBe("FLAT_LAYER_NO_PLUG");expect(r.status).toContain("HOLD");
  expect(get("system/controlDict")).toContain("virtualChord { type probes");
  expect(get("0/U")).toContain("(4.188 0 0)");expect(get("0/U")).toContain("(1.72 0 0)");
  expect(get("system/setFieldsDict")).not.toContain("seed");
  const edited=generateOpenFoamCaseBundle({...MOHMMED_SLUG_SETTINGS,caseName:"edited",domainMode:"stratified_slug_control",stratifiedSlugControl:{...MOHMMED_SLUG_SETTINGS.stratifiedSlugControl,superficialGasMs:2.2}} as OpenFoamCaseSpec);
  expect(JSON.parse(edited.files.find(f=>f.path==="slugGenerationReference.json")!.content).sourceMatchedReportedInputs).toBe(false);
  expect(()=>generateOpenFoamCaseBundle({...MOHMMED_SLUG_SETTINGS,caseName:"short",domainMode:"stratified_slug_control",stratifiedSlugControl:{...MOHMMED_SLUG_SETTINGS.stratifiedSlugControl,lengthM:5}} as OpenFoamCaseSpec)).toThrow();
  const root=process.env.CA_H02_OUTPUT;
  if(root)for(const f of b.files){const p=resolve(root,name,f.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.content);}
 }
});
