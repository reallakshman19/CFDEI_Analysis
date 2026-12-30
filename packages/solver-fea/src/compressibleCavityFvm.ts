import type {BarotropicCavityMaterial,CompressibleCavityControlReceipt,CompressibleCavityControlSpec,PlanarCondensationControlSpec,RadialCollapseControlSpec} from "@g3d/core-contracts";

const finite=(v:number)=>Number.isFinite(v);
type State={rho:Float64Array;m:Float64Array};
type Grid={faces:number[];centres:number[];area:number[];volume:number[];radial:boolean};
interface Primitive {rho:number;u:number;p:number;c:number}
const clamp01=(x:number)=>Math.max(0,Math.min(1,x));
const minmod=(a:number,b:number)=>a*b>0?Math.sign(a)*Math.min(Math.abs(a),Math.abs(b)):0;

function material(m:BarotropicCavityMaterial){
 if(!m||!Object.values(m).every(finite)||m.liquidDensityKgM3<500||m.liquidDensityKgM3>2000||
 m.vaporDensityKgM3<.001||m.vaporDensityKgM3>=m.liquidDensityKgM3*.05||m.vaporPressurePa<=0||
 m.liquidSoundMs<500||m.liquidSoundMs>3000||m.mixtureSoundMs<.1||m.mixtureSoundMs>50)throw Error("Explicit bounded isothermal barotropic material required.");
 const {liquidDensityKgM3:rl,vaporDensityKgM3:rv,vaporPressurePa:pv,liquidSoundMs:cl,mixtureSoundMs:cm}=m;
 const cv=Math.sqrt(pv/rv),pl=pv+cm*cm*(rl-rv);
 // Piecewise continuous monotonic p(rho), prescribed low equilibrium mixture stiffness.
 // This is a regularized isothermal closure, not a thermodynamic flashing equation of state.
 const p=(rho:number)=>rho<rv?pv*rho/rv:rho<rl?pv+cm*cm*(rho-rv):pl+cl*cl*(rho-rl);
 const c=(rho:number)=>rho<rv?cv:rho<rl?cm:cl;
 const inv=(pAbs:number)=>pAbs<pv?rv*pAbs/pv:pAbs<pl?rv+(pAbs-pv)/(cm*cm):rl+(pAbs-pl)/(cl*cl);
 return {rl,rv,pv,pl,cl,p,c,inv,alpha:(rho:number)=>clamp01((rl-rho)/(rl-rv))};
}
type Eos=ReturnType<typeof material>;
function makeGrid(faces:number[],radial:boolean):Grid{
 const centres=faces.slice(1).map((x,i)=>(x+faces[i])*.5);
 // Common 4*pi cancels in the spherical balance; actual volumes restored for mass receipt.
 const area=faces.map(x=>radial?4*Math.PI*x*x:1);
 const volume=faces.slice(1).map((x,i)=>radial?4*Math.PI*(x**3-faces[i]**3)/3:x-faces[i]);
 return {faces,centres,area,volume,radial};
}
function prim(rho:number,m:number,e:Eos):Primitive{
 const u=m/rho,p=e.p(rho),c=e.c(rho);
 if(!(rho>0&&p>0&&finite(u)&&finite(p)))throw Error("Non-positive or nonfinite compressible FV state; refine or change physical inputs.");
 return {rho,u,p,c};
}
function flux(a:Primitive,b:Primitive):[number,number]{
 const s=Math.max(Math.abs(a.u)+a.c,Math.abs(b.u)+b.c);
 const m=a.rho*a.u,n=b.rho*b.u;
 return [.5*(m+n-s*(b.rho-a.rho)),.5*(m*a.u+a.p+n*b.u+b.p-s*(n-m))];
}
function advance(grid:Grid,q:State,e:Eos,dt:number,left:Primitive,right:Primitive,high:boolean){
 const n=q.rho.length,pr=Array.from(q.rho,(r,i)=>prim(r,q.m[i],e));
 const sr=new Float64Array(n),su=new Float64Array(n);
 if(high)for(let i=1;i<n-1;i++){
  const x=grid.centres, a=pr[i-1],b=pr[i],c=pr[i+1];
  sr[i]=minmod((b.rho-a.rho)/(x[i]-x[i-1]),(c.rho-b.rho)/(x[i+1]-x[i]));
  su[i]=minmod((b.u-a.u)/(x[i]-x[i-1]),(c.u-b.u)/(x[i+1]-x[i]));
 }
 const edge=(i:number,j:number)=>{const dx=grid.faces[j]-grid.centres[i],r=pr[i].rho+dx*sr[i];return prim(r,r*(pr[i].u+dx*su[i]),e);};
 const fm=new Float64Array(n+1),fq=new Float64Array(n+1);
 for(let i=0;i<=n;i++){
  const a=i===0?(grid.radial?{...pr[0],u:-pr[0].u}:left):edge(i-1,i);
  const b=i===n?right:edge(i,i);
  const [mass,mom]=flux(a,b);fm[i]=mass*grid.area[i];fq[i]=mom*grid.area[i];
 }
 const rho=new Float64Array(n),m=new Float64Array(n);let src=0;
 for(let i=0;i<n;i++){
  // Exact discrete geometric cancellation for constant pressure and zero velocity.
  const sm=grid.radial?pr[i].p*(grid.area[i+1]-grid.area[i]):0;
  src+=sm;
  rho[i]=q.rho[i]-dt*(fm[i+1]-fm[i])/grid.volume[i];
  m[i]=q.m[i]-dt*(fq[i+1]-fq[i]-sm)/grid.volume[i];
  if(!(rho[i]>0&&finite(m[i])))return null;
 }
 return {state:{rho,m},massRate:fm[0]-fm[n],momentumRate:fq[0]-fq[n]+src};
}
function totals(g:Grid,q:State){let m=0,j=0;for(let i=0;i<q.rho.length;i++){m+=q.rho[i]*g.volume[i];j+=q.m[i]*g.volume[i];}return [m,j];}
function probe(g:Grid,q:State,e:Eos,x:number){
 let i=g.centres.findIndex(v=>v>=x);if(i<=0)i=i<0?g.centres.length-1:0;
 if(i===0||x>=g.centres[i])return prim(q.rho[i],q.m[i],e);
 const f=(x-g.centres[i-1])/(g.centres[i]-g.centres[i-1]);
 const rho=q.rho[i-1]*(1-f)+q.rho[i]*f,m=q.m[i-1]*(1-f)+q.m[i]*f;
 return prim(rho,m,e);
}
function cavityRadius(g:Grid,q:State,e:Eos){
 let v=0;for(let i=0;i<q.rho.length;i++)v+=e.alpha(q.rho[i])*g.volume[i];
 return Math.cbrt(3*v/(4*Math.PI));
}
function front(g:Grid,q:State,e:Eos,a1:number,a2:number){
 // Integral of density-derived vapour reduction; equivalent discontinuity position,
 // independent of an arbitrary threshold or a picked cell.
 let x=0;for(let i=0;i<q.rho.length;i++)x+=(a1-e.alpha(q.rho[i]))/(a1-a2)*g.volume[i];return x;
}
function integrate(g:Grid,initial:State,e:Eos,left:Primitive,right:Primitive,cfl:number,end:number,probes:number[],s:CompressibleCavityControlSpec){
 let q=initial,t=0,steps=0,maxCFL=0,dm=0,dj=0,scaleJ=0;const base=totals(g,q);
 const history:CompressibleCavityControlReceipt["history"]=[];
 function record(){const v=probes.map(p=>probe(g,q,e,p));history.push({timeS:t,absolutePressurePa:v.map(p=>p.p),vaporFraction:v.map(p=>e.alpha(p.rho)),
  radiusM:s.kind==="RADIAL_CAVITY"?cavityRadius(g,q,e):null,frontM:s.kind==="PLANAR_FRONT"?front(g,q,e,s.preVoid,s.postVoid):null});}
 record();
 for(let k=1;k<=160;k++){
  const target=end*k/160;
  while(t<target-1e-15*end){
   let min=Infinity;
   for(let i=0;i<q.rho.length;i++){
    const a=prim(q.rho[i],q.m[i],e),metric=2*g.volume[i]/(g.area[i]+g.area[i+1]);
    min=Math.min(min,metric/(Math.abs(a.u)+a.c));
   }
   const dt=Math.min(target-t,cfl*min);
   if(!(dt>0&&finite(dt))||++steps>300000)throw Error("FV control exceeded bounded step budget.");
   // SSP RK2 and limited linear reconstruction; if positivity fails, retry both stages
   // first-order. No density clipping and no unreported mass modification.
   let a=advance(g,q,e,dt,left,right,true),b=a&&advance(g,a.state,e,dt,left,right,true);
   if(!a||!b){a=advance(g,q,e,dt,left,right,false);b=a&&advance(g,a.state,e,dt,left,right,false);}
   if(!a||!b)throw Error("Positive-state FV retry failed.");
   const old=q,n=q.rho.length,next={rho:new Float64Array(n),m:new Float64Array(n)};
   for(let i=0;i<n;i++){next.rho[i]=.5*(old.rho[i]+b.state.rho[i]);next.m[i]=.5*(old.m[i]+b.state.m[i]);}
   const rate=.5*(a.momentumRate+b.momentumRate);
   dm+=dt*.5*(a.massRate+b.massRate);dj+=dt*rate;scaleJ+=dt*Math.abs(rate);
   q=next;t+=dt;maxCFL=Math.max(maxCFL,dt/min);
  }
  record();
 }
 const final=totals(g,q);
 return {history,steps,maxCFL,massClosureRelative:Math.abs(final[0]-base[0]-dm)/Math.max(1e-30,base[0],Math.abs(dm)),
 momentumClosureRelative:Math.abs(final[1]-base[1]-dj)/Math.max(1e-30,Math.abs(base[1]),scaleJ)};
}
function planar(s:PlanarCondensationControlSpec,e:Eos):CompressibleCavityControlReceipt{
 if(!finite(s.lengthM)||s.lengthM<.1||s.lengthM>10||!Number.isInteger(s.cells)||s.cells<40||s.cells>640||
 !finite(s.initialFrontM)||s.initialFrontM/s.lengthM!==.25||s.cells%4!==0||
 !finite(s.preVoid)||!finite(s.postVoid)||s.postVoid<.05||s.preVoid>.9||s.preVoid-s.postVoid<.15)throw Error("Bounded planar front: aligned x=L/4, two distinct vapour fractions, 40–640 cells divisible by four.");
 const pre=e.rl-(e.rl-e.rv)*s.preVoid,post=e.rl-(e.rl-e.rv)*s.postVoid;
 const dp=e.p(post)-e.p(pre);
 const speed=Math.sqrt(dp*post/(pre*(post-pre))),postU=speed*(1-pre/post);
 const a=prim(post,post*postU,e),b=prim(pre,0,e),g=makeGrid(Array.from({length:s.cells+1},(_,i)=>s.lengthM*i/s.cells),false);
 const q={rho:Float64Array.from(g.centres,x=>x<s.initialFrontM?post:pre),m:Float64Array.from(g.centres,x=>x<s.initialFrontM?post*postU:0)};
 const end=s.lengthM*.65/speed,probes=[s.lengthM*.5,s.lengthM*.75],r=integrate(g,q,e,a,b,s.cfl,end,probes,s);
 const expected=probes.map(x=>(x-s.initialFrontM)/speed),calculated:number[]=[];
 for(let j=0;j<probes.length;j++){
  const p50=e.p(pre)+dp*.5;
  const k=r.history.findIndex(x=>x.absolutePressurePa[j]>=p50);
  if(k<1)throw Error("FV compression front did not reach reviewed probe.");
  const t0=r.history[k-1],t1=r.history[k],f=(p50-t0.absolutePressurePa[j])/(t1.absolutePressurePa[j]-t0.absolutePressurePa[j]);
  calculated.push(t0.timeS+f*(t1.timeS-t0.timeS));
 }
 const errorPct=calculated.map((x,i)=>100*Math.abs(x/expected[i]-1));
 // Probe post-front amplitude and mass/momentum closure are distinct from the imposed
 // analytic shock state. Only compare the first already-passed probe at final time.
 const calcDp=r.history.at(-1)!.absolutePressurePa[0]-e.p(pre);expected.push(dp);calculated.push(calcDp);errorPct.push(100*Math.abs(calcDp/dp-1));
 const within=errorPct.every(x=>x<=5)&&r.massClosureRelative<1e-9&&r.momentumClosureRelative<1e-9;
 return {...r,method:"SYMMETRY_BAROTROPIC_CONSERVATIVE_FVM",status:within?"WITHIN_CONTROL_ONLY":"HOLD_CONTROL_DISCREPANCY",
  source:structuredClone(s),cells:s.cells,probesM:probes,reference:{method:"Independent mass/momentum Rankine–Hugoniot planar shock",quantity:"Probe arrival times (s), pressure jump (Pa)",expected,calculated,errorPct},
  limitations:["Prescribed analytic discontinuity travels; it is not natural cloud formation or collapse.","Isothermal prescribed barotropic pressure-density closure; no heat/latent-energy transport or source-calibrated cavitation EOS.","Two local pressure probes under planar symmetry; no wall traction, vector resultant, or structural load."]};
}
/** Integral of incompressible Rayleigh collapse. Substitute R/R0=1-z² to remove the integrable singularity. */
function rayleighTime(ratio:number,r0:number,rl:number,dp:number){
 const zmax=Math.sqrt(1-ratio),n=400,dz=zmax/n;
 const f=(z:number)=>{if(z===0)return 2/Math.sqrt(3);const r=1-z*z;return 2*z*Math.sqrt(r**3/(1-r**3));};
 let sum=f(0)+f(zmax);for(let i=1;i<n;i++)sum+=(i%2?4:2)*f(i*dz);
 return r0*Math.sqrt(3*rl/(2*dp))*sum*dz/3;
}
function radial(s:RadialCollapseControlSpec,e:Eos):CompressibleCavityControlReceipt{
 if(!finite(s.initialRadiusM)||s.initialRadiusM<.0001||s.initialRadiusM>.005||
 !finite(s.ambientPressurePa)||s.ambientPressurePa<e.pl+30000||s.ambientPressurePa>e.pl+300000||
 !Number.isInteger(s.cellsPerRadius)||s.cellsPerRadius<8||s.cellsPerRadius>48)throw Error("Bounded radial cavity control requires explicit pressure difference, radius and 8–48 radial cells per initial radius.");
 const R=s.initialRadiusM,dr=R/s.cellsPerRadius,faces=Array.from({length:2*s.cellsPerRadius+1},(_,i)=>i*dr);
 let h=dr;
 // Grade away from the cavity to move the boundary outside the control window.
 while(faces.at(-1)!<300*R){h*=1.09;faces.push(faces.at(-1)!+h);}
 const g=makeGrid(faces,true),rb=e.inv(s.ambientPressurePa),reservoir=prim(rb,0,e);
 const q={rho:Float64Array.from(g.centres,r=>r<R?e.rv:rb),m:new Float64Array(g.centres.length)};
 const tref=rayleighTime(0,R,e.rl,s.ambientPressurePa-e.pv),end=tref,probes=[2*R,3*R];
 const r=integrate(g,q,e,reservoir,reservoir,s.cfl,end,probes,s);
 const radiusComparison=[.2,.4,.6,.8].map(f=>{
  const point=r.history[Math.round(f*160)],t=point.timeS;
  let lo=0,hi=1;for(let k=0;k<50;k++){const mid=(lo+hi)*.5;if(rayleighTime(mid,R,e.rl,s.ambientPressurePa-e.pv)>t)lo=mid;else hi=mid;}
  const ref=R*(lo+hi)*.5,calc=point.radiusM!;
  return {timeS:t,rayleighRadiusM:ref,calculatedRadiusM:calc,errorPct:100*Math.abs(calc/ref-1)};
 });
 return {...r,method:"SYMMETRY_BAROTROPIC_CONSERVATIVE_FVM",status:"EXPLORATORY_COLLAPSE_HOLD",source:structuredClone(s),cells:g.centres.length,probesM:probes,radiusComparison,
  reference:{method:"Incompressible inviscid Rayleigh radius-time integral (different physics)",quantity:"Cavity radius (m) at common time",
   expected:radiusComparison.map(x=>x.rayleighRadiusM),calculated:radiusComparison.map(x=>x.calculatedRadiusM),errorPct:radiusComparison.map(x=>x.errorPct)},
  limitations:["Numerical cavity implosion from an initially pure vapour sphere and pressurized surrounding liquid; exact spherical symmetry only.","Isothermal low-stiffness barotropic closure, not a calibrated thermal phase-change or bubble-population model. Rayleigh comparison is a control, not a finite-compressibility oracle.","Grid-sensitive near-collapse pressure not qualified; probes measure local calculated pressure, not wall traction or a measured venturi response."]};
}
export function solveCompressibleCavityControl(s:CompressibleCavityControlSpec):CompressibleCavityControlReceipt{
 if(!s||!finite(s.cfl)||s.cfl<.1||s.cfl>.4)throw Error("Explicit bounded CFL 0.1–0.4 required.");
 const e=material(s.material);
 if(s.kind==="PLANAR_FRONT")return planar(s,e);
 if(s.kind==="RADIAL_CAVITY")return radial(s,e);
 throw Error("Unknown compressible cavity symmetry control.");
}
