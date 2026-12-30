import {mkdirSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {it,expect} from "vitest";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
it("exports actual 360-degree phase-change FVM and keeps independent source separate",()=>{
 const root=process.env.CA_G_VENTURI_OUTPUT;
 for(const [name,regime,sec,rad,ax,dt,duration] of [["bubbly_coarse","bubbly",4,2,96,2.5e-5,.06],["bubbly_coarse_time","bubbly",4,2,96,1.25e-5,.06],["bubbly_fine","bubbly",8,4,192,1.25e-5,.06],["bubbly_long","bubbly",4,2,96,2.5e-5,.24],["reentrant_coarse","reentrant",4,2,96,2.5e-5,.06],["reentrant_fine","reentrant",8,4,192,1.25e-5,.06],["liquid_control","liquid",4,2,96,2.5e-5,.06]] as const){
 const spec:OpenFoamCaseSpec={caseName:name,domainMode:"cavitation_venturi",solver:"interPhaseChangeFoam",turbulence:"kOmegaSST",fluidDensityKgM3:997,kinematicViscosityM2s:1.004e-6,inletVelocityMs:[(regime==="reentrant"?13.5:13.7)*(.01667/.05)**2,0,0],cavitationVenturi:{regime,sectionCells:sec,radialCells:rad,axialCells:ax,durationS:duration,maxDtS:dt,vapourPressurePa:2339}};
 const baseline=generateOpenFoamCaseBundle(spec),sameDefault=generateOpenFoamCaseBundle({...spec,cavitationVenturi:{...spec.cavitationVenturi!,alphaNumericalMode:"SCALED_DEFAULT"}}),candidate=generateOpenFoamCaseBundle({...spec,cavitationVenturi:{...spec.cavitationVenturi!,alphaNumericalMode:"RAW_L1_LIMITER8"}});
 expect(sameDefault.files).toEqual(baseline.files);for(const item of candidate.files.filter(i=>!["system/fvSolution","venturiBenchmark.json"].includes(i.path)))expect(item.content).toEqual(baseline.files.find(j=>j.path===item.path)!.content);
 const rawDict=candidate.files.find(i=>i.path==="system/fvSolution")!.content;expect(rawDict.replace("nLimiterIter 8;","nLimiterIter 3;").replace("norm none; log 2; tolerance 1e-10;","tolerance 1e-8;")).toEqual(baseline.files.find(i=>i.path==="system/fvSolution")!.content);
 expect(JSON.parse(candidate.files.find(i=>i.path==="venturiBenchmark.json")!.content).alphaNumericalControls.rawL1ToleranceM3s).toBe(1e-10);
 const b=process.env.CA_G_VENTURI_MODE==="RAW_L1_LIMITER8"?candidate:baseline;const f=(p:string)=>b.files.find(x=>x.path===p)!.content;
 expect(f("0/alpha.water")).toContain("internalField uniform 1");
 expect(f("constant/transportProperties")).toContain("phaseChangeTwoPhaseMixture SchnerrSauer");
 for(const match of f("constant/transportProperties").matchAll(/\[(-?\d+(?: +-?\d+)+)\]/g))expect(match[1].split(/ +/)).toHaveLength(7);
 expect(f("system/controlDict")).toContain("type cuttingPlane");
 expect(f("system/blockMeshDict")).toContain("arc ");
 const receipt=JSON.parse(f("venturiBenchmark.json"));expect(receipt.status).toMatch(/^HOLD/);
 expect(receipt.reference.xOverL).toHaveLength(11);
 expect(()=>generateOpenFoamCaseBundle({...spec,cavitationVenturi:{...spec.cavitationVenturi!,vapourPressurePa:1e6}})).toThrow();
 if(root)for(const item of b.files){const p=resolve(root,name,item.path);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,item.content);}
 }
});
