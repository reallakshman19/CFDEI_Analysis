import type {OpenFoamCaseSpec} from "@g3d/core-contracts";

/** A linear flow startup with both phases initially at rest. Preserve the
 * reviewed plateau velocities in the generated deck and hold to end time. */
export function rampFields(files:{path:string;content:string}[],s:OpenFoamCaseSpec){
 const end=(s.stratifiedSlugControl??s.cavitationVenturi)?.durationS;
 const t=s.inletRampS;
 if(!t)return;
 if(!end||!(t>0&&t<end))throw Error("Choose a positive ramp shorter than the run.");
 const file=(path:string)=>{
   const f=files.find(f=>f.path===path);
   if(!f)throw Error("Missing inlet field "+path);
   return f;
 };
 const U=file("0/U");
 let count=0;
 U.content=U.content.replace(/internalField\s+uniform\s*\([^)]+\)/,"internalField uniform (0 0 0)")
   .replace(/\b(inlet|inletWater|inletAir)\s*\{\s*type fixedValue;\s*value uniform (\([^)]+\));\s*\}/g,
     (_,port:string,speed:string)=>{
       count++;
       return port+" { type uniformFixedValue; uniformValue table ((0 (0 0 0)) ("+t+" "+speed+") ("+end+" "+speed+")); value uniform (0 0 0); }";
     });
 if(count!==(s.stratifiedSlugControl?2:1))throw Error("Check inlet condition before adding a ramp.");
 if(s.stratifiedSlugControl){
   const seed=file("system/setFieldsDict");
   seed.content=seed.content.replace(/volVectorFieldValue U\s*\([^)]+\)/g,"volVectorFieldValue U (0 0 0)");
 }
}
