/** Isolated per-client cancellable worker. Existing numerical clients execute unchanged in the worker. */
export type AdvancedWasmOp="teeStatic"|"teeModal"|"teePsd"|"plasticCylinder"|"plasticMesh"|"flange"|"shoe"|"acoustic"|"speedSweep"|"surge";
export type AdvancedWorkerMessage={result:unknown}|{error:string};
export interface AdvancedWorkerLike {
 onmessage:((e:MessageEvent<AdvancedWorkerMessage>)=>void)|null;
 onerror:((e:ErrorEvent)=>void)|null;
 postMessage(data:{op:AdvancedWasmOp;payload:unknown}):void;
 terminate():void;
}
export class AdvancedWorkerHost {
 private job:{worker:AdvancedWorkerLike;reject:(e:Error)=>void}|null=null;
 constructor(private factory:()=>AdvancedWorkerLike=()=>new Worker(new URL("./multiPhysicsWorker.ts",import.meta.url),{type:"module"}) as unknown as AdvancedWorkerLike){}
 invoke<T>(op:AdvancedWasmOp,payload:unknown):Promise<T>{
  this.cancel();
  const worker=this.factory();
  return new Promise<T>((resolve,reject)=>{
   this.job={worker,reject};
   const finish=()=>{this.job=null;worker.terminate();};
   worker.onmessage=e=>{if(this.job?.worker!==worker)return;finish();if("error" in e.data)reject(Error(e.data.error));else resolve(e.data.result as T);};
   worker.onerror=e=>{if(this.job?.worker!==worker)return;finish();reject(Error(e.message||"Advanced WASM worker failed."));};
   try{worker.postMessage({op,payload});}catch(e){finish();reject(e instanceof Error?e:Error(String(e)));}
  });
 }
 cancel():boolean{const j=this.job;if(!j)return false;this.job=null;j.worker.terminate();j.reject(Error("WASM solve cancelled by user."));return true;}
}
const hosts=new WeakMap<object,AdvancedWorkerHost>();
export function advancedWorkerAvailable():boolean{return typeof window!=="undefined"&&typeof Worker!=="undefined";}
export function invokeAdvancedWasm<T>(owner:object,op:AdvancedWasmOp,payload:unknown):Promise<T>{
 const host=hosts.get(owner)??new AdvancedWorkerHost();hosts.set(owner,host);return host.invoke<T>(op,payload);
}
export function cancelAdvancedWasm(owner:object):boolean{return hosts.get(owner)?.cancel()??false;}
