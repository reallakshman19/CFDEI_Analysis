import type {Vec3} from "@g3d/core-contracts";

export type InternalFlowSurfaceKind="straight"|"orifice"|"restriction"|"elbow"|"tee"|"deadleg";
export interface InternalFlowSurfaceSpec {
 kind:InternalFlowSurfaceKind; diameterM:number; secondaryDiameterM?:number;
 upstreamM:number; downstreamM:number; bendRadiusM?:number; branchTopM?:number;
 nCirc?:number;
}
type Face={v:[number,number,number];patch:"inlet"|"outlet"|"pipeWall"|"branch_outlet"};
export interface InternalFlowSurface {
 vertices:Vec3[]; faces:Face[]; stlText:string; volumeM3:number;
 boundsMin:Vec3; boundsMax:Vec3; locationInMesh:Vec3; patchNames:string[];
}
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

class SurfaceBuilder {
 readonly vertices:Vec3[]=[];readonly faces:Face[]=[];
 node(p:Vec3){if(!p.every(Number.isFinite))throw Error("Nonfinite CFD point");this.vertices.push(p);return this.vertices.length-1;}
 tri(a:number,b:number,c:number,patch:Face["patch"]="pipeWall"){this.faces.push({v:[a,b,c],patch});}
 ring(c:Vec3,u:Vec3,v:Vec3,r:number,n:number):number[]{
   return Array.from({length:n},(_,i)=>{const t=2*Math.PI*i/n;return this.node([c[0]+r*(u[0]*Math.cos(t)+v[0]*Math.sin(t)),c[1]+r*(u[1]*Math.cos(t)+v[1]*Math.sin(t)),c[2]+r*(u[2]*Math.cos(t)+v[2]*Math.sin(t))]);});
 }
 extendX(ring:readonly number[],x:number):number[]{return ring.map(i=>this.node([x,this.vertices[i][1],this.vertices[i][2]]));}
 tube(a:readonly number[],b:readonly number[]){
   if(a.length!==b.length)throw Error("Nonmatching ring counts");
   for(let i=0;i<a.length;i++){const j=(i+1)%a.length;this.tri(a[i],b[i],b[j]);this.tri(a[i],b[j],a[j]);}
 }
 /** Subdivide straight/linear loft spans using the local cross-section edge scale.
  * Shared rings remain exact; prevents long thin facets without changing CAD envelope. */
 loft(a:readonly number[],b:readonly number[]){
  if(a.length!==b.length)throw Error("Nonmatching ring counts");
  let span=0,edge=Infinity;
  for(let i=0;i<a.length;i++){const j=(i+1)%a.length;
   span=Math.max(span,Math.hypot(...sub(this.vertices[a[i]],this.vertices[b[i]])));
   edge=Math.min(edge,Math.hypot(...sub(this.vertices[a[i]],this.vertices[a[j]])),Math.hypot(...sub(this.vertices[b[i]],this.vertices[b[j]])));
  }
  const steps=Math.max(1,Math.ceil(span/(4*edge)));
  if(!Number.isFinite(steps)||steps>256)throw Error("Boundary loft refinement exceeds candidate resource limit");
  let prev=a;
  for(let k=1;k<=steps;k++){
   const next=k===steps?b:a.map((id,i)=>{const u=this.vertices[id],v=this.vertices[b[i]],f=k/steps;return this.node([u[0]+f*(v[0]-u[0]),u[1]+f*(v[1]-u[1]),u[2]+f*(v[2]-u[2])]);});
   this.tube(prev,next);prev=next;
  }
 }
 cap(r:readonly number[],center:Vec3,patch:Face["patch"]){const c=this.node(center);for(let i=0;i<r.length;i++)this.tri(c,r[i],r[(i+1)%r.length],patch);}
}

