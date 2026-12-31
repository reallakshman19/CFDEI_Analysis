import {cross3,minus,plus,times,unit3,type Vec3 as V,type PipingNetworkSpec as Net,
  type NonlinearPipeStressSpec as Deck,type InstalledLayout,type PipeStressCaseResult} from "@g3d/core-contracts";

export function addPoint(deck:Deck,nodeIndex:number,forceN:V){
 const loads=deck.occasionalForces??(deck.occasionalForces=[]);
 const point=loads.find(q=>q.nodeIndex===nodeIndex);
 if(point)point.forceN=plus(point.forceN,forceN);
 else loads.push({nodeIndex,forceN});
}

type Load={pointM:V;forceN:V;momentNm?:V};
export function sumWrench(loads:Load[]){
 let forceN:V=[0,0,0],momentNm:V=[0,0,0];
 for(const q of loads){
   forceN=plus(forceN,q.forceN);
   momentNm=plus(momentNm,plus(cross3(q.pointM,q.forceN),q.momentNm??[0,0,0]));
 }
 return {forceN,momentNm};
}

/** Each constant-bore fluid control volume exerts opposite axial forces at its two faces.
 * Bulk body pressure, bend stress stiffening and axial Poisson strain are excluded.
 * A closure outside this model is booked separately. Never add native beam pressure too.
 */
export function applyThrust(net:Net,layout:InstalledLayout,deck:Deck,v:Record<string,string>){
 if(!v.thrust||v.thrust==="off")return;
 if(!["closed","cut"].includes(v.thrust)||!v.gauge?.trim()||!(Number(v.gauge)>=0)||!Number.isFinite(Number(v.gauge)*1e6))
   throw Error("Review gauge pressure and end ownership.");
 if(deck.elements.some(e=>e.pressurePa!==0))throw Error("Pressure is already present in the deck.");
 const pressurePa=Number(v.gauge)*1e6;
 const cuts=new Set(net.nodes.filter(n=>v["cut:"+n.id]==="yes").map(n=>n.id));
 if(v.thrust==="cut"&&(!cuts.size||[...cuts].some(id=>layout.edges.get(id)?.length!==1)))
   throw Error("Select at least one terminal owned by external equipment.");
 const members=new Map(deck.elements.map(e=>[e.id,e]));
 const faces=net.segments.flatMap(s=>{
   const member=members.get(s.id)!;
   const {a,b}=layout.spans.get(s.id)!;
   const axis=unit3(minus(b,a)),boreM=(s.outerDiameterMm-2*s.wallThicknessMm)*.001;
   const areaM2=Math.PI*boreM*boreM/4;
   return [s.startNodeId,s.endNodeId].map((id,i)=>{
     const terminal=layout.edges.get(id)!.length===1;
     if(!terminal&&!layout.bodies.has(id)){
       const other=layout.edges.get(id)!.find(e=>e.id!==s.id);
       if(!other||Math.abs((other.outerDiameterMm-2*other.wallThicknessMm)*.001-boreM)>1e-9)
         throw Error("Dimension the change of bore at "+id);
       const line=layout.spans.get(other.id)!;
       const outward=unit3(other.startNodeId===id?minus(line.b,line.a):minus(line.a,line.b));
       if(Math.hypot(...minus(outward,times(axis,i?1:-1)))>1e-7)throw Error("Dimension the bend at "+id);
     }
     const nodeIndex=i?member.endNode:member.startNode;
     const forceN=times(axis,(i?1:-1)*pressurePa*areaM2);
     const external=v.thrust==="cut"&&cuts.has(id);
     if(!external)addPoint(deck,nodeIndex,forceN);
     return {id,span:s.id,nodeIndex,boreM,areaM2,pointM:deck.nodesM[nodeIndex],forceN,external,
       location:terminal?"terminal":layout.bodies.get(id)?.kind??"continuous"};
   });
 });
 return {pressurePa,mode:v.thrust,faces,applied:sumWrench(faces.filter(f=>!f.external)),
   excluded:sumWrench(faces.filter(f=>f.external)),originM:[0,0,0],basis:"OCC only · signed forces on pipe · global SI"};
}
export function balance(deck:Deck,members:{centroidM:V;lengthM:number;gravityNYperM:number}[],c:Pick<PipeStressCaseResult,"caseId"|"supportReactions">){
 const gravity:Load[]=members.map(m=>({pointM:m.centroidM,forceN:[0,m.lengthM*m.gravityNYperM,0]}));
 for(const b of deck.rigidBodies??[])gravity.push({pointM:b.cogM,forceN:[0,-9.80665*b.massKg,0]});
 const loads=c.caseId==="OCC"||c.caseId==="SERVICE"?deck.occasionalForces??[]:[];
 const applied=sumWrench([...gravity,...loads.map(f=>({...f,pointM:deck.nodesM[f.nodeIndex]}))]);
 const reaction=sumWrench(c.supportReactions.map(r=>({...r,pointM:deck.nodesM[r.nodeIndex]})));
 const residualN=plus(applied.forceN,reaction.forceN),residualNm=plus(applied.momentNm,reaction.momentNm);
 const percent=(r:V,v:V)=>100*Math.hypot(...r)/Math.max(1,Math.hypot(...v));
 return {caseId:c.caseId,applied,reaction,residualN,residualNm,
   forcePct:percent(residualN,applied.forceN),momentPct:percent(residualNm,applied.momentNm)};
}

// Compare the increment of the actual deck at every node, including faces
// that cancel. Summing only global resultants can hide duplicate cap pairs.
export function pressureReceipt(deck:Deck,faces:NonNullable<ReturnType<typeof applyThrust>>["faces"],
 baseline:NonNullable<Deck["occasionalForces"]>){
 const zero=():V=>[0,0,0];
 const delta=deck.nodesM.map(zero),expected=deck.nodesM.map(zero);
 for(const f of deck.occasionalForces??[])delta[f.nodeIndex]=plus(delta[f.nodeIndex],f.forceN);
 for(const f of baseline)delta[f.nodeIndex]=minus(delta[f.nodeIndex],f.forceN);
 const ids=new Set<string>();
 const owners=faces.map(f=>{
   const key=JSON.stringify([f.span,f.id]);
   if(ids.has(key))throw Error("Duplicate pressure face at "+f.span+" / "+f.id);
   ids.add(key);
   if(!f.external)expected[f.nodeIndex]=plus(expected[f.nodeIndex],f.forceN);
   return {span:f.span,port:deck.reviewedSource!.nodeIds[f.nodeIndex],location:f.location,
     owner:f.external?"external":"assembly",forceN:f.forceN};
 });
 const difference=delta.map((f,i)=>Math.hypot(...minus(f,expected[i])));
 const reconciled=sumWrench(faces);
 return {owners,maxNodeErrorN:difference.reduce((a,b)=>Math.max(a,b),0),
  closureN:reconciled.forceN,closureNm:reconciled.momentNm,nativePressure:deck.elements.some(e=>e.pressurePa!==0)};
}
