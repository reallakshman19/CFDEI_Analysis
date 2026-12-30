import {dot3,minus,unit3,type PipingNetworkSpec as Net,type InstalledLayout} from "@g3d/core-contracts";
export type FlowKind="venturi"|"slug"|"laminar";
type Zone={id:string;lengthM:number;d1:number;d2:number};
const area=(d:number)=>Math.PI*d*d/4;

/** Resolve a directed chain from the actual inlet. Keep both reducer faces as section boundaries. */
export function domain(net:Net,l:InstalledLayout){
 if(l.issues.length)throw Error(l.issues[0].message);
 const from=new Map(net.segments.map(s=>[s.startNodeId,s])),to=new Set(net.segments.map(s=>s.endNodeId));
 const roots=net.nodes.filter(n=>!to.has(n.id));
 if(!net.segments.length||roots.length!==1||from.size!==net.segments.length||to.size!==net.segments.length)
   throw Error("Select a single directed flow path without loops or branches.");
 const inlet=roots[0].id,zones:Zone[]=[];
 let end=inlet;
 const origin=l.centers.get(inlet)!;
 const axis=unit3(minus(l.spans.get(from.get(inlet)!.id)!.b,origin));
 if(Math.abs(axis[1])>1e-7)throw Error("The control requires a horizontal run.");
 while(from.has(end)){
   const s=from.get(end)!,span=l.spans.get(s.id)!;
   const d=(s.outerDiameterMm-2*s.wallThicknessMm)*.001;
   if(dot3(axis,unit3(minus(span.b,span.a)))<.999999)throw Error("Use a straight coaxial run.");
   if(zones.length&&Math.abs(zones.at(-1)!.d2-d)>1e-9)throw Error("Dimension every bore change.");
   zones.push({id:s.id,lengthM:span.length,d1:d,d2:d});
   end=s.endNodeId;
   const b=l.bodies.get(end);
   if(b){
     if(b.kind!=="reducer"||b.offset)throw Error("Only concentric transitions have a supported flow section.");
     const [a,z]=b.ports;
     zones.push({id:end,lengthM:Math.hypot(...minus(z.point,a.point)),d1:d,d2:(z.odMm-2*z.wallMm)*.001});
   }
 }
 if(zones.length!==net.segments.length+l.bodies.size||net.nodes.some(n=>!["free","anchor","guide","reducer"].includes(n.kind)||n.sbc||n.thermowell||n.acousticSource||n.kind==="reducer"&&!l.bodies.has(n.id)))
   throw Error("Resolve branches, fittings or attached obstructions before the flow comparison.");
 return {network:net.id,origin,axis,inlet,outlet:end,walls:zones.map(z=>z.id),zones,lengthM:zones.reduce((a,z)=>a+z.lengthM,0)};
}
export type Domain=ReturnType<typeof domain>;
export const flowSettings={rho:["Liquid · kg/m³",1000],speed:["Inlet · m/s",1],mu:["Viscosity · Pa s",.001],
 gas:["Gas · kg/m³",1.2],jg:["Gas flux · m/s",1],jl:["Liquid flux · m/s",1],c0:["Distribution C0",1.2],
 drift:["Drift · m/s",.1],period:["Period · s",2],time:["Elapsed · s",1],amplitude:["Void amplitude",.1]} as const;
