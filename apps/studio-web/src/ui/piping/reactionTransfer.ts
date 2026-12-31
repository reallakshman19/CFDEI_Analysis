import {minus,cross3,plus,times,type Vec3} from "@g3d/core-contracts";
import type {Tee} from "./toeDistance";

// The shell supplies support-on-pipe moments about the branch cap.
// Transport first, then reverse the complete wrench for the adjacent body.
export function transferEnds(level:Tee){
 const {appliedCap,signed}=level.result;
 if(!appliedCap||!signed?.ends)return;
 return signed.ends.map(e=>{
   const pointM:Vec3=[e.side*level.deck.mesh.headerLengthM/2,0,0];
   const arm=minus(pointM,appliedCap.originM);
   const local=minus(e.momentNm,cross3(arm,e.forceN));
   const forceN=times(e.forceN,-1),momentNm=times(local,-1);
   return {side:e.side,pointM,forceN,momentNm,atCapNm:plus(momentNm,cross3(arm,forceN))};
 });
}
