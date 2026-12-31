import type {TeeSignedStation} from "@g3d/core-contracts";
import type {Tee} from "./toeDistance";

export const weldWarning="Experimental weld stresses. Local shear can reverse sign. Verify against an independent solid before design or fatigue use.";

export function shearConflict(s:TeeSignedStation,face:"outer"|"inner",method:"director"|"patch"|"ring"){
 const range=s.cylinder?.[face];
 const recovery=method==="ring"?s.ring:s.gradients?.[method];
 if(!range||!recovery)return;
 const tau=recovery[face][2],lo=range.min[2],hi=range.max[2];
 if(!(tau*lo<0&&tau*hi<0))return;
 const g=face==="outer"?recovery.outerGradient:recovery.innerGradient;
 const sum=Math.abs(g[1])+Math.abs(g[2]);
 return {side:s.side,angle:s.angle,offset:s.offset,face,method,component:"AT",recoveredMPa:tau,
   minCornerMPa:lo,maxCornerMPa:hi,gamma:g[1]+g[2],cancellation:sum?1-Math.abs(g[1]+g[2])/sum:0};
}

// Local stress qualification is independent of section equilibrium.
// Include every available recovery in a full-face or whole-study file.
export function weldDisclosure(level:Tee,includeConflicts=false){
 const {deck,source,n,result}=level;
 const conflicts=includeConflicts&&result.signed?result.signed.stations.flatMap(s=>
   (["outer","inner"] as const).flatMap(f=>(["director","patch","ring"] as const)
    .flatMap(m=>{const c=shearConflict(s,f,m);return c?[c]:[];}))):undefined;
 return {scope:"local tee weld stresses",status:"experimental",warning:weldWarning,
   source:source??null,divisions:n,pressurePa:deck.internalPressurePa,
   momentNm:deck.branchMomentNm,convention:deck.rightHand?"right hand":"legacy port",
   axes:"A axial, T outward normal cross A",rawCornerConflicts:conflicts};
}