export type Params=Record<keyof typeof flowSettings,number>;
export const flowFields:Record<FlowKind,(keyof Params)[]>={
 venturi:["rho","speed"],slug:["rho","gas","jg","jl","c0","drift","period","time","amplitude"],laminar:["rho","speed","mu"]
};
export function evaluateFlow(d:Domain,k:FlowKind,n:number,p:Params){
 if(!Number.isSafeInteger(n)||n<2||n*d.zones.length>100000)throw Error("Choose at least two divisions and at most 100,000 total cells.");
 if(flowFields[k].some(key=>!Number.isFinite(p[key]))||p.rho<=0)throw Error("Check flow inputs.");
 const D=d.zones[0].d1,L=d.lengthM,A=area(D);
 if(k==="venturi"){
   const transitions=d.zones.filter(z=>z.d1!==z.d2);
   if(transitions.length!==2||transitions[0].d2>=D||Math.abs(d.zones.at(-1)!.d2-D)>1e-8||p.speed<=0)
     throw Error("Dimension a contraction and a recovery to the inlet bore.");
   let x=0;
   const m=p.rho*A*p.speed;
   const field=d.zones.flatMap((z,j)=>{
     const a=x;x+=z.lengthM;
     return Array.from({length:n+1},(_,i)=>{
       const diameterM=z.d1+(z.d2-z.d1)*i/n,speedMs=m/(p.rho*area(diameterM));
       return {id:z.id,xM:a+z.lengthM*i/n,diameterM,speedMs,deltaPa:p.rho*(p.speed**2-speedMs**2)/2,massKgS:p.rho*area(diameterM)*speedMs};
     }).slice(j?1:0);
   });
   const throat=field.reduce((a,b)=>b.diameterM<a.diameterM?b:a);
   return {kind:k,n,inKgS:m,outKgS:field.at(-1)!.massKgS,field,throat};
 }
 if(d.zones.some(z=>z.d1!==D||z.d2!==D))throw Error("Use a uniform bore for this comparison.");
 if(k==="laminar"){
   if(!(p.speed>0&&p.mu>0))throw Error("Use positive speed and viscosity.");
   // Radial FV momentum balance. March inward from no slip with half a cell at the wall.
   const dr=D/(2*n),q=p.speed*A;
   let u=0,sum=0;
   const rings=Array.from({length:n},(_,i)=>{
     const r=D/2-i*dr,areaM2=area(2*r)-area(2*(r-dr));
     u+=r*dr*(i===0?.5:1)/(2*p.mu);sum+=areaM2*u;
     return {radiusM:r-dr/2,areaM2,u};
   });
   const gradient=q/sum,deltaPa=-gradient*L,shearPa=-gradient*D/4;
   const field=rings.map(r=>({radiusM:r.radiusM,speedMs:r.u*gradient,areaM2:r.areaM2}));
   const outKgS=field.reduce((a,b)=>a+b.areaM2*b.speedMs*p.rho,0);
   return {kind:k,n,field,inKgS:p.rho*q,outKgS,Re:p.rho*D*p.speed/p.mu,q,deltaPa,shearPa,
     momentumN:field.reduce((a,b)=>a+b.areaM2*b.speedMs**2*p.rho,0),pressureN:-deltaPa*A,wallN:Math.PI*D*L*shearPa};
 }
 const mixture=p.jg+p.jl,frontMs=p.c0*mixture+p.drift,voidFraction=p.jg/frontMs;
 if(!(Math.min(p.gas,p.c0,p.jg,p.jl,p.period,frontMs)>0&&p.time>0&&p.amplitude>=0&&
    voidFraction>=p.amplitude&&voidFraction+p.amplitude<=1&&(voidFraction+p.amplitude)*frontMs<=mixture))
   throw Error("Check phase densities, fluxes, times and void range.");
 // Conservative upwind drift-flux transport. Liquid carries the remaining superficial volume flux.
 const dx=L/n,steps=Math.max(1,Math.ceil(frontMs*p.time/dx)),dt=p.time/steps,lambda=dt*frontMs/dx;
 if(steps*n>2e6)throw Error("Reduce the elapsed time or grid for interactive transport.");
 const train=(t:number)=>voidFraction+p.amplitude*Math.cos(2*Math.PI*t/p.period);
 const a=Array.from({length:n},(_,i)=>train(-(i+.5)*dx/frontMs));
 const mass=(v:number)=>(p.gas*v+p.rho*(1-v))*A*dx;
 const flux=(v:number)=>A*(p.gas*frontMs*v+p.rho*(mixture-frontMs*v));
 const inventory=()=>a.reduce((s,v)=>s+mass(v),0);
 const before=inventory();
 let incoming=0,outgoing=0;
 for(let j=0;j<steps;j++){
   const inlet=train((j+.5)*dt);
   incoming+=flux(inlet)/steps;outgoing+=flux(a[n-1])/steps;
   for(let i=n-1;i>=0;i--)a[i]+=lambda*((i?a[i-1]:inlet)-a[i]);
 }
 const storageKgS=(inventory()-before)/p.time;
 return {kind:k,n,steps,frontMs,voidFraction,frequencyHz:1/p.period,inKgS:incoming,outKgS:outgoing,storageKgS,
   field:a.map((voidFraction,i)=>({xM:dx*(i+.5),voidFraction}))};
}
