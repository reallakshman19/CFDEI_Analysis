import {allowsShift,tangentOffsets} from "./thermalTangent";
import {dot3,unit3,plus,minus,times,type PipeStressCaseResult as Case,type NonlinearPipeStressResult as Native,
 type Vec3} from "@g3d/core-contracts";
import {addPoint,pressureReceipt} from "./thrust";
import type {assembly} from "./assembly";
import {finishService,restraintLaw} from "./serviceCases";
type Input=ReturnType<typeof assembly>;
type Deck=Input["deck"];

// A completely free side can move by the stress-free
// chord increment, with no rotation change and no work at any restraint.
function freeSide(deck:Deck,skip:number){
 const e=deck.elements[skip],graph=deck.nodesM.map(()=>[] as number[]);
 const link=(a:number,b:number)=>{graph[a].push(b);graph[b].push(a);};
 deck.elements.forEach((m,i)=>{if(i!==skip)link(m.startNode,m.endNode);});
 [...deck.rigidBodies??[],...deck.kinematicLinks??[],...deck.junctions??[]].forEach(m=>link(m.startNode,m.endNode));
 for(const [node,other] of [[e.endNode,e.startNode],[e.startNode,e.endNode]]){
   const component=new Set([node]);
   for(const i of component)graph[i].forEach(j=>component.add(j));
   const chord=minus(deck.nodesM[node],deck.nodesM[other]);
   if(component.has(other)||![...component].every(j=>allowsShift(deck,j,chord)))continue;
   return {nodes:[...component],chord};
 }
 return undefined;
}

export function simultaneous(data:Input,point?:import("./supportSweep").Step,history=false){
 const {deck,thrust}=data;
 if(!thrust||deck.elements.some(e=>e.pressurePa!==0)||!deck.thermalAlphaPerK)throw Error("Review service inputs.");
 const combined:Deck={...deck,occasionalForces:[],elements:deck.elements.map(e=>({...e,deltaTempC:0}))};
 if(point){
   const i=deck.reviewedSource!.nodeIds.indexOf(point.port);
   if(i<0||!point.forceN.every(Number.isFinite))throw Error("Check sweep port or force.");
   if(!history&&deck.supports.some(s=>s.kind==="rest_y"&&s.frictionMu!==0))
     throw Error("Friction memory is outside an independent static sweep. Use the simultaneous path for friction.");
   addPoint(combined,i,point.forceN);
 }
 for(const f of data.actions?.loads??[])addPoint(combined,f.nodeIndex,f.forceN);
 const baseline=combined.occasionalForces!.map(f=>({...f}));
 for(const f of thrust.faces)if(!f.external)addPoint(combined,f.nodeIndex,f.forceN);
 const pressure=pressureReceipt(combined,thrust.faces,baseline);
 const shifts=deck.nodesM.map(():Vec3=>[0,0,0]);
 const tangents:ReturnType<typeof tangentOffsets>[]=[];
 deck.elements.forEach((e,i)=>{
   const strain=deck.thermalAlphaPerK!*e.deltaTempC;
   if(!strain||!e.physicalArc)return;
   const free=freeSide(deck,i);
   if(free){
     free.nodes.forEach(j=>shifts[j]=plus(shifts[j],times(free.chord,strain)));
   }else{
     const change=tangentOffsets(deck,i,strain);
     shifts[e.startNode]=plus(shifts[e.startNode],change.start);
     shifts[e.endNode]=plus(shifts[e.endNode],change.end);
     tangents.push(change);
   }
 });
 const axial=deck.elements.map((e,i)=>{
   const strain=deck.thermalAlphaPerK!*e.deltaTempC;
   if(e.physicalArc)return 0;
   const jump=minus(shifts[e.endNode],shifts[e.startNode]);
   if(!strain&&!Math.hypot(...jump))return 0;
   if(e.fittingKind!=="straight")throw Error("Review thermal strain basis for "+e.id);
   const chord=minus(deck.nodesM[e.endNode],deck.nodesM[e.startNode]),axis=unit3(chord);
   const along=dot3(jump,axis);
   if(Math.hypot(...minus(jump,times(axis,along)))>1e-10)throw Error("Non-axial thermal offset at "+e.id);
   const force=deck.youngsModulusPa*data.members[i].areaM2*(strain-along/Math.hypot(...chord));
   addPoint(combined,e.startNode,times(axis,-force));
   addPoint(combined,e.endNode,times(axis,force));
   return force;
 });
 return {combined,pressure,axial,shifts,tangents,...point?{point}:{}};
}

