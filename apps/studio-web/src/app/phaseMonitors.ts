import {rampFields} from "./inletRamp";
import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
import {generateOpenFoamCaseBundle} from "@g3d/exporter-cfd";

// Monitor the exported solution without changing the momentum or phase equations.
export function monitored(spec:OpenFoamCaseSpec){
 const bundle=generateOpenFoamCaseBundle(spec);
 rampFields(bundle.files,spec);
 const control=bundle.files.find(f=>f.path==="system/controlDict");
 if(!control||!(/functions\s*\{/.test(control.content)))throw Error("Missing function dictionary.");
 const opts='libs ("libfieldFunctionObjects.so"); writeFields false; log false; executeControl timeStep; writeControl timeStep; writeInterval 1; writePrecision 14;';
 const names=spec.stratifiedSlugControl?["inletAir","inletWater","outlet"]:["inlet","outlet"];
 const blocks=["inventory {type volFieldValue; regionType all; operation volIntegrate; fields (alpha.water); "+opts+"}"];
 spec.pressurePlanesM?.forEach((x,i)=>{
   if(!Number.isFinite(x))throw Error("Invalid pressure station");
   blocks.push("cross_"+i+" {type surfaceFieldValue; "+opts+
     " regionType sampledSurface; name section_"+i+"; operation areaAverage; fields (p_rgh);"+
     " sampledSurfaceDict {type cuttingPlane; planeType pointAndNormal; pointAndNormalDict {point ("+x+" 0 0); normal (1 0 0);} interpolate true;}}");
 });
 for(const name of names){
   const patch=" {type surfaceFieldValue; regionType patch; name "+name+"; "+opts;
   // Request the native mass flux if registered. Keep the volume monitor independent.
   if(spec.pressurePlanesM)blocks.push("transport_"+name+patch+" operation sum; fields (phi rhoPhi);}");
   blocks.push("flow_"+name+patch+" operation sum; fields (phi);}",
     "water_"+name+patch+" operation weightedSum; weightField phi; fields (alpha.water);}",
     "pressure_"+name+patch+" operation areaAverage; fields (p_rgh);}");
 }
 control.content=control.content.replace(/functions\s*\{/,"functions {\n"+blocks.join("\n")+"\n");
 return bundle;
}