/** Orient a single closed connected boundary by exact shared vertex IDs, then choose its positive volume orientation. */
function orientAndSeal(b:SurfaceBuilder):number{
 const edges=new Map<string,{face:number;dir:number}[]>();
 for(const [fi,f] of b.faces.entries()){
  const [a,c,d]=f.v,n=cross(sub(b.vertices[c],b.vertices[a]),sub(b.vertices[d],b.vertices[a]));
  if(new Set(f.v).size!==3||Math.hypot(...n)<1e-16)throw Error("Degenerate CFD boundary triangle");
  for(let i=0;i<3;i++){const a=f.v[i],c=f.v[(i+1)%3],key=Math.min(a,c)+":"+Math.max(a,c);const e=edges.get(key)??[];e.push({face:fi,dir:a<c?1:-1});edges.set(key,e);}
 }
 const adj:{face:number;flip:boolean}[][]=b.faces.map(()=>[]);
 for(const e of edges.values()){if(e.length!==2)throw Error("CFD boundary is not watertight");const [a,c]=e;adj[a.face].push({face:c.face,flip:a.dir===c.dir});adj[c.face].push({face:a.face,flip:a.dir===c.dir});}
 const flips=new Map<number,boolean>([[0,false]]),queue=[0];
 for(let i=0;i<queue.length;i++)for(const e of adj[queue[i]]){const f=flips.get(queue[i])!==e.flip;if(flips.has(e.face)){if(flips.get(e.face)!==f)throw Error("Nonorientable CFD surface");}else{flips.set(e.face,f);queue.push(e.face);}}
 if(flips.size!==b.faces.length)throw Error("Disconnected CFD boundary");
 for(const [i,f] of b.faces.entries())if(flips.get(i))f.v=[f.v[0],f.v[2],f.v[1]];
 let volume=b.faces.reduce((sum,f)=>sum+dot(b.vertices[f.v[0]],cross(b.vertices[f.v[1]],b.vertices[f.v[2]]))/6,0);
 if(!Number.isFinite(volume)||Math.abs(volume)<1e-16)throw Error("Invalid signed CFD volume");
 if(volume<0){for(const f of b.faces)f.v=[f.v[0],f.v[2],f.v[1]];volume=-volume;}
 return volume;
}