export function recoverSimultaneous(data:Input,result:Native,loads:ReturnType<typeof simultaneous>,history=false){
 const {deck}=data,c=result.caseResults?.find(v=>v.caseId==="OCC");
 if(!result.susConverged||!result.occConverged||!c)throw Error("Simultaneous load path did not converge.");
 if(c.nodeDofs.length!==deck.nodesM.length||c.supportReactions.length!==deck.supports.length||
    c.memberEndForces.length!==deck.elements.length||(c.rigidBodyPortLoads?.length??0)!==(deck.rigidBodies?.length??0))
   throw Error("Missing simultaneous response.");
 const nodeDofs=c.nodeDofs.map((r,i)=>{
   if(r.length!==6||!r.every(Number.isFinite))throw Error("Missing motion.");
   return r.map((u,k)=>k<3?u+loads.shifts[i][k]:u);
 });
 const memberEndForces=c.memberEndForces.map((m,i)=>{
   if(m.elementId!==deck.elements[i].id||m.localEndForces.length!==12||!m.localEndForces.every(Number.isFinite))
     throw Error("Member order or force mismatch.");
   const localEndForces=m.localEndForces.slice();
   // Remove the initial-strain equivalent pair from the native resisting forces.
   localEndForces[0]+=loads.axial[i];localEndForces[6]-=loads.axial[i];
   return {...m,localEndForces};
 });
 const supportReactions=c.supportReactions.map((r,i)=>{
   const s=deck.supports[i],dofs=nodeDofs[s.nodeIndex],f=r.forceN;
   if(r.nodeIndex!==s.nodeIndex||r.supportIndex!==i||!f.every(Number.isFinite)||!r.momentNm.every(Number.isFinite))
     throw Error("Support order or wrench mismatch.");
   if(history&&(s.kind==="rest_y"||s.kind==="limit_stop")){
     const axis:Vec3=s.kind==="rest_y"?[0,-1,0]:s.direction;
     const travel=dot3(axis,dofs.slice(0,3) as Vec3);
     const normal=Math.max(0,travel-(s.kind==="rest_y"?s.gapM:s.posGapM))*s.stiffnessNm!;
     const tangent=Math.hypot(...plus(f,times(axis,normal))),limit=Number(data.inputs.friction)*normal;
     const tol=1e-4+1e-6*normal;
     if(Math.abs(dot3(axis,f)+normal)>tol||tangent>limit+tol||Math.hypot(...r.momentNm)>tol||
       (r.status==="SLIDING"&&Math.abs(tangent-limit)>tol))throw Error("Sequential reaction mismatch.");
     return {...r,law:{normal,tangent,limit},sourceId:deck.reviewedSource!.supportRecordIds[i]};
   }
   if(s.kind==="rest_y"&&s.frictionMu>0){
     const normal=Math.max(0,-dofs[1]-s.gapM)*s.stiffnessNm!;
     const tangent=Math.hypot(f[0],f[2]),limit=s.frictionMu*normal;
     const tol=1e-4+1e-6*normal;
     if(Math.abs(normal-f[1])>tol||tangent>limit+tol||Math.hypot(...r.momentNm)>tol||
        (r.status==="SLIDING"&&Math.abs(tangent-limit)>tol))throw Error("Friction cone or clearance mismatch.");
     return {...r,law:{normal,tangent,limit},sourceId:deck.reviewedSource!.supportRecordIds[i]};
   }
   return {...r,law:restraintLaw(s,dofs,f,r.momentNm),sourceId:deck.reviewedSource!.supportRecordIds[i]};
 });
 for(const [i,w] of (c.rigidBodyPortLoads??[]).entries()){
   const b=deck.rigidBodies![i];
   if(w.bodyId!==b.id||b.startNode!==w.startNode||b.endNode!==w.endNode||
      !(w.forceRelative<=1e-5&&w.momentRelative<=1e-5))throw Error("Rigid port equilibrium mismatch.");
 }
 const fields:Case={...c,caseId:"SERVICE",nodeDofs,memberEndForces,supportReactions};
 const solution=finishService(data,fields,true);
 if(loads.tangents.length)solution.scope="Restrained bend expansion resolved along adjoining tangents. Elastic end moments remain in the curved member. No pressure stiffening or code utilization.";
 return loads.point?{...solution,formula:"W + T + P + point force · independent equilibrium"}:solution;
}
