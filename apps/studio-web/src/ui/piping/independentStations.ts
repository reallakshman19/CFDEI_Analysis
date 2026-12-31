import type {Tee} from "./toeDistance";

export type StationPair={angle:number;side:"branch"|"header";positionsM?:number[][];rawMPa?:number[]};
export function physicalDeck(d:Tee["deck"]){
 const {mesh,relativeRotation,rightHand,branchAspectLimit,weldSubdivisions,...rest}=d;
 const {nCirc,nEnd,nBranch,nRings,nBack,...sizes}=mesh;
 // Opposite port signs represent the same physical case only at zero moment.
 return {...rest,mesh:sizes,rightHand:d.branchMomentNm.some(x=>x!==0)?!!rightHand:false};
}
export function verifyCoordinates(d:Tee["deck"],sample:StationPair){
 const {positionsM,angle,side,rawMPa}=sample;
 if(!Array.isArray(positionsM)||positionsM.length!==2||!Array.isArray(rawMPa)||rawMPa.length!==2||
   rawMPa.some(x=>!Number.isFinite(x)||x<0))throw Error("Missing independent corners or coordinates.");
 const m=d.mesh,R=(m.headerOdMm-m.headerWallMm)/2000,r=(m.branchOdMm-m.branchWallMm)/2000;
 const a=angle*Math.PI/180,phi=Math.asin(r*Math.sin(a)/R);
 const u=Math.cos(a),v=Math.sin(a)*Math.cos(phi),norm=Math.hypot(u,v);
 for(const [i,p] of positionsM.entries()){
   const s=(i?1:.4)*(side==="branch"?m.branchWallMm:m.headerWallMm)/1000;
   const x=r*u,y=R*Math.cos(phi),z=r*Math.sin(a),f=phi+s*v/(R*norm);
   const expected=side==="branch"?[x,y+s,z]:[x+s*u/norm,R*Math.cos(f),R*Math.sin(f)];
   if(!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)||
     !(Math.hypot(...expected.map((x,j)=>x-p[j]))<=.01*s))throw Error("Independent station outside 1% coordinate tolerance.");
 }
}
