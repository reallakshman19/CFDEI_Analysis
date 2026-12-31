import {cross3,dot3,minus,plus,times,unit3,type Vec3 as V,
 type TeeSignedStation,type TeeSubmodelStaticRequest} from "@g3d/core-contracts";
import {faceGradients} from "./teeGradients";

type Sample={gapM:number;basis:number[][];ids:number[]};
type Packet={format:string;nodes:Record<string,{p:V;samples:Sample[]}>;meshHash:string;scriptHash:string;sourceHash:string};
const zero=():V=>[0,0,0];
const norm=(v:V)=>Math.hypot(...v);
/** Least squares on five equally spaced wall positions. Project out normal
 * extension. A drilling rotation cannot be measured along this line. */
export function fitDirector(u:V[],n:V,wall:number){
 if(!(wall>0)||!Number.isFinite(wall)||u.length!==5||u.some(v=>v.length!==3||!v.every(Number.isFinite))||
    Math.abs(norm(n)-1)>1e-8||!Number.isFinite(norm(n)))throw Error("Invalid wall line.");
 const mean=times(u.reduce(plus,zero()),.2);
 const slope=times(u.reduce((s,x,i)=>plus(s,times(minus(x,mean),i-2)),zero()),4/(10*wall));
 const rotation=cross3(n,slope);
 const at=(z:number)=>plus(mean,times(cross3(rotation,n),z));
 const residualM=Math.max(...u.map((v,i)=>norm(minus(v,at((i-2)*wall/4)))));
 return {u:mean,rotation,residualM,normalStrain:dot3(n,slope)};
}
export function headerMotion(deck:TeeSubmodelStaticRequest,stations:TeeSignedStation[],m:Packet,hash:string){
 if(m.format!=="header-five-SI-v1"||!hash||m.meshHash!==hash)throw Error("Check motion field and mesh identity.");
 const wall=deck.mesh.headerWallMm/1000;
 const load=[deck.internalPressurePa/1e6,...deck.branchMomentNm.map(v=>v/500)];
 const E=deck.youngsModulusPa/1e6;
 const rows=stations.filter(a=>a.side==="header"&&a.headerPatch).flatMap(a=>{
   const patch=a.headerPatch!,frame=a.cylinder!;
   let maxGapM=0;
   const mapped=new Map(patch.nodes.map(({id,p})=>{
     const node=m.nodes[id];
     if(!node||node.p.length!==3||!node.p.every(Number.isFinite)||norm(minus(node.p,p))>1e-9)
       throw Error("Header stencil differs. Rebuild the motion packet with the active shell mesh.");
     const n=unit3([0,p[1],p[2]]);
     const samples=node.samples.map(({gapM,basis,ids})=>{
       if(!Number.isFinite(gapM)||gapM<0||gapM>wall*.01||!ids.length||
         basis.length!==3||basis.some(v=>v.length!==4||!v.every(Number.isFinite)))
         throw Error("Invalid motion basis or wall location.");
       maxGapM=Math.max(maxGapM,gapM);
       return basis.map(v=>v.reduce((s,x,k)=>s+x*load[k],0)) as V;
     });
     return [id,{p,...fitDirector(samples,n,wall),samples}];
   }));
   const fitted=faceGradients(frame,a.node,patch.quads,i=>mapped.get(i)!,wall,E,deck.poissonsRatio).patch;
   const center=patch.nodes.find(v=>v.id===a.node)!,solid=mapped.get(a.node)!;
   const n=unit3([0,center.p[1],center.p[2]]);
   const rotation=minus(center.rotation,times(n,dot3(center.rotation,n)));
   return (["outer","inner"] as const).map(face=>{
     const z=face==="outer"?wall/2:-wall/2;
     const shellM=plus(center.u,times(cross3(rotation,n),z));
     const solidM=solid.samples[face==="outer"?4:0];
     const fitM=plus(solid.u,times(cross3(solid.rotation,n),z));
     // Replay actual face translations on the same quadratic stencil.
     // Keep the central co-rotation identical to the wall fit.
     const surface=faceGradients(frame,a.node,patch.quads,i=>{
       const v=mapped.get(i)!;
       const normal=unit3([0,v.p[1],v.p[2]]);
       return {p:plus(v.p,times(normal,z)),u:v.samples[face==="outer"?4:0],rotation:solid.rotation};
     },0,E,deck.poissonsRatio).patch.outer[2];
     return {surfaceMPa:surface,gauge:["header",a.angle,a.offset,face].join("/"),shellM,solidM,fitM,
       deltaM:norm(minus(shellM,solidM)),shellRotation:rotation,solidRotation:solid.rotation,
       deltaRad:norm(minus(rotation,solid.rotation)),maxGapM,fitResidualM:solid.residualM,
       shellMPa:a.gradients!.patch[face][2],recoveredMPa:fitted[face][2],gradient:fitted[face+"Gradient" as "outerGradient"|"innerGradient"]};
   });
 });
 if(rows.length!==32||new Set(rows.map(r=>r.gauge)).size!==32)throw Error("Expected 16 distinct header patches.");
 return {rows,hash,sourceHash:m.sourceHash,scriptHash:m.scriptHash};
}
