import type { PhysicalPipeMemberSpec, PhysicalPipeMemberResult, Vec3 } from "@g3d/core-contracts";
const G=[[.09501250983763744,.1894506104550685],[.2816035507792589,.1826034150449236],[.4580167776572274,.16915651939500254],[.6178762444026438,.14959598881657674],[.755404408355003,.12462897125553388],[.8656312023878318,.09515851168249279],[.9445750230732326,.06225352393864789],[.9894009349916499,.027152459411754096]];
const add=(a:Vec3,b:Vec3)=>a.map((v,i)=>v+b[i]) as Vec3;
const sub=(a:Vec3,b:Vec3)=>a.map((v,i)=>v-b[i]) as Vec3;
const mul=(a:Vec3,k:number)=>a.map(v=>v*k) as Vec3;
const dot=(a:Vec3,b:Vec3)=>a.reduce((x,v,i)=>x+v*b[i],0);
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(v:Vec3)=>Math.hypot(...v),unit=(v:Vec3)=>mul(v,1/norm(v));
const w=(a:Vec3,b:Vec3)=>[...a,...b],v=(a:number[],i:number)=>a.slice(i,i+3) as Vec3;
const zeros=(n:number)=>Array(n).fill(0) as number[];
const matrix=(r:number,c:number)=>Array.from({length:r},()=>zeros(c));
const positive=(x:number)=>Number.isFinite(x)&&x>0;
const finite=(a:Vec3)=>a.every(Number.isFinite);
function quad(a:number,b:number,f:(s:number,w:number)=>void){for(const [x,w] of G)for(const sign of [-1,1])f(a+(b-a)*(1+sign*x)/2,(b-a)*w/2);}
function inverse(c:number[][]){
 const d=c.map((r,i)=>Math.sqrt(r[i])),L=matrix(6,6);if(!d.every(positive))throw Error("Nonpositive physical flexibility");
 for(let i=0;i<6;i++)for(let j=0;j<=i;j++){let x=c[i][j]/d[i]/d[j];for(let k=0;k<j;k++)x-=L[i][k]*L[j][k];
   if(i===j){if(!positive(x))throw Error("Singular physical flexibility");L[i][j]=Math.sqrt(x);}else L[i][j]=x/L[j][j];}
 const inv=matrix(6,6);for(let k=0;k<6;k++){const y=zeros(6),x=zeros(6);for(let i=0;i<6;i++){let z=i===k?1/d[i]:0;for(let j=0;j<i;j++)z-=L[i][j]*y[j];y[i]=z/L[i][i];}
 for(let i=5;i>=0;i--){let z=y[i];for(let j=i+1;j<6;j++)z-=L[j][i]*x[j];x[i]=z/L[i][i];}for(let i=0;i<6;i++)inv[i][k]=x[i]/d[i];}
 return inv.map((r,i)=>r.map((x,j)=>(x+inv[j][i])/2));
}
/** Separate bounded static complementary-flexibility candidate. No mass or code checks. */
export function solvePhysicalMemberCandidateTs(c:PhysicalPipeMemberSpec):PhysicalPipeMemberResult{
 const annulus=(od:number,t:number)=>positive(od)&&positive(t)&&2*t<od,endOd=c.end_od_m??c.od_m,endWall=c.end_wall_m??c.wall_m;
 if(!annulus(c.od_m,c.wall_m)||!annulus(endOd,endWall)||![c.youngs_modulus_pa,c.shear_modulus_pa,c.in_plane_flexibility,c.out_of_plane_flexibility,c.torsion_flexibility].every(positive)||!finite(c.uniform_load_n_per_m)||!finite(c.load_linear_n_per_m??[0,0,0])||!finite(c.load_quadratic_n_per_m??[0,0,0])||!Number.isFinite(c.uniform_axial_strain))throw Error("Invalid explicit member properties");
 const {start_m:start,end_m:end}=c.path,delta=sub(end,start);
 if(!finite(start)||!finite(end)||norm(delta)<1e-9)throw Error("Invalid physical endpoints");
 let n:Vec3,L:number,point:(s:number)=>Vec3,tangent:(s:number)=>Vec3;
 if(c.path.kind==="arc"){
   const {center_m:o,normal,sweep_rad:sweep}=c.path;if(!finite(o)||!finite(normal)||norm(normal)<1e-9||!Number.isFinite(sweep)||Math.abs(sweep)<1e-9||Math.abs(sweep)>Math.PI+1e-8)throw Error("Invalid circular arc definition");
   n=unit(normal);const r=sub(start,o),rv=cross(n,r),radius=norm(r);
   if(radius<1e-9||Math.abs(dot(r,n))>radius*1e-8||norm(sub(add(o,add(mul(r,Math.cos(sweep)),mul(rv,Math.sin(sweep)))),end))>radius*1e-8)throw Error("Physical arc endpoint mismatch");
   L=radius*Math.abs(sweep);point=s=>add(o,add(mul(r,Math.cos(sweep*s/L)),mul(rv,Math.sin(sweep*s/L))));tangent=s=>mul(add(mul(r,-Math.sin(sweep*s/L)),mul(rv,Math.cos(sweep*s/L))),sweep/L);
 }else{
   L=norm(delta);const t=unit(delta);n=unit(cross(t,Math.abs(t[2])<.9?[0,0,1]:[0,1,0]));point=s=>add(start,mul(t,s));tangent=()=>t;
 }
 const qAt=(s:number)=>add(add(c.uniform_load_n_per_m,mul(c.load_linear_n_per_m??[0,0,0],s/L)),mul(c.load_quadratic_n_per_m??[0,0,0],(s/L)**2));
 const C=matrix(6,6),free=zeros(6);
 quad(0,L,(s,weight)=>{
   const od=c.od_m+(endOd-c.od_m)*s/L,wall=c.wall_m+(endWall-c.wall_m)*s/L,id=od-2*wall;
   const A=Math.PI/4*(od**2-id**2),I=Math.PI/64*(od**4-id**4),ea=c.youngs_modulus_pa*A,eiy=c.youngs_modulus_pa*I/c.out_of_plane_flexibility,eiz=c.youngs_modulus_pa*I/c.in_plane_flexibility,gj=c.shear_modulus_pa*2*I/c.torsion_flexibility;
   const pos=point(s),t=tangent(s),y=cross(n,t),arm=sub(end,pos);
   const compliance=(a:number[],b:number[])=>dot(v(a,0),t)*dot(v(b,0),t)/ea+dot(v(a,3),y)*dot(v(b,3),y)/eiy+dot(v(a,3),n)*dot(v(b,3),n)/eiz+dot(v(a,3),t)*dot(v(b,3),t)/gj;
   const loads=Array.from({length:6},(_,i)=>{const a=zeros(6);a[i]=1;return w(v(a,0),add(v(a,3),cross(arm,v(a,0))));});
   let md:Vec3=[0,0,0],fd:Vec3=[0,0,0];quad(s,L,(z,q)=>{const f=qAt(z);fd=add(fd,mul(f,q));md=add(md,mul(cross(sub(point(z),pos),f),q));});const dist=w(fd,md);
   for(let i=0;i<6;i++){free[i]+=weight*(compliance(loads[i],dist)+dot(v(loads[i],0),t)*c.uniform_axial_strain);for(let j=0;j<=i;j++)C[i][j]+=weight*compliance(loads[i],loads[j]);}
 });
 for(let i=0;i<6;i++)for(let j=0;j<i;j++)C[j][i]=C[i][j];
 const k=inverse(C),B=matrix(6,12);for(let i=0;i<6;i++){B[i][i]=-1;B[i][i+6]=1;if(i<3)for(let j=0;j<3;j++){const e=zeros(3) as Vec3;e[j]=1;B[i][3+j]=cross(delta,e)[i];}}
 const K=matrix(12,12);for(let i=0;i<12;i++)for(let j=0;j<12;j++)for(let a=0;a<6;a++)for(let b=0;b<6;b++)K[i][j]+=B[a][i]*k[a][b]*B[b][j];
 const tip=k.map(row=>row.reduce((p,x,j)=>p+x*free[j],0)),load=Array.from({length:12},(_,i)=>tip.reduce((p,x,a)=>p+B[a][i]*x,0));
 let mr:Vec3=[0,0,0],fr:Vec3=[0,0,0];quad(0,L,(s,w)=>{const f=qAt(s);fr=add(fr,mul(f,w));mr=add(mr,mul(cross(sub(point(s),start),f),w));});
 const resultant=w(fr,mr);for(let i=0;i<6;i++)load[i]+=resultant[i];
 return {physical_length_m:L,flexibility:C,global_stiffness:K,equivalent_load:load,free_tip_motion:free,uniform_load_resultant:resultant};
}
export async function solvePhysicalMemberCandidateWasm(c:PhysicalPipeMemberSpec):Promise<PhysicalPipeMemberResult>{
 const wasm=await import("./wasm-pkg-seq/fea_kernel_rs.js");await wasm.default();
 return wasm.run_physical_pipe_member_candidate_wasm(c) as PhysicalPipeMemberResult;
}
