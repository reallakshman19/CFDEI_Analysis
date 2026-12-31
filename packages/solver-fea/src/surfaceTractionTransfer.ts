import type {SurfaceTractionSource,SurfaceTractionReceipt,Vec3} from "@g3d/core-contracts";
const zero=():Vec3=>[0,0,0],add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],
 sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],scale=(a:Vec3,s:number):Vec3=>[a[0]*s,a[1]*s,a[2]*s],
 cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
 dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],norm=(a:Vec3)=>Math.hypot(...a),
 finite3=(a:Vec3)=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
const idOk=(x:unknown):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=512&&!/[\u0000-\u001f]/.test(x);
function unique<T>(items:T[],get:(x:T)=>string){
 const m=new Map<string,T>();for(const x of items){const id=get(x);if(!idOk(id)||m.has(id))throw Error("Blank or duplicate mesh identity.");m.set(id,x);}return m;
}
/** Positive center-fan quadrature weights: distance to source centroid is checked.
 * These are area-weighted piecewise affine shape functions, not general shell interpolation. */
export function quadCentroidWeights(p:Vec3[]){
 if(p.length!==4||!p.every(finite3))throw Error("Four finite source vertices required.");
 const c=scale(p.reduce(add,zero()),.25),a=p.map((x,i)=>cross(sub(x,c),sub(p[(i+1)%4],c))),
  mag=a.map(norm),sum=mag.reduce((s,v)=>s+v,0),normal=a.reduce(add,zero()),diameter=Math.max(...p.map(q=>norm(sub(q,c))));
 if(!(sum>1e-24)||diameter<=0||mag.some(x=>x<sum*1e-8)||a.some(x=>dot(x,normal)<=0)||norm(normal)/sum<.98)
  throw Error("Degenerate, folded or excessively warped source quadrilateral.");
 const w=mag.map((v,i)=>(v+mag[(i+3)%4])/(3*sum)+1/12),centroid=p.reduce((s,q,i)=>add(s,scale(q,w[i])),zero());
 return {w,centroid,diameter};
}
/** Explicit conforming mapping; no nearest-node lookup, no silent extrapolation or inferred
 * loads. A rigid per-node offset transfers both force and couple, preserving virtual work. */
