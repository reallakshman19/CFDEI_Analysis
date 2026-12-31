import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type SectionPoint=[number,number,number];
export type SectionScene={
  name:string;nodes:{id:string;p:SectionPoint}[];
  segments:{id:string;a:SectionPoint;b:SectionPoint;od:number;tip:number;bore:number}[];
  arc?:{r:number;angle:number;plane:string};
  marker?:SectionPoint;
};

/** Draw section surfaces directly. No load, fluid, material or support assumptions. */
export function sectionViewer(canvas:HTMLCanvasElement){
  const renderer=new T.WebGLRenderer({canvas,antialias:true});
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio));
  const scene=new T.Scene(),group=new T.Group();
  scene.background=new T.Color(0x071122);
  const sun=new T.DirectionalLight(0xffffff,2.4);
  sun.position.set(3,6,2);
  scene.add(group,sun,new T.HemisphereLight(0xffffff,0x607b98,1.8));
  const camera=new T.OrthographicCamera(-1,1,1,-1,0.0001,100);
  const controls=new OrbitControls(camera,canvas);
  const render=()=>renderer.render(scene,camera);
  let extent=1;
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!(w&&h))return;
    renderer.setSize(w,h,false);
    const aspect=w/h;
    camera.right=extent*Math.max(1,aspect);camera.left=-camera.right;
    camera.top=extent*Math.max(1,1/aspect);camera.bottom=-camera.top;
    camera.updateProjectionMatrix();render();
  }
  const observer=new ResizeObserver(resize);observer.observe(canvas);
  controls.addEventListener("change",render);
  const material=(color:number)=>new T.MeshStandardMaterial({color,side:T.DoubleSide,roughness:0.42,metalness:0.22});
  const outer=material(0x419dca),inner=material(0x264567),face=material(0xc2def0),amber=material(0xf7ac40);
  const clear=()=>{group.traverse(obj=>{if(obj instanceof T.Mesh)obj.geometry.dispose();});group.clear();};
  function view(direction:SectionPoint){
    camera.position.set(...direction).normalize().multiplyScalar(extent*5);
    camera.zoom=1;camera.far=extent*20;
    controls.target.set(0,0,0);controls.update();resize();
  }
  view([1,0.65,1.8]);
  function draw(model:SectionScene){
    const direction=camera.position.clone().sub(controls.target).normalize().toArray();
    clear();group.position.set(0,0,0);
    for(const {a,b,od,tip,bore,id} of model.segments){
      const start=new T.Vector3(...a),end=new T.Vector3(...b);
      const axis=end.clone().sub(start),length=axis.length();
      if(!length||!Number.isFinite(length+od+tip+bore))continue;
      const mesh=new T.Group();mesh.name=id;group.add(mesh);
      const valid=bore>0&&bore<Math.min(od,tip);
      const outside=id==="branch"||id==="tip"?amber:outer;
      if(model.arc){
        const {r,angle,plane}=model.arc;
        const elbow=new T.Group();
        elbow.position.y=r;elbow.rotation.z=-Math.PI/2;mesh.add(elbow);
        elbow.add(new T.Mesh(new T.TorusGeometry(r,od/2,48,96,angle),outside));
        if(valid)elbow.add(new T.Mesh(new T.TorusGeometry(r,bore/2,48,96,angle),inner));
        for(const t of [0,angle]){
          const ring=new T.Mesh(new T.RingGeometry(valid?bore/2:0,od/2,48),face);
          ring.position.set(r*Math.cos(t),r*Math.sin(t),0);
          ring.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3(-Math.sin(t),Math.cos(t),0));
          elbow.add(ring);
        }
        if(plane==="XZ")mesh.rotation.x=Math.PI/2;
        if(plane==="YZ")mesh.quaternion.setFromAxisAngle(new T.Vector3(1,1,1).normalize(),2*Math.PI/3);
      }else{
        mesh.position.copy(start.lerp(end,0.5));
        mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize());
        mesh.add(new T.Mesh(new T.CylinderGeometry(tip/2,od/2,length,48,1,true),outside));
        if(valid)mesh.add(new T.Mesh(new T.CylinderGeometry(bore/2,bore/2,length,48,1,true),inner));
        for(const sign of [-1,1]){
          const ring=new T.Mesh(new T.RingGeometry(valid?bore/2:0,(sign>0?tip:od)/2,48),face);
          ring.rotation.x=Math.PI/2;ring.position.y=sign*length/2;mesh.add(ring);
        }
      }
    }
    if(model.marker){
      const mark=new T.Mesh(new T.SphereGeometry(model.segments[0].od*(model.name==="bs7608_fatigue"?0.09:0.72),24,16),amber);
      mark.position.set(...model.marker);group.add(mark);
    }
    const box=new T.Box3().setFromObject(group);
    group.position.copy(box.getCenter(new T.Vector3())).negate();
    extent=Math.max(0.001,box.getSize(new T.Vector3()).length()*0.6);
    view(direction);
  }
  return {draw,view,dispose(){
    observer.disconnect();controls.dispose();clear();
    for(const m of [outer,inner,face,amber])m.dispose();
    renderer.dispose();renderer.forceContextLoss();
  }};
}
