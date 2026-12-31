import {cross3,dot3,minus,plus,times,unit3,type Vec3 as V} from "@g3d/core-contracts";

type State={p:V;u:V;rotation:V};
type Geometry={axial:V;normal:V;transverse:V};
type Sample={sag:number;a:number;b:number;u:number;v:number};
type Face=ReturnType<typeof recover>;
type Grad=[number,number,number,number];

// Differentiate the two displacement components separately. In this order
// AT uses the sum of the second and third entries, never twice one entry.
function recover(du:Grad,E:number,nu:number){
 const [aa,at,ta,tt]=du;
 const stress:V=[E*(aa+nu*tt)/(1-nu*nu),E*(tt+nu*aa)/(1-nu*nu),E*(at+ta)/(2+2*nu)];
 return {stress,du};
}
function edge(p:Sample,q:Sample):Grad{
 const det=p.a*q.b-p.b*q.a;
 if(!(Math.abs(det)>Number.EPSILON))throw Error("Degenerate gauge edges.");
 return [(p.u*q.b-q.u*p.b)/det,(p.a*q.u-q.a*p.u)/det,
   (p.v*q.b-q.v*p.b)/det,(p.a*q.v-q.a*p.v)/det];
}

// Fit a quadratic through the central value with scaled coordinates and
// reorthogonalized QR. Neighbours are restricted to the four incident
// elements, so the other cylinder never contributes across the junction.
function patch(s:Sample[]):Grad{
 const h=Math.max(...s.map(p=>Math.abs(p.a))),k=Math.max(...s.map(p=>Math.abs(p.b)));
 const x=s.map(p=>p.a/h),y=s.map(p=>p.b/k);
 const dot=(a:number[],b:number[])=>a.reduce((t,v,i)=>t+v*b[i],0);
 const q=[x,y,x.map(t=>t*t),x.map((t,i)=>t*y[i]),y.map(t=>t*t)];
 // A twist about A varies as axial coordinate times the physical
 // radius projected on the central normal. Include that known mode
 // explicitly so curvature cannot bias the linear shear coefficient.
 const sag=Math.max(...s.map(p=>Math.abs(p.sag)));
 if(sag>0)q.push(s.map((p,i)=>x[i]*p.sag/sag));
 const R=q.map(()=>q.map(()=>0));
 for(let j=0;j<q.length;j++){
   for(let pass=0;pass<2;pass++)for(let i=0;i<j;i++){
     const f=dot(q[i],q[j]);R[i][j]+=f;
     q[j]=q[j].map((t,l)=>t-f*q[i][l]);
   }
   const d=R[j][j]=Math.sqrt(dot(q[j],q[j]));
   if(j===5&&d<=1e-10){q.pop();break;}
   if(!(d>1e-10))throw Error("Gauge neighbours do not span a quadratic patch.");
   q[j]=q[j].map(t=>t/d);
 }
 function fit(b:number[]){
   const r=q.map(a=>dot(a,b));
   for(let i=r.length-1;i>=0;i--){
     for(let j=i+1;j<r.length;j++)r[i]-=R[i][j]*r[j];
     r[i]/=R[i][i];
   }
   return [r[0]/h,r[1]/k] as const;
 }
 return [...fit(s.map(p=>p.u)),...fit(s.map(p=>p.v))];
}

export function faceGradients(frame:Geometry,id:number,quads:number[][],state:(i:number)=>State,
 thickness:number,E_MPa:number,nu:number){
 const {axial:A,transverse:T}=frame,center=state(id);
 const ids=[...new Set(quads.flat())].filter(i=>i!==id);
 if(quads.length!==4||ids.length!==8)throw Error("Expected eight neighbours on the same cylinder.");
 function face(z:number){
   const points=new Map<number,Sample>();
   for(const i of ids){
     const s=state(i);
     const n=unit3(minus(s.p,times(A,dot3(A,s.p))));
     // Remove a rigid rotation about the central point. On a curved face
     // this also removes its normal-chord contribution. The unobservable
     // drilling part cancels in the symmetric strain.
     const dx=minus(s.p,center.p);
     const dp=plus(dx,times(minus(n,frame.normal),z));
     const du=plus(minus(minus(s.u,center.u),cross3(center.rotation,dx)),
       times(cross3(minus(s.rotation,center.rotation),n),z));
     points.set(i,{sag:dot3(frame.normal,dp),a:dot3(A,dp),b:dot3(T,dp),u:dot3(A,du),v:dot3(T,du)});
   }
   const g=quads.map(q=>{
     const j=q.indexOf(id);
     return edge(points.get(q[(j+1)%4])!,points.get(q[(j+3)%4])!);
   });
   return {director:recover(g[0].map((_,i)=>g.reduce((t,v)=>t+v[i]/4,0)) as Grad,E_MPa,nu),
    patch:recover(patch([...points.values()]),E_MPa,nu)};
 }
 const outer=face(thickness/2),inner=face(-thickness/2);
 function field(a:Face,b:Face){
   return {outer:a.stress,inner:b.stress,membrane:times(plus(a.stress,b.stress),.5),
     bending:times(minus(a.stress,b.stress),.5),outerGradient:a.du,innerGradient:b.du};
 }
 return {director:field(outer.director,inner.director),patch:field(outer.patch,inner.patch)};
}

// Differentiate along the actual nonplanar branch ring, then subtract
// its axial rise. Use the same angular stencil for the metric and motion
// so an arbitrary rigid displacement differentiates to zero strain.
export function branchRing(frame:Geometry,around:State[],thickness:number,E:number,nu:number,
 base:ReturnType<typeof faceGradients>["patch"]){
 const {axial:A,transverse:T}=frame;
 if(around.length!==5)throw Error("Five consecutive gauges required.");
 const weights=[1,-8,0,8,-1];
 function face(z:number,key:"outerGradient"|"innerGradient"){
   let dx:V=[0,0,0],du:V=[0,0,0];
   around.forEach(({p,u,rotation},i)=>{
     const n=unit3(minus(p,times(A,dot3(A,p))));
     dx=plus(dx,times(plus(p,times(n,z)),weights[i]));
     du=plus(du,times(plus(u,times(cross3(rotation,n),z)),weights[i]));
   });
   const rise=dot3(A,dx),span=dot3(T,dx);
   if(!(span>0))throw Error("Check branch ring order.");
   // Use the same co-rotating frame as the one-sided axial fit.
   du=minus(du,cross3(around[2].rotation,dx));
   const [aa,,ta]=base[key];
   return recover([aa,(dot3(A,du)-aa*rise)/span,ta,(dot3(T,du)-ta*rise)/span],E,nu);
 }
 const a=face(thickness/2,"outerGradient"),b=face(-thickness/2,"innerGradient");
 return {outer:a.stress,inner:b.stress,membrane:times(plus(a.stress,b.stress),.5),
   bending:times(minus(a.stress,b.stress),.5),outerGradient:a.du,innerGradient:b.du};
}
