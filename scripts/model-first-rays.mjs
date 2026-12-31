// Run via vite-node. Paired CPU timing isolates exact ray intersection
// from browser GPU latency and the separate tree-selection measurement.
import {spanBatch,pickInstance} from "../packages/viewport-gpu/src/installedGraphic";
import {InstancedMesh,Color,Raycaster,Vector3} from "three";
import assert from "node:assert/strict";
for(const count of [1000,10000]){
 const batch=spanBatch(count),color=new Color(0x334455);
 for(let j=0;j<count;j++){
   const x=j%100,z=Math.floor(j/100);
   batch.add([x,0,z],[x+.9,0,z],.075,"line"+j,color);
 }
 batch.finish();batch.mesh.updateMatrixWorld();
 const raw=[],indexed=[];
 function shot(j,fast){
   const id=(239*j)%count;
   const ray=new Raycaster(new Vector3(id%100+.45,2,Math.floor(id/100)),new Vector3(0,-1,0));
   const hits=[];
   const t=performance.now();
   (fast?batch.mesh.raycast:InstancedMesh.prototype.raycast).call(batch.mesh,ray,hits);
   hits.sort((a,b)=>a.distance-b.distance);
   const elapsed=performance.now()-t;
   assert.equal(pickInstance(hits[0]).id,"line"+id);
   return elapsed;
 }
 const start=shot(0,true);
 for(let i=0;i<220;i++){
   for(const fast of i%2?[true,false]:[false,true]){
     const ms=shot(i,fast);
     if(i>=20)(fast?indexed:raw).push(ms);
   }
 }
 const p95=v=>v.slice().sort((a,b)=>a-b)[Math.ceil(.95*v.length)-1];
 console.log(JSON.stringify({count,firstMs:start,originalP95:p95(raw),indexedP95:p95(indexed),raw,indexed}));
}
