import {indexSpanRays} from "./spanRaycast";
import * as T from "three";
import type {InstalledBody,LofBand,PipingNodeSpec,Vec3 as V} from "@g3d/core-contracts";
import { compileComponentGraphicIR } from "./pipingComponentProtocol";
import { scale } from "./pipingGraphicMath";
import { buildThreeGroupFromGraphicIR } from "./pipingThreeRenderer";
export interface PipingPickHit {
  kind: "segment" | "node";
  id: string;
}

const BAND_VALVE_HEX: Record<LofBand, number> = { low: 0x16b3ad, medium: 0xf59e0b, high: 0xf43f5e };
const vec=(v:V)=>new T.Vector3(...v);
const up=new T.Vector3(0,1,0);
function pose(a:T.Vector3,b:T.Vector3,r=1){
  const axis=b.clone().sub(a),len=axis.length();
  return new T.Matrix4().compose(a.clone().lerp(b,.5),new T.Quaternion().setFromUnitVectors(up,axis.normalize()),new T.Vector3(r,len,r));
}

function inferValveSubtype(node?: PipingNodeSpec): string {
  const txt = `${node?.componentGraphic?.subtype ?? ""} ${node?.installed?.reference ?? ""}`.toUpperCase();
  if (/CONTROL|GLOBE_CONTROL/.test(txt)) return "VALVE_CONTROL";
  if (/GLOBE/.test(txt)) return "VALVE_GLOBE";
  if (/BALL/.test(txt)) return "VALVE_BALL";
  if (/CHECK|NRV/.test(txt)) return "VALVE_CHECK";
  if (/BUTTERFLY|WAFER/.test(txt)) return "VALVE_BUTTERFLY";
  if (/PSV|RELIEF/.test(txt)) return "VALVE_PSV";
  return "VALVE_GATE";
}

export function installedGraphic(f:InstalledBody,picks:T.Object3D[],node?:PipingNodeSpec,band:LofBand="low"){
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
  const axis=vec(q.outward),r=p.odMm/2000;
  if(f.kind==="flange"||f.kind==="valve"){
    const compType = f.kind==="flange" ? "FLANGE" : "VALVE";
    const subtype = f.kind==="flange" ? (node?.componentGraphic?.subtype || "FLANGE_PAIR") : inferValveSubtype(node);
    const ir = compileComponentGraphicIR({
      id: f.node,
      type: compType,
      subtype,
      ep1: scale(p.point, 1000),
      ep2: scale(q.point, 1000),
      odMm: p.odMm,
      operatorDir: node?.componentGraphic?.operatorDir,
      props: {
        ...node?.componentGraphic,
        flangeOdMm: f.bodyOdMm ?? node?.componentGraphic?.flangeOdMm,
        endPrep: node?.componentGraphic?.endPrep || "FLANGED",
      },
    }, { worldUp: [0, 1, 0], detailTier: "engineering_3d" });
    const cadGrp = buildThreeGroupFromGraphicIR(ir, {
      sceneScale: 0.001,
      pickTag: { kind: "node", id: f.node } satisfies PipingPickHit,
      paletteOverride: { valve: BAND_VALVE_HEX[band] },
    }, picks);
    group.add(cadGrp);
  }else if(f.kind==="tee"){
    const br=vec(t.point),tr=t.odMm/2000;
    const collarR=Math.max(r*1.12,tr*1.14);
    tube(A,B,r*1.12,0x38bdf8);
    tube(o,br,tr*1.12,0x38bdf8);
    const hub=paint(new T.SphereGeometry(collarR,24,18),0x38bdf8);
    hub.position.copy(o);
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
