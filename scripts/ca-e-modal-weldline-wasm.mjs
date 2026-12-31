import assert from "node:assert/strict";
import fs from "node:fs";
import {resolve} from "node:path";
import init,{run_shell_modal_wasm,run_shell_traction_transient_wasm} from "../packages/solver-fea/src/wasm-shell-candidate/fea_kernel_rs.js";
const root=resolve(process.argv[2]),w=resolve(root,"weldline");
await init({module_or_path:fs.readFileSync("packages/solver-fea/src/wasm-shell-candidate/fea_kernel_rs_bg.wasm")});
const c=JSON.parse(fs.readFileSync(resolve(w,"config.json"))),m=JSON.parse(fs.readFileSync(resolve(w,"modal.json")));
const n=c.node_coords.length/3,locked=new Set(c.supports.map(s=>s.node_index));
const axial={...m,num_modes:3,supports:Array.from({length:n},(_,node_index)=>({node_index,fixed_dofs:[locked.has(node_index),true,true,true,true,true]})),max_iterations:160,rel_tol:1e-12};
for(const [name,cfg] of [["axial-modal",axial],["dry-modal",m]]){
 const h=run_shell_modal_wasm(cfg);try{const r=h.summary();assert(r.modes.length>0);fs.writeFileSync(resolve(w,name+".json"),JSON.stringify(r));console.log(name,r.modes.map(x=>[x.frequency_hz,x.residual_norm]),r.converged)}finally{h.free()}
}
const dynamic=run_shell_traction_transient_wasm(c);assert.equal(dynamic.points.length,(c.loads_6dof.length-1)*c.substeps+1);
fs.writeFileSync(resolve(w,"wasm-response.json"),JSON.stringify(dynamic));console.log("actual packaged WASM weld-line",dynamic.points.length,"max residual",Math.max(...dynamic.points.map(x=>x.relative_equation_residual)));
if(fs.existsSync(resolve(root,"actual-shell-config.json"))){
 const c=JSON.parse(fs.readFileSync(resolve(root,"actual-shell-config.json"))),source=JSON.parse(fs.readFileSync(resolve(root,"sampling.json")));
 const m={node_coords:c.node_coords,quad_conn:c.quad_conn,thickness_m:c.thickness_m,youngs_modulus_pa:c.youngs_modulus_pa,poissons_ratio:c.poissons_ratio,density_kg_m3:c.density_kg_m3,supports:c.supports,num_modes:6,max_iterations:120,rel_tol:1e-12};
 const h=run_shell_modal_wasm(m);try{const modes=h.summary();const frequencyCoverage={sourceNyquistHz:source.finestNyquistHz,firstDryModeHz:modes.modes[0].frequency_hz,firstDryModeWithinRetainedNyquist:modes.modes[0].frequency_hz<=source.finestNyquistHz,status:"HOLD_PHYSICAL_BANDWIDTH_AND_DAMPING"};
 fs.writeFileSync(resolve(root,"actual-dry-modal.json"),JSON.stringify({modes,frequencyCoverage}));console.log("Actual source dry modal",frequencyCoverage,modes.modes.map(x=>[x.frequency_hz,x.residual_norm]));
 }finally{h.free()}
 const response=run_shell_traction_transient_wasm(c);fs.writeFileSync(resolve(root,"actual-shell-response.json"),JSON.stringify(response));
 const comparisons=[];
 const normError=(a,b)=>{let n=0,d=0;for(let i=0;i<a.length;i++){n+=(a[i]-b[i])**2;d+=b[i]**2}return 100*Math.sqrt(n/Math.max(d,1e-60));};
 for(const stride of [2,4]){
  const coarse=run_shell_traction_transient_wasm({...c,loads_6dof:c.loads_6dof.filter((_,i)=>i%stride===0),dt_s:c.dt_s*stride,substeps:stride});assert.equal(coarse.points.length,response.points.length);
  for(let i=0;i<coarse.points.length;i++)assert(Math.abs(coarse.points[i].time_from_first_s-response.points[i].time_from_first_s)<1e-12);
  comparisons.push({stride,retainedSourceRateHz:1/(c.dt_s*stride),commonIntegrationDtS:c.dt_s,topSignedTensorRmsPct:normError(coarse.points.flatMap(p=>p.gauge_top_pa.flat()),response.points.flatMap(p=>p.gauge_top_pa.flat())),bottomSignedTensorRmsPct:normError(coarse.points.flatMap(p=>p.gauge_bottom_pa.flat()),response.points.flatMap(p=>p.gauge_bottom_pa.flat())),maxDisplacementRmsPct:normError(coarse.points.map(p=>p.max_displacement_m),response.points.map(p=>p.max_displacement_m))});
 }
 fs.writeFileSync(resolve(root,"actual-source-response-sampling.json"),JSON.stringify({status:"HOLD_PHYSICAL_BANDWIDTH_AND_DAMPING",comparisons},null,2));console.log("Source-only timestep response comparison",comparisons);
}