export function transferSurfaceTraction(s:SurfaceTractionSource):SurfaceTractionReceipt {
 if(!s||!s.fullPatchReviewed||![s.sourceId,s.sourceMeshId,s.targetMeshId,s.frameId,s.patchId,s.evidenceRef,s.pressureBasis].every(idOk)||
 !["PRESSURE_ONLY","TOTAL_TRACTION"].includes(s.loadBasis)||!Number.isFinite(s.timeS)||s.timeS<0||!Number.isFinite(s.maxOffsetM)||s.maxOffsetM<0||
 !finite3(s.momentOriginM)||!finite3(s.referenceForceN)||!finite3(s.referenceMomentNm)||
 !Array.isArray(s.sourceVertices)||!Array.isArray(s.sourceFaces)||!Array.isArray(s.targetNodes)||!Array.isArray(s.targetFaces)||
 !Number.isInteger(s.expectedFaceCount)||s.expectedFaceCount<1||s.expectedFaceCount>10000||s.sourceFaces.length!==s.expectedFaceCount||
 s.targetFaces.length!==s.expectedFaceCount||s.sourceVertices.length!==s.targetNodes.length||s.sourceVertices.length>40000)
 throw Error("Reviewed complete signed single-time patch, common coordinate frame, provenance and matching target required.");
 const sv=unique(s.sourceVertices,x=>x.id),tn=unique(s.targetNodes,x=>x.id),reverse=unique(s.targetNodes,x=>x.sourceVertexId),
 sf=unique(s.sourceFaces,x=>x.id),tf=unique(s.targetFaces,x=>x.sourceFaceId);
 const loads=new Map<string,{id:string;positionM:Vec3;forceN:Vec3;coupleNm:Vec3}>(),used=new Set<string>(),faceSets=new Set<string>();
 let offset=0;for(const v of sv.values()){
  const target=reverse.get(v.id);if(!target||!finite3(v.positionM)||!finite3(target.positionM))throw Error("Missing explicit paired vertex or invalid position.");
  const d=norm(sub(v.positionM,target.positionM));if(d>s.maxOffsetM+1e-12)throw Error("Paired structural node exceeds reviewed physical offset.");
  offset=Math.max(offset,d);loads.set(target.id,{id:target.id,positionM:target.positionM,forceN:zero(),coupleNm:zero()});
 }
 let F=zero(),M=zero(),scaleF=0,scaleM=0,sourceWork=0,workScale=0;
 // Arbitrary non-rigid discrete virtual displacement and rotation, independent of the loads.
 const virtual=new Map(s.targetNodes.map((n,i)=>[n.id,{u:[Math.sin(i+1),Math.cos(i*2+1),Math.sin(i*3+2)] as Vec3,theta:[Math.cos(i+2),Math.sin(i*2+2),Math.cos(i*3+1)] as Vec3}]));
 for(const f of sf.values()){
  const t=tf.get(f.id);if(!t||!Array.isArray(f.vertices)||!Array.isArray(t.nodes)||f.vertices.length!==4||t.nodes.length!==4||new Set(f.vertices).size!==4||new Set(t.nodes).size!==4||!finite3(f.forceN)||!finite3(f.centroidM))
   throw Error("Incomplete, repeated or nonfinite mapped face.");
  const key=[...f.vertices].sort().join("\u0000");if(faceSets.has(key))throw Error("Duplicate physical source face.");faceSets.add(key);
  const nodes=f.vertices.map((id,i)=>{const a=sv.get(id),b=tn.get(t.nodes[i]);if(!a||!b||b.sourceVertexId!==id)throw Error("Target face connectivity is not the explicit ordered source correspondence.");used.add(id);return {a,b};});
  const q=quadCentroidWeights(nodes.map(n=>n.a.positionM));quadCentroidWeights(nodes.map(n=>n.b.positionM));
  if(norm(sub(q.centroid,f.centroidM))>Math.max(1e-10,q.diameter*1e-7))throw Error("Source face centroid inconsistent with actual oriented mesh.");
  // Reject flipped/invalid target orientation even when identities have been paired.
  const normal=(p:Vec3[])=>cross(sub(p[1],p[0]),sub(p[3],p[0]));
  if(dot(normal(nodes.map(n=>n.a.positionM)),normal(nodes.map(n=>n.b.positionM)))<=0)throw Error("Target interface face orientation changed.");
  const moment=cross(sub(f.centroidM,s.momentOriginM),f.forceN);F=add(F,f.forceN);M=add(M,moment);scaleF+=norm(f.forceN);scaleM+=norm(moment);
  let faceU=zero();
  for(let i=0;i<4;i++){
   const {a,b}=nodes[i],w=q.w[i],p=loads.get(b.id)!,r=sub(a.positionM,b.positionM),force=scale(f.forceN,w),v=virtual.get(b.id)!;
   p.forceN=add(p.forceN,force);p.coupleNm=add(p.coupleNm,cross(r,force));
   faceU=add(faceU,scale(add(v.u,cross(v.theta,r)),w));
  }
  const work=dot(f.forceN,faceU);sourceWork+=work;workScale+=Math.abs(work);
 }
 if(used.size!==sv.size)throw Error("Unreferenced source vertices are not an accepted complete patch.");
 let Ft=zero(),Mt=zero(),work=0;
 for(const l of loads.values()){Ft=add(Ft,l.forceN);Mt=add(Mt,add(cross(sub(l.positionM,s.momentOriginM),l.forceN),l.coupleNm));const v=virtual.get(l.id)!;work+=dot(l.forceN,v.u)+dot(l.coupleNm,v.theta);}
 const err=(a:Vec3,b:Vec3,den:number)=>norm(sub(a,b))/Math.max(den,1e-30);
 // Reference is independently integrated; cancellation-sensitive axes must not be hidden by
 // local force scale. A near-zero resultant uses small absolute SI tolerance, not infinity.
 const refF=err(F,s.referenceForceN,Math.max(norm(s.referenceForceN),1e-6)),refM=err(M,s.referenceMomentNm,Math.max(norm(s.referenceMomentNm),1e-8));
 const ef=err(Ft,F,scaleF),em=err(Mt,M,Math.max(scaleM,scaleF*Math.max(offset,1e-12))),ew=Math.abs(work-sourceWork)/Math.max(workScale,1e-30);
 const signedReference=(a:Vec3,b:Vec3,tol:number)=>a.every((v,i)=>Math.abs(v-b[i])<=tol+.01*Math.abs(b[i]));
 if(![refF,refM,ef,em,ew].every(Number.isFinite)||refF>.01||refM>.01||!signedReference(F,s.referenceForceN,1e-8)||!signedReference(M,s.referenceMomentNm,1e-10)||ef>1e-10||em>1e-10||ew>1e-10)
  throw Error("Independent reference force/moment or conservative virtual-work check failed.");
 return {method:"CONFORMING_FACE_CENTROID_WORK_CONJUGATE",status:"HOLD_STRUCTURAL_SOLVE_AND_FATIGUE",source:structuredClone(s),nodalLoads:[...loads.values()],sourceForceN:F,sourceMomentNm:M,targetForceN:Ft,targetMomentNm:Mt,referenceForceErrorPct:100*refF,referenceMomentErrorPct:100*refM,forceResidualRelative:ef,momentResidualRelative:em,virtualWorkResidualRelative:ew,maxActualOffsetM:offset,limitations:["One explicitly paired conforming interface snapshot; no nonmatching remesh or nearest-node mapping.","Face centroid forces with piecewise affine quadrature; not a generalized FSI or shell shape-function claim.","Only the declared pressure/total traction scope; no inferred external or end-cap loads, no structural response or weld fatigue qualification."]};
}
