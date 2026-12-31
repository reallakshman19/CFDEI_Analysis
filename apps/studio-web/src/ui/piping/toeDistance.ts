import type {Level} from "./meshStudies";
export type Tee=Extract<Level,{kind:"tee"}>;

// Follow the actual mesh edges. Ring index is not a physical distance guarantee.
export function toeDistance({deck,result:r}:Tee){
 const depth=deck.weldSubdivisions??1,n=r.weldToeRing.length,c=r.nodeCoordsF32,q=r.quadConnU32;
 if(!n||r.polarHotspots.length!==n)throw Error("Missing toe ring.");
 const first=r.elemRegion.indexOf(2);
 return (["header","branch"] as const).flatMap(side=>{
   const header=side==="header",wall=header?deck.mesh.headerWallMm:deck.mesh.branchWallMm;
   return r.polarHotspots.map((h,i)=>{
     const samples=[{node:r.weldToeRing[i],mm:0,mpa:r.nodalVonMisesF32[r.weldToeRing[i]]/1e6}];
     for(let j=0;j<2*depth||samples[samples.length-1].mm<wall;j++){
       const k=(header?0:first)+j*n+i;
       const prev=samples[samples.length-1],a=prev.node,b=q[4*k+(header?3:1)];
       if(k>=r.elemRegion.length||r.elemRegion[k]!== (header?0:2)||q[4*k]!==a)
         throw Error("Unresolved radial mesh at "+side+" "+h.angleDeg+"°.");
       const mm=prev.mm+1000*Math.hypot(...[0,1,2].map(d=>c[3*a+d]-c[3*b+d]));
       const mpa=r.nodalVonMisesF32[b]/1e6;
       if(!(mm>prev.mm&&Number.isFinite(mpa)))throw Error("Invalid station.");
       samples.push({node:b,mpa,mm});
     }
     const at=(x:number)=>{
       const k=samples.findIndex(s=>s.mm>=x),a=samples[k-1],b=samples[k];
       return a.mpa+(b.mpa-a.mpa)*(x-a.mm)/(b.mm-a.mm);
     };
     const s04=at(.4*wall),s10=at(wall);
     return {side,angle:h.angleDeg,samples,wall,s04,s10,mpa:Math.max(s04,1.67*s04-.67*s10),
       ring04:samples[depth].mm/wall,ring10:samples[2*depth].mm/wall};
   });
 });
}
