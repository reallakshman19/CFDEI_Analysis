import {it,expect} from "vitest";
import {mkdirSync,writeFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
it("isolates pipe length at fixed axial spacing and exports actual vertical-chord monitors",()=>{
 const root=process.env.CA_G_SLUG_LENGTH_OUTPUT;
 for(const length of [8,16] as const){
  const g={lengthM:length,diameterM:.078,axialCells:length*15,sectionCells:4,radialCells:3,superficialLiquidMs:.611,superficialGasMs:4.64,gasDensityKgM3:1.18,gasNuM2s:1.83e-5/1.18,surfaceTensionNm:.037,durationS:12,maxDtS:.002,perturbationMs:0};
  const spec:OpenFoamCaseSpec={caseName:"slug_length"+length,domainMode:"stratified_slug_control",solver:"interFoam",turbulence:"kOmegaSST",inletVelocityMs:[5.251,0,0],fluidDensityKgM3:997.1,kinematicViscosityM2s:.00098/997.1,stratifiedSlugControl:g};
  const b=generateOpenFoamCaseBundle(spec),ref=JSON.parse(b.files.find(f=>f.path==="slugGenerationReference.json")!.content);
  const N=32,stations=ref.stationsM as number[],points=stations.flatMap(x=>Array.from({length:N},(_,k)=>[x,g.diameterM*((k+.5)/N-.5),0]));
  const probe="virtualChord { type probes; libs (sampling); fields (alpha.water); interpolationScheme cellPoint; fixedLocations true; includeOutOfBounds true; writeControl timeStep; writeInterval 1; probeLocations ("+points.map(p=>"("+p.join(" ")+")").join(" ")+"); }";
  const ctrl=b.files.find(f=>f.path==="system/controlDict")!;const old=ctrl.content;const last=old.lastIndexOf("}");expect(last).toBeGreaterThan(0);ctrl.content=old.slice(0,last)+probe+"\n"+old.slice(last);
  ref.virtualProbeLayout={kind:"MIDPOINT_VERTICAL_CHORD_SURROGATE_NOT_CALIBRATED_TWIN_WIRE",pointsPerStation:N,points,stationsM:stations,comparisonSampleHz:500,commonObservationStartS:Math.max(2,16/5.251),thresholds:[.8,.85,.9],note:"Identical 12s, fixed 0.0667m axial spacing and inlet velocities; source 37m/300s and inlet plate remain absent."};
  b.files.find(f=>f.path==="slugGenerationReference.json")!.content=JSON.stringify(ref,null,2);
  expect(g.lengthM/g.axialCells).toBeCloseTo(8/120);expect(stations.includes(2.86)&&stations.includes(3.56)&&stations.includes(5.01)).toBe(true);expect(points.length).toBe(N*stations.length);
  expect(ref.initialization).toBe("FLAT_LAYER_NO_PLUG");expect(ctrl.content).toContain("type probes");
  if(root)for(const f of b.files){const path=resolve(root,b.caseName,f.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,f.content);}
 }
});
