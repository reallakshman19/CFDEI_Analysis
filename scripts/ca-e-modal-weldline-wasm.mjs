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
