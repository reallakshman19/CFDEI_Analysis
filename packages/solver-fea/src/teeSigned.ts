import {cutResultants} from "./teeCuts";
import {faceGradients,branchRing} from "./teeGradients";
import {cylinderGauge,type Corner} from "./teeCylinder";
import {unit3,dot3,cross3,plus,minus,type Vec3 as V,type TeeSubmodelStaticRequest as Request,
 type TeeSignedStation} from "@g3d/core-contracts";
import {rotationSystem} from "./teeRotations";
import type {Mesh,Static} from "./teeMeshTypes";
const signs=[[-1,-1],[1,-1],[1,1],[-1,1]];
const vec=(x:ArrayLike<number>,i:number):V=>[x[3*i],x[3*i+1],x[3*i+2]];
const vm=([a,b,c]:V)=>Math.sqrt(a*a+b*b-a*b+3*c*c);
const zero=()=>new Float64Array(12);

function facet(mesh:Mesh,displacement:ArrayLike<number>,e:number){
 const ids=Array.from(mesh.quad_conn.slice(4*e,4*e+4));
 const nodes=ids.map(i=>vec(mesh.node_coords,i));
 const [a,b,c,d]=nodes;
 const z=unit3(cross3(minus(c,a),minus(d,b))),y=unit3(cross3(z,plus(minus(b,a),minus(c,d)))),x=cross3(y,z);
 const axes=[x,y,z],uv=nodes.map(v=>axes.map(w=>dot3(v,w)));
 const u=ids.map(i=>axes.map(w=>dot3(vec(displacement,i),w)));
 function jac(r:number,s:number){
  const dr=signs.map(([i,j])=>i*(1+j*s)/4),ds=signs.map(([i,j])=>j*(1+i*r)/4);
  const deriv=(weights:number[],k:number)=>weights.reduce((a,w,j)=>a+w*uv[j][k],0);
  const xr=deriv(dr,0),xs=deriv(ds,0),yr=deriv(dr,1),ys=deriv(ds,1),det=xr*ys-xs*yr;
  if(!(det>0))throw Error("Inverted weld facet.");
  const inv=[[ys/det,-yr/det],[-xs/det,xr/det]];
  const [dx,dy]=inv.map(([l,h])=>dr.map((v,i)=>l*v+h*ds[i]));
  return {det,inv,dx,dy};
 }
 function edge(i:number,j:number){
  const row=zero(),dx=(uv[j][0]-uv[i][0])/4,dy=(uv[j][1]-uv[i][1])/4;
  for(const p of [i,j])for(let k=0;k<3;k++)row[3*p+k]=dx*y[k]-dy*x[k];
  return {row,w:(u[j][2]-u[i][2])/2};
 }
 return {ids,axes,u,jac,edge,t:mesh.elem_thickness_m[e]};
}
type Facet=ReturnType<typeof facet>;
function assemble(g:Facet,nu:number){
 const {axes:[x,y,z],t}=g,k=new Float64Array(144),f=zero();
 // E cancels from the rotation equations. No applied point moments on this mesh.
 const D=t**3/12/(1-nu*nu),G=5*t/12/(1+nu);
 const edges=[g.edge(0,1),g.edge(3,2),g.edge(0,3),g.edge(1,2)];
 let area=0;
 for(const [i,j] of signs){
  const r=i/Math.sqrt(3),s=j/Math.sqrt(3);
  const {dx,dy,inv,det}=g.jac(r,s);area+=det;
  const h=zero(),v=zero(),l=zero();
  for(let a=0;a<12;a++){
   const m=Math.floor(a/3),d=a%3;
   h[a]=dx[m]*y[d];v[a]=-dy[m]*x[d];l[a]=dy[m]*y[d]-dx[m]*x[d];
  }
  for(let a=0;a<12;a++)for(let b=0;b<12;b++)
   k[12*a+b]+=D*det*((h[a]+nu*v[a])*h[b]+(v[a]+nu*h[a])*v[b]+(1-nu)/2*l[a]*l[b]);
  for(const [p,q] of inv){
   const weights=[p*(1-s)/2,p*(1+s)/2,q*(1-r)/2,q*(1+r)/2];
   const w=edges.reduce((a,b,i)=>a+weights[i]*b.w,0),b=zero();
   for(let a=0;a<12;a++)for(let i=0;i<4;i++)b[a]+=weights[i]*edges[i].row[a];
   for(let a=0;a<12;a++){
    f[a]-=det*G*b[a]*w;
    for(let j=0;j<12;j++)k[12*a+j]+=det*G*b[a]*b[j];
   }
  }
 }
 for(let i=0;i<4;i++)for(let a=0;a<3;a++)for(let b=0;b<3;b++)
  k[(3*i+a)*12+3*i+b]+=1e-4*t*area*z[a]*z[b];
 return {k,f,area};
}
function corners(g:Facet,rot:Float64Array,req:Request){
 const {u,axes,ids,t}=g,nu=req.poissonsRatio,E=req.youngsModulusPa/1e6;
 const theta=ids.map(i=>axes.map(v=>dot3(v,vec(rot,i))));
 const stress=(a:number,b:number,c:number):V=>[E*(a+nu*b)/(1-nu*nu),E*(b+nu*a)/(1-nu*nu),E*c/(2+2*nu)];
 const gauss=signs.map(([r,s])=>{
  const {dx,dy}=g.jac(r/Math.sqrt(3),s/Math.sqrt(3));
  const grad=(a:number[],values:number[][],col:number)=>a.reduce((p,v,i)=>p+v*values[i][col],0);
  const m=stress(grad(dx,u,0),grad(dy,u,1),grad(dy,u,0)+grad(dx,u,1));
  const b=stress(grad(dx,theta,1)*t/2,-grad(dy,theta,0)*t/2,(grad(dy,theta,1)-grad(dx,theta,0))*t/2);
  return {m,b,twist:(grad(dy,theta,1)+grad(dx,theta,0))*t/4};
 });
 return signs.map(([r,s])=>{
  const extrapolate=(key:"m"|"b")=>[0,1,2].map(k=>gauss.reduce((v,h,i)=>
    v+h[key][k]*(1+Math.sqrt(3)*r*signs[i][0])*(1+Math.sqrt(3)*s*signs[i][1])/4,0)) as V;
  const membrane=extrapolate("m"),bending=extrapolate("b");
  const outer=plus(membrane,bending),inner=minus(membrane,bending);
  const twist=gauss.reduce((v,h,i)=>v+h.twist*(1+Math.sqrt(3)*r*signs[i][0])*(1+Math.sqrt(3)*s*signs[i][1])/4,0);
  return {membrane,bending,twist,outer,inner,envelope:Math.max(vm(outer),vm(inner))};
 });
}

