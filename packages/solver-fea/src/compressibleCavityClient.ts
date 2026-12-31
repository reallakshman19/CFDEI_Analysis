import type {CompressibleCavityControlSpec,CompressibleCavityControlReceipt} from "@g3d/core-contracts";
import {solveCompressibleCavityControl} from "./compressibleCavityFvm";
export async function runCompressibleCavityControl(s:CompressibleCavityControlSpec):Promise<CompressibleCavityControlReceipt>{
 if(typeof Worker==="undefined")return solveCompressibleCavityControl(s);
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL("./compressibleCavityWorker.ts",import.meta.url),{type:"module"});
  const timer=setTimeout(()=>{worker.terminate();reject(Error("Compressible cavity worker exceeded 120-second budget."));},120000);
  const finish=()=>{clearTimeout(timer);worker.terminate();};
  worker.onmessage=(e:MessageEvent<{result?:CompressibleCavityControlReceipt;error?:string}>)=>{
   finish();if(e.data.result)resolve(e.data.result);else reject(Error(e.data.error??"No result from cavity worker"));
  };
  worker.onerror=e=>{finish();reject(Error(e.message));};
  worker.postMessage(s);
 });
}
