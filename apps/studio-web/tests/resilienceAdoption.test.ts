import {describe,it,expect,vi} from "vitest";
import * as THREE from "three";
import {WebglContextGuard} from "../../../packages/viewport-gpu/src/webglContextGuard";
import {estimateTetSolidSolveBytes,estimateAcousticNetworkBytes,assertWasmHeapSafe} from "../../../packages/solver-fea/src/wasmMemoryGuard";
describe("P5 guarded adoption",()=>{
 it("marks resources for redraw and handles context lifecycle without changing document",()=>{
  const canvas=new EventTarget() as unknown as HTMLCanvasElement,scene=new THREE.Scene();
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());scene.add(mesh);
  const lost=vi.fn(),restored=vi.fn(),guard=new WebglContextGuard(canvas,null,scene,{onLost:lost,onRestored:restored});
  const event=new Event("webglcontextlost",{cancelable:true});canvas.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);expect(guard.isContextLost).toBe(true);
  const v=(mesh.geometry.attributes.position as THREE.BufferAttribute).version;canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(guard.isContextLost).toBe(false);expect((mesh.geometry.attributes.position as THREE.BufferAttribute).version).toBeGreaterThan(v);expect(restored).toHaveBeenCalledOnce();
  guard.dispose();canvas.dispatchEvent(new Event("webglcontextlost"));expect(lost).toHaveBeenCalledOnce();
 });
 it("fails closed for extreme and invalid resource estimates",()=>{
  expect(assertWasmHeapSafe(estimateTetSolidSolveBytes(100,20,"tet10","j2_plasticity",500e6)).safe).toBe(true);
  expect(()=>assertWasmHeapSafe(estimateTetSolidSolveBytes(1000000,200000,"tet10","j2_plasticity",500e6))).toThrow(/Heap Guardrail/);
  expect(()=>assertWasmHeapSafe(estimateAcousticNetworkBytes(NaN,10))).toThrow(/Heap Guardrail/);
 });
});
import {createDefaultDocument} from "@g3d/core-contracts";
import {blankStudy,prepareProjectSave,parseAndMigrateProjectJson} from "../src/ui/projectFileActions";
it("preserves exact saved study and rejects unknown schema rather than silently repairing geometry",()=>{
 const doc=createDefaultDocument("Recovery"),study={...blankStudy(),id:"my-study",cachedResultAssetHash:"stale"};
 const saved=prepareProjectSave(doc,study);
 const reopened=parseAndMigrateProjectJson(JSON.stringify(saved));
 expect(reopened.study.id).toBe("my-study");expect(reopened.study).not.toHaveProperty("cachedResultAssetHash");
 expect(parseAndMigrateProjectJson(JSON.stringify({...saved,schemaVersion:1})).doc.schemaVersion).toBe("1.0.0");
 expect(()=>parseAndMigrateProjectJson(JSON.stringify({...saved,schemaVersion:"1.1.0"}))).toThrow(/Unsupported|unsupported/);
 expect(()=>parseAndMigrateProjectJson(JSON.stringify({...saved,rootNodeIds:["missing"]}))).toThrow(/orphaned/);
});
import {AdvancedWorkerHost,type AdvancedWorkerLike} from "../../../packages/solver-fea/src/multiPhysicsWorkerHost";
it("cancels off-thread jobs by terminating only that worker, ignores obsolete responses, retries",async()=>{
 const workers:AdvancedWorkerLike[]=[];
 const host=new AdvancedWorkerHost(()=>{const w:AdvancedWorkerLike={onmessage:null,onerror:null,postMessage:vi.fn(),terminate:vi.fn()};workers.push(w);return w;});
 const first=host.invoke("teeStatic",{});expect(host.cancel()).toBe(true);await expect(first).rejects.toThrow(/cancelled/);
 const next=host.invoke("teeStatic",{nodeCoords:new Float64Array([1,2])});
 workers[0].onmessage?.({data:{result:"obsolete"}} as MessageEvent);workers[1].onmessage?.({data:{result:"new"}} as MessageEvent);
 expect(await next).toBe("new");expect(workers[0].terminate).toHaveBeenCalledOnce();expect(workers[1].terminate).toHaveBeenCalledOnce();
});