/** Signed local components at the outer edge of each of the first two
 * facets. Keep facet axes and compare area-weighted recovery to native VM. */
export function signedStations(mesh:Mesh,req:Request,s:Static){
 const N=mesh.node_coords.length/3,n=mesh.weld_toe_ring.length;
 const fixed=new Set(mesh.supports.map(v=>v.node_index));
 const system=rotationSystem(N,fixed);
 const elements=Array.from(mesh.elem_region,(_,i)=>{
  const g=facet(mesh,s.nodal_disp_f32,i);
   if(s.rot){
     let area=0;
     for(const [a,b] of signs)area+=g.jac(a/Math.sqrt(3),b/Math.sqrt(3)).det;
     return {g,area};
   }
   const {k,f,area}=assemble(g,req.poissonsRatio);
  system.add(g.ids,k,f);return {g,area};
 });
 const {x,relative,it}=s.rot?{x:s.rot,relative:s.relative!,it:null}:system.solve(),sum=new Float64Array(N),weights=sum.slice();
 const start=mesh.elem_region.indexOf(2),stations:TeeSignedStation[]=[];
 const neighbours=new Map<number,number[][]>();
 const incident=new Map<number,Corner[]>();
 for(const ring of [mesh.header_04t_ring,mesh.header_10t_ring,mesh.branch_04t_ring,mesh.branch_10t_ring])
   for(const id of ring){incident.set(id,[]);neighbours.set(id,[]);}
 for(const [element,{g,area}] of elements.entries()){
  const branch=element>=start,e=element-(branch?start:0);
  const values=corners(g,x,req);
  g.ids.forEach((p,j)=>{sum[p]+=values[j].envelope*area;weights[p]+=area;
    neighbours.get(p)?.push(g.ids);
    incident.get(p)?.push({axes:g.axes,area,approach:j===(branch?1:3),...values[j]});});
  const depth=req.weldSubdivisions??1,ring=Math.floor(e/n)+1;
  if(ring!==depth&&ring!==2*depth)continue;
  const corner=branch?1:3,node=g.ids[corner];
  stations.push({side:branch?"branch":"header",angle:360*(e%n)/n,offset:ring===depth?.4:1,
    node,element,axes:g.axes,...values[corner]});
 }
 let peak=0,diff=0;
 for(const a of stations){
  a.cylinder=cylinderGauge(a.side,vec(mesh.node_coords,a.node),incident.get(a.node)??[],req);
  try{
    const wall=a.side==="branch"?req.mesh.branchWallMm:req.mesh.headerWallMm;
    a.gradients=faceGradients(a.cylinder,a.node,neighbours.get(a.node)!,i=>({
      p:vec(mesh.node_coords,i),u:vec(s.nodal_disp_f32,i),rotation:vec(x,i)
    }),wall/1000,req.youngsModulusPa/1e6,req.poissonsRatio);
    if(a.side==="branch"){
      const ring=a.offset===.4?mesh.branch_04t_ring:mesh.branch_10t_ring;
      const j=ring.indexOf(a.node);
      if(j<0)throw Error("Missing gauge on branch ring.");
      const around=[-2,-1,0,1,2].map(k=>{
        const i=ring[(j+k+ring.length)%ring.length];
        return {p:vec(mesh.node_coords,i),u:vec(s.nodal_disp_f32,i),rotation:vec(x,i)};
      });
      a.ring=branchRing(a.cylinder,around,wall/1000,req.youngsModulusPa/1e6,req.poissonsRatio,a.gradients.patch);
    }
    // Isolate the three terms without altering the solved motion or the recovery.
    // Freeze the relative director at the central value, preserving rigid motion.
    if(a.angle%45===0){
      if(a.side==="header"){
        const quads=neighbours.get(a.node)!;
        a.headerPatch={quads,nodes:[...new Set(quads.flat())].map(id=>({
          id,p:vec(mesh.node_coords,id),u:vec(s.nodal_disp_f32,id),rotation:vec(x,id)
        }))};
      }
      const frame=a.cylinder,rotation=vec(x,a.node),patch=a.gradients.patch;
      const frozen=(i:number)=>({p:vec(mesh.node_coords,i),u:vec(s.nodal_disp_f32,i),rotation});
      const evaluate=(h:number)=>{
        const E=req.youngsModulusPa/1e6,nu=req.poissonsRatio;
        const f=faceGradients(frame,a.node,neighbours.get(a.node)!,frozen,h,E,nu).patch;
        if(a.side==="header")return f;
        const ring=a.offset===.4?mesh.branch_04t_ring:mesh.branch_10t_ring;
        const j=ring.indexOf(a.node);
        return branchRing(frame,[-2,-1,0,1,2].map(k=>frozen(ring[(j+k+ring.length)%ring.length])),h,E,nu,f);
      };
      const middle=evaluate(0),face=evaluate(wall/1000);
      function terms(key:"outer"|"inner"){
        const translation=middle[key][2],curvature=face[key][2]-translation;
        const total=(a.ring??patch)[key][2];
        return {translation,curvature,director:total-face[key][2],total};
      }
      a.shearTerms={outer:terms("outer"),inner:terms("inner")};
    }
  }catch(err){a.gradientIssue=String(err);}
  const native=s.nodal_von_mises_f32[a.node]/1e6;
  peak=Math.max(peak,native);diff=Math.max(diff,Math.abs(sum[a.node]/weights[a.node]-native));
 }
 if(!Number.isFinite(diff))throw Error("Invalid signed stress.");
 let cuts,cutIssue;
 if(req.borePressure){
  try{cuts=cutResultants(mesh,elements,x,req,assemble,s.work);}catch(e){cutIssue=String(e);}
 }
 return {ends:s.ends,cuts,cutIssue,stations,rotationSolve:s.rot?"direct" as const:"pcg" as const,iterations:it,residual:relative,maxDifferenceMPa:diff,peakMPa:peak};
}
