import assert from "node:assert/strict";
import fs from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const root=resolve(process.argv[2]),runtime=resolve(process.argv[3]);
const wasm=await import(pathToFileURL(resolve(runtime,"fea_kernel_rs.js")));
await wasm.default({module_or_path:fs.readFileSync(resolve(runtime,"fea_kernel_rs_bg.wasm"))});
const c=JSON.parse(fs.readFileSync(resolve(root,"actual-venturi-shell-config.json"),"utf8"));
const summaries=[];
const calc=(substeps)=>{
 const r=wasm.run_shell_traction_transient_wasm({...c,substeps});
 assert.equal(r.points.length,(c.loads_6dof.length-1)*substeps+1);
 assert(r.points.every(x=>Number.isFinite(x.max_displacement_m)&&x.relative_equation_residual<1e-6));
 fs.writeFileSync(resolve(root,`actual-venturi-shell-response-${substeps}.json`),JSON.stringify(r));return r;
};
const a=calc(1),b=calc(2),c4=calc(4),c8=calc(8);
for(const [lo,hi,tag] of [[a,b,"1→2"],[b,c4,"2→4"],[c4,c8,"4→8"]]){
 for(const f of ["gauge_top_pa","gauge_bottom_pa","gauge_u_m"]){
  let num=0,den=0;for(let i=0;i<lo.points.length;i++){
   const x=lo.points[i][f].flat(),y=hi.points[i*2][f].flat();
   for(let j=0;j<x.length;j++){num+=(x[j]-y[j])**2;den+=y[j]**2;}
  }summaries.push({tag,field:f,signedRmsPct:100*Math.sqrt(num/Math.max(den,1e-30))});
 }
}
fs.writeFileSync(resolve(root,"actual-venturi-shell-refinement.json"),JSON.stringify({status:"HOLD_MULTIPHASE_PHYSICAL_SOURCE_AND_STRUCTURAL_FATIGUE",timeRefinement:summaries,maxResidual:Math.max(...c8.points.map(p=>p.relative_equation_residual)),finalIntegrationControl:summaries.filter(r=>r.tag==="4→8").every(r=>r.signedRmsPct<=5)?"WITHIN_5_PERCENT_NUMERICAL_TIME_REFINEMENT":"HOLD_TIME_INTEGRATION"},null,2));console.log(summaries);
