import init,{run_shell_static_wasm} from "./wasm-shell-candidate/fea_kernel_rs.js";
// Explicit opt-in candidate. Progressive structural refinement uses one isolated
// heap and records actual convergence; never affect other project solver workers.
self.onmessage=async e=>{
 try{
  const runtime=await init(),configs=e.data;if(!Array.isArray(configs)||configs.length<1||configs.length>3)throw Error("Invalid refinement sequence.");
  const convergence=[];let result;
  for(let level=0;level<configs.length;level++){
   result=run_shell_static_wasm(configs[level]);
   convergence.push({level,nodes:configs[level].node_coords.length/3,maxDisplacementM:result.max_disp_m,maxSurfaceVmPa:result.max_von_mises_pa,wasmMemoryBytes:runtime.memory.buffer.byteLength});
  }
  self.postMessage({result,convergence});
 }catch(error){self.postMessage({error:String(error)});}
};
