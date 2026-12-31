import type {AdvancedWasmOp,AdvancedWorkerMessage} from "./multiPhysicsWorkerHost";
import {TeeSubmodelClient} from "./teeSubmodelClient";
import {PlasticityClient} from "./plasticityClient";
import {ContactMpcClient} from "./contactMpcClient";
import {AcousticNetworkClient} from "./acousticNetworkClient";
import {SurgeNetworkClient} from "./surgeNetworkClient";
const tee=new TeeSubmodelClient(),plastic=new PlasticityClient(),contact=new ContactMpcClient(),acoustic=new AcousticNetworkClient(),surge=new SurgeNetworkClient();
const execute:Record<AdvancedWasmOp,(p:unknown)=>Promise<unknown>>={
 teeStatic:(p:unknown)=>tee.solveStaticSubmodel(p as Parameters<typeof tee.solveStaticSubmodel>[0]),
 teeModal:(p:unknown)=>tee.solveModalBand(p as Parameters<typeof tee.solveModalBand>[0]),
 teePsd:(p:unknown)=>tee.solveTeeAiv3dPsd(p as Parameters<typeof tee.solveTeeAiv3dPsd>[0]),
 plasticCylinder:(p:unknown)=>plastic.solveThickCylinderLimitLoad(p as Parameters<typeof plastic.solveThickCylinderLimitLoad>[0]),
 plasticMesh:(p:unknown)=>plastic.solveMeshPlasticity(p as Parameters<typeof plastic.solveMeshPlasticity>[0]),
 flange:(p:unknown)=>contact.solveBoltedFlangeSubmodel(p as Parameters<typeof contact.solveBoltedFlangeSubmodel>[0]),
 shoe:(p:unknown)=>contact.solvePipeShoeSubmodel(p as Parameters<typeof contact.solvePipeShoeSubmodel>[0]),
 acoustic:(p:unknown)=>acoustic.solveNetworkWasm(p as Parameters<typeof acoustic.solveNetworkWasm>[0]),
 speedSweep:(p:unknown)=>acoustic.solveApi618SpeedSweepWasm(p as Parameters<typeof acoustic.solveApi618SpeedSweepWasm>[0]),
 surge:(p:unknown)=>surge.solveSurgeNetworkWasm(p as Parameters<typeof surge.solveSurgeNetworkWasm>[0]),
};
const scope=self as unknown as {onmessage:((e:MessageEvent<{op:AdvancedWasmOp;payload:unknown}>)=>void)|null;postMessage:(message:AdvancedWorkerMessage)=>void};
scope.onmessage=e=>{const {op,payload}=e.data;void Promise.resolve().then(()=>{
 if(!Object.hasOwn(execute,op))throw Error("Unsupported advanced WASM operation.");return execute[op](payload);
}).then(result=>scope.postMessage({result}),err=>scope.postMessage({error:err instanceof Error?err.message:String(err)}));};
