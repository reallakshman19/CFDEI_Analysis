import init,{run_shell_modal_wasm} from "./wasm-shell-candidate/fea_kernel_rs.js";
self.onmessage=async e=>{try{await init();const h=run_shell_modal_wasm(e.data);try{self.postMessage({result:h.summary()})}finally{h.free()}}catch(error){self.postMessage({error:String(error)})}};
