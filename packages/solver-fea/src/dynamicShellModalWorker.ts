import * as runtime from "./wasm-shell-candidate/fea_kernel_rs.js";
type Handle={summary:()=>unknown;take_mode_shapes?:()=>Float32Array;free:()=>void};
self.onmessage=async e=>{try{
 await runtime.default();const candidate=runtime as unknown as {run_pipe_beam_modal_stable_wasm?:(c:unknown)=>unknown;run_shell_modal_objective_wasm?:(c:unknown)=>Handle};
 if(e.data.wetBeamConfig){const f=e.data.candidate?candidate.run_pipe_beam_modal_stable_wasm:runtime.run_pipe_beam_modal_wasm;if(!f)throw Error("Fresh exact stable beam candidate required");self.postMessage({result:f(e.data.wetBeamConfig)});return}
 const f=e.data.candidate?candidate.run_shell_modal_objective_wasm:runtime.run_shell_modal_wasm;if(!f)throw Error("Fresh exact objective shell candidate required");const h=f(e.data.wetShellConfig??e.data);try{const summary=h.summary();if(e.data.candidate&&e.data.wetShellConfig){if(!h.take_mode_shapes)throw Error("Objective shell shapes unavailable");self.postMessage({result:{...(summary as object),modeShapes:h.take_mode_shapes()}});}else self.postMessage({result:summary})}finally{h.free()}
}catch(error){self.postMessage({error:String(error)})}};
