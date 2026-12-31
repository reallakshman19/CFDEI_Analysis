import {indexSpanRays} from "./spanRaycast";
import * as T from "three";
import type {InstalledBody,Vec3 as V} from "@g3d/core-contracts";
export interface PipingPickHit {
  kind: "segment" | "node";
  id: string;
}

const vec=(v:V)=>new T.Vector3(...v);
const up=new T.Vector3(0,1,0);
function pose(a:T.Vector3,b:T.Vector3,r=1){
  const axis=b.clone().sub(a),len=axis.length();
  return new T.Matrix4().compose(a.clone().lerp(b,.5),new T.Quaternion().setFromUnitVectors(up,axis.normalize()),new T.Vector3(r,len,r));
}

export function installedGraphic(f:InstalledBody,picks:T.Object3D[]){
  const group=new T.Group();
  const paint=(geo:T.BufferGeometry,color:number)=>{
    const m=new T.Mesh(geo,new T.MeshStandardMaterial({color,metalness:.28,roughness:.45,side:T.DoubleSide}));
    m.userData.pipingPick={kind:"node",id:f.node};
    group.add(m);picks.push(m);
    return m;
  };
  const tube=(a:T.Vector3,b:T.Vector3,r:number,color:number)=>{
    const m=paint(new T.CylinderGeometry(1,1,1,32),color);
    m.applyMatrix4(pose(a,b,r));return m;
  };
  const [p,q,t]=f.ports,A=vec(p.point),B=vec(q.point),o=vec(f.center);
  const axis=vec(q.outward),r=p.odMm/2000,body=f.bodyOdMm!/2000;
  if(f.kind==="tee"){
    tube(A,B,r,0x93c5fd);tube(o,vec(t.point),t.odMm/2000,0x93c5fd);
  }else if(f.kind==="elbow"){
    const normal=vec(f.normal!),radius=A.clone().sub(o);
    class Centerline extends T.Curve<T.Vector3>{
      constructor(){super();}
      getPoint(u:number){return radius.clone().applyAxisAngle(normal,u*f.sweep!).add(o);}
    }
    paint(new T.TubeGeometry(new Centerline(),32,r,24,false),0x71cee4);
  }else if(f.kind==="reducer"){
    const delta=B.clone().sub(A),len=delta.dot(axis),off=delta.clone().addScaledVector(axis,-len);
    const geo=new T.CylinderGeometry(q.odMm/2000,r,len,40,1,false);
    geo.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,axis));
    const pos=geo.attributes.position;
    for(let i=0;i<pos.count;i++){
      const v=new T.Vector3().fromBufferAttribute(pos,i);
      if(v.dot(axis)>0)v.add(off);
      pos.setXYZ(i,v.x,v.y,v.z);
    }
    geo.computeVertexNormals();
    paint(geo,0xf7bc6a).position.copy(A).addScaledVector(axis,len/2);
  }else if(f.kind==="flange"){
    tube(A,B,body,0xb7c7da);
  }else{
    tube(A,B,r,0x16b3ad);
    const bulb=paint(new T.SphereGeometry(1,32,18),0x2dd4bf);
    bulb.position.copy(o);bulb.scale.set(body,Math.min(body,A.distanceTo(B)/2),body);
    bulb.quaternion.setFromUnitVectors(up,axis);
    const stem=Math.abs(axis.y)<.96?up.clone():new T.Vector3(0,0,1);
    stem.addScaledVector(axis,-stem.dot(axis)).normalize();
    const end=o.clone().addScaledVector(stem,body*1.9);
    tube(o,end,body*.11,0x9cb3c4);
    const wheel=paint(new T.TorusGeometry(body*.75,body*.07,10,36),0xffad47);
    wheel.position.copy(end);wheel.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),stem);
  }
  for(const face of f.ports){
    const collar=paint(new T.TorusGeometry(face.odMm/2000,.002,6,28),0xf1f5f9);
    collar.position.copy(vec(face.point));
    collar.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),vec(face.outward));
  }
  return group;
}

type Run={a:V;b:V;r:number;color:T.Color};
function extendsRun(last:Run,a:V,b:V,r:number,color:T.Color){
  if(last.r!==r||!last.color.equals(color)||last.b.some((x,i)=>x!==a[i]))return false;
  const u=vec(a).sub(vec(last.a)),v=vec(b).sub(vec(a));
  return u.dot(v)>0&&u.cross(v).lengthSq()===0;
}
export function spanBatch(count:number,coalesce=false){
  const shaded=new T.MeshStandardMaterial({roughness:.5});
  const mesh=new T.InstancedMesh<T.CylinderGeometry,T.Material>(new T.CylinderGeometry(1,1,1,10,1,true),shaded,count);
  // In the quarter-resolution orbit preview retain span colors and geometry
  // while skipping physically based lighting. Picking uses the original IDs.
  let preview:T.MeshBasicMaterial|undefined;
  function flat(on:boolean){
    if(on){
      preview??=new T.MeshBasicMaterial();
      mesh.material=preview;
    }else{
      mesh.material=shaded;preview?.dispose();preview=undefined;
    }
  }
  const ids:string[]=[];
  mesh.userData.spanIds=ids;mesh.count=0;
  const positions:number[]=[],colors:number[]=[],runs:Run[]=[];
  const lines=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({vertexColors:true}));
  function put(a:V,b:V,r:number,color:T.Color){
    positions.push(...a,...b);colors.push(...color.toArray(),...color.toArray());
    mesh.setMatrixAt(mesh.count,pose(vec(a),vec(b),r));mesh.setColorAt(mesh.count++,color);
  }
  return {mesh,lines,flat,finish(){
    for(const row of runs)put(row.a,row.b,row.r,row.color);
    if(!coalesce&&mesh.count)indexSpanRays(mesh);
    lines.geometry.setAttribute("position",new T.Float32BufferAttribute(positions,3));
    lines.geometry.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  },add(a:V,b:V,r:number,id:string,color:T.Color){
    if(!coalesce){put(a,b,r,color);ids.push(id);return;}
    // Display only. Original cylinders remain the ray targets for every span ID.
    const last=runs.at(-1);
    if(last&&extendsRun(last,a,b,r,color))last.b=b;
    else runs.push({a,b,r,color});
  }};
}
export function pickInstance(hit:T.Intersection):PipingPickHit|undefined{
  const tag=hit.object.userData;
  return tag.spanIds&&hit.instanceId!==undefined?{kind:"segment",id:tag.spanIds[hit.instanceId]}:tag.pipingPick;
}
