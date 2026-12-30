import init,* as candidate from "./wasm-shell-candidate/fea_kernel_rs.js";
self.onmessage=async e=>{try{await init();
 // Exact-source candidate is rebuilt by hosted CI. Older checked-in runtime must never silently substitute.
 const run=(candidate as unknown as {run_shell_traction_transient_wasm?:(x:unknown)=>unknown}).run_shell_traction_transient_wasm;
 if(!run)throw Error("Transient runtime not built for this preview; explicit candidate unavailable.");
 self.postMessage({result:run(e.data)});
 }catch(error){self.postMessage({error:String(error)});}};
