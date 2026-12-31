import {cross3,dot3,minus,plus,times,unit3,type Vec3 as V,type InstalledLayout,
 type NonlinearPipeStressSpec as Deck,type TeeSubmodelStaticRequest} from "@g3d/core-contracts";
import {sumWrench} from "./thrust";

type End={side:number;pointM:V;forceN:V;momentNm:V;atCapNm:V};
type Packet={deck:TeeSubmodelStaticRequest;frame:string;action:string;transfer:End[];
 source?:{network:string;revision:number;tee:string};units?:string};
const vec=(x:V)=>Array.isArray(x)&&x.length===3&&x.every(Number.isFinite);
const norm=(x:V)=>Math.hypot(...x);

export function mapPorts(layout:InstalledLayout,v:Record<string,string>){
 const body=layout.bodies.get(v.actionTee);
 if(body?.kind!=="tee"||layout.issues.length)throw Error("Select a dimensioned tee and review the installed geometry.");
 const packet:Packet=JSON.parse(v.actionFile);
 const {deck,frame,action,transfer,source,units}=packet;
 if(frame!=="tee"||action!=="on adjacent bodies"||!deck.borePressure||!deck.relativeRotation||!deck.rightHand||
   (units!==undefined&&units!=="m,N,Nm,Pa")||!vec(deck.branchMomentNm)||!Number.isFinite(deck.internalPressurePa)||deck.internalPressurePa<0||
   !Array.isArray(transfer)||transfer.length!==2||![-1,1].every(i=>transfer.some(t=>t.side===i)))
   throw Error("Use two opposite, right-handed joined-bore end actions in SI.");
 const [a,b,branch]=body.ports,m=deck.mesh;
 const pos=[a,b].find(p=>p.span===v.actionPlus);
 if(!pos)throw Error("Identify the positive X run span.");
 const neg=pos===a?b:a;
 const x=unit3(pos.outward),z=unit3(cross3(x,branch.outward)),y=cross3(z,x);
 const rotate=(u:V)=>plus(times(x,u[0]),plus(times(y,u[1]),times(z,u[2])));
 const center=body.center,capY=m.branchLengthM+(m.headerOdMm-m.headerWallMm)/2000;
 for(const p of body.ports){
   const run=p!==branch,L=run?m.headerLengthM/2:capY;
   const reach=norm(minus(p.point,center));
   if(p.odMm!==(run?m.headerOdMm:m.branchOdMm)||p.wallMm!==(run?m.headerWallMm:m.branchWallMm)||
     !(L>=reach&&L<=reach+layout.spans.get(p.span)!.length+1e-9))
     throw Error("Check shell bore, wall and available cut length at "+p.span);
 }
 const geometry=JSON.stringify([center,body.ports]);
 const ports=transfer.map(t=>{
   const p=t.side===1?pos:neg;
   if(![t.pointM,t.forceN,t.momentNm,t.atCapNm].every(vec)||
     norm(minus(t.pointM,[t.side*m.headerLengthM/2,0,0]))>1e-9||
     norm(minus(plus(t.momentNm,cross3(minus(t.pointM,[0,capY,0]),t.forceN)),t.atCapNm))>1e-6)
     throw Error("Cut origin or moment transport differs from the cap receipt.");
   const cutM=plus(center,rotate(t.pointM)),forceN=rotate(t.forceN);
   const momentNm=plus(rotate(t.momentNm),cross3(minus(cutM,p.point),forceN));
   return {side:t.side,id:body.node+"::"+p.span,span:p.span,cutM,pointM:p.point,forceN,momentNm};
 });
 // A pair on a rigid arm r reproduces the moment perpendicular to r.
 // Resolve the remaining parallel component with the non-collinear branch.
 const equivalents=ports.map(p=>({id:p.id,pointM:p.pointM,forceN:p.forceN}));
 let remaining=plus(ports[0].momentNm,ports[1].momentNm);
 for(const face of [pos,branch]){
   const r=minus(face.point,center),forceN=times(cross3(remaining,r),1/dot3(r,r));
   equivalents.push({id:body.node+"::"+face.span,pointM:face.point,forceN},{id:body.node,pointM:center,forceN:times(forceN,-1)});
   remaining=minus(remaining,cross3(r,forceN));
 }
 const applied=sumWrench(ports),check=sumWrench(equivalents);
 const errorN=norm(minus(check.forceN,applied.forceN)),errorNm=norm(minus(check.momentNm,applied.momentNm));
 if(!(errorN<1e-5&&errorNm<1e-5))throw Error("The tee arms cannot represent the mapped action.");
 return {source,caseRef:v.actionRef,tee:body.node,geometry,pressurePa:deck.internalPressurePa,
   branchMomentNm:deck.branchMomentNm,axes:[x,y,z],center,ports,equivalents,applied,errorN,errorNm};
}

export function appliedActions(layout:InstalledLayout,v:Record<string,string>,deck:Deck,pressurePa?:number){
 if(v.actionMode!=="apply")return;
 const mapped=mapPorts(layout,v);
 if(!v.actionRef?.trim()||mapped.geometry!==v.actionGeometry)throw Error("Review changed tee geometry or case reference before applying.");
 if(pressurePa!==mapped.pressurePa)throw Error("Shell gauge differs from this case. Use a matching pressure or clear the transfer.");
 const loads=mapped.equivalents.map(f=>{
   const nodeIndex=deck.reviewedSource!.nodeIds.indexOf(f.id);
   if(nodeIndex<0)throw Error("Missing physical port "+f.id);
   return {nodeIndex,forceN:f.forceN};
 });
 return {...mapped,loads};
}