function appendTee(b:SurfaceBuilder,r:number,rb:number,up:number,down:number,top:number,n:number,capKind:Face["patch"]){
 const q=n/4,m=n/8,nBack=n/2;
 const sInt=r*Math.asin(rb/r),sPatch=Math.min(.84*Math.PI*r,Math.max(sInt+.2*r,1.38*sInt));
 const xPatch=Math.min(.45*Math.min(up,down),Math.max(rb+.2*r,1.65*rb));
 if(xPatch<=rb||sPatch<=sInt||top<=r)throw Error("Tee lengths cannot contain conformal junction");
 const pos=(x:number,s:number):Vec3=>[x,r*Math.cos(s/r),r*Math.sin(s/r)];
 const outer=(i:number):[number,number]=>{
  if(i<=m)return[xPatch,i/m*sPatch];
  if(i<=3*m)return[xPatch*(1-2*(i-m)/(2*m)),sPatch];
  if(i<=5*m)return[-xPatch,sPatch*(1-2*(i-3*m)/(2*m))];
  if(i<=7*m)return[-xPatch*(1-2*(i-5*m)/(2*m)),-sPatch];
  return[xPatch,-sPatch*(1-(i-7*m)/m)];
 };
 const rings:number[][]=[];
 // O-grid cutout shares the exact intersection edge with branch, no removed centroid cells.
 for(let k=0;k<=4;k++){
  const u=k/4,row:number[]=[];
  for(let i=0;i<n;i++){
   const a=2*Math.PI*i/n,xi=rb*Math.cos(a),si=r*Math.asin(Math.max(-1,Math.min(1,rb*Math.sin(a)/r))),[xo,so]=outer(i);
   row.push(b.node(pos((1-u)*xi+u*xo,(1-u)*si+u*so)));
  }
  if(k)b.tube(rings[k-1],row);rings.push(row);
 }
 const out=rings[4],back:number[][]=[];
 for(let j=0;j<=nBack;j++){
  if(j===0)back.push(Array.from({length:q+1},(_,i)=>out[m+i]));
  else if(j===nBack)back.push(Array.from({length:q+1},(_,i)=>out[7*m-i]));
  else back.push(Array.from({length:q+1},(_,i)=>b.node(pos(xPatch*(1-2*i/q),sPatch+j/nBack*(2*Math.PI*r-2*sPatch)))));
 }
 for(let j=0;j<nBack;j++)for(let i=0;i<q;i++){
  b.tri(back[j][i],back[j][i+1],back[j+1][i+1]);b.tri(back[j][i],back[j+1][i+1],back[j+1][i]);
 }
 const plus=Array.from({length:q+1},(_,i)=>out[(7*m+i)%n]);
 const minus=Array.from({length:q+1},(_,i)=>out[5*m-i]);
 for(let j=1;j<nBack;j++){plus.push(back[j][0]);minus.push(back[j][q]);}
 const inlet=b.extendX(minus,-up),outlet=b.extendX(plus,down);
 b.loft(minus,inlet);b.loft(plus,outlet);b.cap(inlet,[-up,0,0],"inlet");b.cap(outlet,[down,0,0],"outlet");
 const toe=rings[0],tip=toe.map(i=>b.node([b.vertices[i][0],top,b.vertices[i][2]]));
 b.loft(toe,tip);b.cap(tip,[0,top,0],capKind);
}
function appendElbow(b:SurfaceBuilder,r:number,up:number,down:number,bend:number,n:number){
 if(bend<=r)throw Error("Elbow centerline radius must exceed the bore radius");
 const first=b.ring([-up,0,0],[0,1,0],[0,0,1],r,n);b.cap(first,[-up,0,0],"inlet");
 let prev=first;
 for(let j=0;j<=24;j++){const theta=j*Math.PI/48,s=Math.sin(theta),c=Math.cos(theta);
  const next=b.ring([bend*s,bend*(1-c),0],[-s,c,0],[0,0,1],r,n);b.loft(prev,next);prev=next;}
 const out=b.ring([bend,bend+down,0],[-1,0,0],[0,0,1],r,n);
 b.loft(prev,out);b.cap(out,[bend,bend+down,0],"outlet");
}
function appendStraight(b:SurfaceBuilder,spec:InternalFlowSurfaceSpec,r:number,rb:number,n:number){
 const up=spec.upstreamM,down=spec.downstreamM;
 let stations:[number,number][]=[[-up,r],[down,r]];
 if(spec.kind==="orifice"){const t=.04*spec.diameterM;if(up<=t/2||down<=t/2)throw Error("Orifice straight lengths too short");stations=[[-up,r],[-t/2,r],[-t/2,rb],[t/2,rb],[t/2,r],[down,r]];}
 if(spec.kind==="restriction"){const throat=.35*spec.diameterM,taper=.45*spec.diameterM;if(up<=throat+taper||down<=throat+taper)throw Error("Restriction straight lengths too short");
 stations=[[-up,r],[-throat-taper,r],[-throat,rb],[throat,rb],[throat+taper,r],[down,r]];}
 let prev:number[]|null=null;
 for(const [x,rad] of stations){const ring=b.ring([x,0,0],[0,1,0],[0,0,1],rad,n);if(prev)b.loft(prev,ring);else b.cap(ring,[x,0,0],"inlet");prev=ring;}
 b.cap(prev!,[down,0,0],"outlet");
}
/** Geometry-only source candidate. No pressure-loss, solver or turbulence qualification is implied. */
export function buildConformalInternalFlowSurface(s:InternalFlowSurfaceSpec):InternalFlowSurface{
 if(![s.diameterM,s.upstreamM,s.downstreamM].every(x=>Number.isFinite(x)&&x>0))throw Error("Explicit positive bore and run lengths required");
 const r=s.diameterM/2,needsSecondary=["tee","deadleg","orifice","restriction"].includes(s.kind);
 const rb=(s.secondaryDiameterM??NaN)/2;
 if(needsSecondary&&(!Number.isFinite(rb)||rb<=0||rb>r||(["orifice","restriction"].includes(s.kind)&&rb>=r)))throw Error("Invalid explicit secondary bore");
 const n=s.nCirc??32;if(!Number.isInteger(n)||n<16||n>96||n%8)throw Error("Circumference divisions must be 16..96, multiple of 8");
 const b=new SurfaceBuilder();
 if(s.kind==="tee"||s.kind==="deadleg")appendTee(b,r,rb,s.upstreamM,s.downstreamM,s.branchTopM??NaN,n,s.kind==="tee"?"branch_outlet":"pipeWall");
 else if(s.kind==="elbow")appendElbow(b,r,s.upstreamM,s.downstreamM,s.bendRadiusM??NaN,n);
 else appendStraight(b,s,r,rb,n);
 const volumeM3=orientAndSeal(b),boundsMin:Vec3=[Infinity,Infinity,Infinity],boundsMax:Vec3=[-Infinity,-Infinity,-Infinity];
 for(const p of b.vertices)for(let j=0;j<3;j++){boundsMin[j]=Math.min(boundsMin[j],p[j]);boundsMax[j]=Math.max(boundsMax[j],p[j]);}
 const patchNames=[...new Set(b.faces.map(f=>f.patch))],lines:string[]=[];
 for(const patch of patchNames){
  lines.push("solid "+patch);
  for(const f of b.faces.filter(t=>t.patch===patch)){
   const [a,c,d]=f.v.map(i=>b.vertices[i]),n=cross(sub(c,a),sub(d,a)),len=Math.hypot(...n);
   lines.push("facet normal "+n.map(v=>(v/len).toExponential(10)).join(" "),"outer loop",...[a,c,d].map(p=>"vertex "+p.map(v=>(Math.abs(v)<1e-14?0:v).toExponential(10)).join(" ")),"endloop","endfacet");
  }
  lines.push("endsolid "+patch);
 }
 return{vertices:b.vertices,faces:b.faces,stlText:lines.join("\n")+"\n",volumeM3,boundsMin,boundsMax,locationInMesh:[-s.upstreamM/2,0,0],patchNames};
}
