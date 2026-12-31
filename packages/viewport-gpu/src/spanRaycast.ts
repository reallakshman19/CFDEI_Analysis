import * as T from "three";

type Entry={id:number;bounds:T.Box3;center:T.Vector3};
type Tree={bounds:T.Box3;leaf:Entry[]}|{bounds:T.Box3;left:Tree;right:Tree};
function build(entries:Entry[]):Tree{
 const bounds=new T.Box3();
 for(const e of entries)bounds.union(e.bounds);
 if(entries.length<=8)return {bounds,leaf:entries};
 const d=bounds.getSize(new T.Vector3());
 const axis=d.x>=d.y&&d.x>=d.z?"x":d.y>=d.z?"y":"z";
 entries.sort((a,b)=>a.center[axis]-b.center[axis]);
 const mid=entries.length>>1;
 return {bounds,left:build(entries.slice(0,mid)),right:build(entries.slice(mid))};
}

// Only immutable completed cylinder batches are indexed. Build lazily,
// in batch-local coordinates, from the actual Float32 instance matrices.
// A changed set of matrices or instance count invalidates the hierarchy.
export function indexSpanRays(mesh:T.InstancedMesh<T.CylinderGeometry,T.Material>){
 const matrix=new T.Matrix4(),local=new T.Ray(),probe=new T.Mesh(mesh.geometry,mesh.material);
 let tree:Tree|undefined,count=0,version=-1;
 mesh.raycast=(caster,hits)=>{
   if(!mesh.count)return;
   if(!tree||count!==mesh.count||version!==mesh.instanceMatrix.version){
     count=mesh.count;version=mesh.instanceMatrix.version;
     mesh.geometry.computeBoundingBox();
     tree=build(Array.from({length:count},(_,id)=>{
       mesh.getMatrixAt(id,matrix);
       const bounds=mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
       return {id,bounds,center:bounds.getCenter(new T.Vector3())};
     }));
   }
   local.copy(caster.ray).applyMatrix4(matrix.copy(mesh.matrixWorld).invert());
   const candidates:number[]=[];
   function visit(node:Tree){
     if(!local.intersectsBox(node.bounds))return;
     if("leaf" in node){
       for(const e of node.leaf)if(local.intersectsBox(e.bounds))candidates.push(e.id);
     }else{visit(node.left);visit(node.right);}
   }
   visit(tree);
   // Retain the original order for equal-distance hits at shared ends.
   probe.material=mesh.material;
   for(const i of candidates.sort((a,b)=>a-b)){
     mesh.getMatrixAt(i,matrix);
     probe.matrixWorld.multiplyMatrices(mesh.matrixWorld,matrix);
     const offset=hits.length;
     probe.raycast(caster,hits);
     for(let j=offset;j<hits.length;j++){
       hits[j].instanceId=i;hits[j].object=mesh;
     }
   }
 };
}
