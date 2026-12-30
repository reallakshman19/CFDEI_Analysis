import init,{run_shell_static_wasm} from "./wasm-shell-candidate/fea_kernel_rs.js";
// Explicit opt-in candidate; legacy default runtime remains unchanged.
self.onmessage=async e=>{try{await init();self.postMessage({result:run_shell_static_wasm(e.data)});}catch(error){self.postMessage({error:String(error)});}};
