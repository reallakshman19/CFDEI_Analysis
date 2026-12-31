import {expect,it} from "vitest";
import {Color,InstancedMesh,Matrix4,Raycaster,Vector3} from "three";
import {pickInstance,spanBatch} from "../../../packages/viewport-gpu/src/installedGraphic";
import {emptyNetwork,changeKind} from "../src/ui/piping/modelCommands";
import {routeSheet} from "../src/ui/piping/RouteSheet";
import type {PipingNetworkSpec} from "@g3d/core-contracts";

const rows=[{nps:"10",odMm:273.1,wallsMm:{"40":9.27}},{nps:"4",odMm:114.3,wallsMm:{"40":6.02}}];
const process={fluidPhase:"gas" as const,operatingPressurePa:1e6,fluidDensityKgM3:18,
 fluidVelocityMs:24,speedOfSoundMs:420,supportClass:"medium" as const};
function schedule(text:string,net:PipingNetworkSpec=emptyNetwork()){
 return routeSheet({net,rows,process},text);
}
it("routes a signed branch from the chosen host with a real section and no partial mutation",()=>{
 const start=emptyNetwork(),net=changeKind(start,start.nodes[0].id,"anchor");
 const {draft}=schedule("Origin,X,2,10/40,tee\nN-2,X,1,10/40,guide\nN-2\tz\t-1.25\t4/40\tdead_leg",net);
 expect(net.nodes).toHaveLength(1);
 expect(draft.nodes[3].positionM).toEqual([2,0,-1.25]);
 expect(draft.nodes[3].deadLeg?.lengthM).toBe(1.25);
 expect(draft.segments[2].startNodeId).toEqual(draft.nodes[1].id);
 expect(draft.segments[2].wallThicknessMm).toBe(6.02);
 expect(draft.nodes[0].supports?.[0].family).toBe("ANCHOR");
 expect(draft.nodes[2].supports?.[0].family).toBe("GUIDE");
 expect(draft.segments[2].operatingPressurePa).toBe(1e6);
 expect(draft.lineClass?.nps).toBe("10");
});
it.each(["bad,Y,2,4/40,free","N-2,Q,2,4/40,free","N-2,Y,NaN,4/40,free",
 "N-2,Y,2,4/99,free","N-2,Y,2,4/40,bad","N-2,X,-1,4/40,free"])("reports bad route row %s",row=>{
 const net=emptyNetwork();
 expect(()=>schedule("Origin,X,1,4/40,tee\n"+row,net)).toThrow(/Row 2/);
 expect(net.segments).toHaveLength(0);
});
it("returns the same physical hits as the original raycaster, including a transformed batch and a miss",()=>{
 const b=spanBatch(10000),c=new Color(0x1891af);
 for(let i=0;i<10000;i++){
   const x=i%100,y=Math.floor(i/100);
   b.add([x,y,0],[x+.65,y+.2,0],.08,"p"+i,c);
 }
 b.finish();
 b.mesh.rotation.y=.39;b.mesh.position.set(4,-5,1);b.mesh.scale.set(1.2,1.1,.9);b.mesh.updateMatrixWorld();
 const compare=(x:number,y:number,near=0)=>{
   const ray=new Raycaster(new Vector3(x,y,5).applyMatrix4(b.mesh.matrixWorld),
     new Vector3(0,0,-1).transformDirection(b.mesh.matrixWorld),near,30);
   const original:ReturnType<typeof ray.intersectObject>=[];
   InstancedMesh.prototype.raycast.call(b.mesh,ray,original);
   const indexed=ray.intersectObject(b.mesh);
   expect(indexed.map(h=>[h.instanceId,h.distance])).toEqual(original.sort((a,b)=>a.distance-b.distance).map(h=>[h.instanceId,h.distance]));
   return indexed.length?pickInstance(indexed[0])?.id:undefined;
 };
 for(let i=0;i<100;i++){
   const id=(i*239)%10000;
   expect(compare(id%100+.325,Math.floor(id/100)+.1)).toBe("p"+id);
 }
 expect(compare(-10,-10)).toBeUndefined();
 expect(compare(.325,.1,8)).toBeUndefined();
 const m=new Matrix4();b.mesh.getMatrixAt(0,m);m.setPosition(-2,-2,0);
 b.mesh.setMatrixAt(0,m);b.mesh.instanceMatrix.needsUpdate=true;b.mesh.computeBoundingSphere();
 expect(compare(-2,-2)).toBe("p0");
});
