import init,{run_shell_harmonic_pressure_candidate_wasm} from "./wasm-shell-candidate/fea_kernel_rs.js";
// Single-purpose opt-in worker; legacy WASM module and default solver are untouched.
self.onmessage=async e=>{
 try{await init();const result=run_shell_harmonic_pressure_candidate_wasm(e.data);self.postMessage({result});}
 catch(error){self.postMessage({error:String(error)});}
};
