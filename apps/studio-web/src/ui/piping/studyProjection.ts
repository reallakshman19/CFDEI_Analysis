import {
  cross3,dot3,minus,plus,times,stressState,unit3,
  type AcousticNetworkSpec,type EngineeringWorkspaceState,type InstalledLayout,
  type NonlinearPipeStressSpec as Beam,type PipingNetworkSpec as Net,
  type TeeSubmodelStaticRequest as Tee,type Vec3 as V,
} from "@g3d/core-contracts";

export function levels(text:string){
  const ns=text.split(",").map(Number);
  if(ns.length!==3||ns.some((n,i)=>!Number.isSafeInteger(n)||n<=0||(i>0&&n<=ns[i-1])))
    throw Error("Use three increasing positive integers.");
  return ns;
}
function blend(a:V,b:V,u:number){return plus(a,times(minus(b,a),u));}

/** Subdivide uniform spans while keeping original node indices for loads and supports. */
export function beamDeck(state:EngineeringWorkspaceState,n:number):Beam{
  if(stressState(state)!=="current")throw Error("Transfer a reviewed beam for this revision first.");
  const spec=state.pipeStressSpec!;
  if(spec.referenceCase||spec.materialByElement||spec.mechanicalReferenceMaterialByElement||spec.rigidBodies?.length||
    spec.junctions?.length||spec.kinematicLinks?.length||spec.elements.some(e=>e.fittingKind!=="straight"||e.physicalArc||e.physicalTaper||e.sourceChord)||
    state.pipingNetwork?.nodes.some(p=>p.installed))
    throw Error("Refinement supports uniform straight beam elements only. Use the reviewed source solver for this deck.");
  if(!Number.isInteger(n)||n<1||n*spec.elements.length>5000)throw Error("Choose a supported beam subdivision count (up to 5000 elements).");
  const nodesM=spec.nodesM.slice(),nodeIds=spec.reviewedSource!.nodeIds.slice();
  const elements=spec.elements.flatMap(e=>{
    let from=e.startNode;
    return Array.from({length:n},(_,i)=>{
      const last=i===n-1;
      const end=last?e.endNode:nodesM.push(blend(spec.nodesM[e.startNode],spec.nodesM[e.endNode],(i+1)/n))-1;
      if(!last)nodeIds.push(e.id+"@"+(i+1)+"/"+n);
      const slice={...e,id:e.id+"::"+(i+1),startNode:from,endNode:end};
      from=end;return slice;
    });
  });
  return {...spec,nodesM,elements,reviewedSource:{...spec.reviewedSource!,nodeIds}};
}

export function cantileverMode(deck:Beam){
  if(deck.supports.length!==1||deck.supports[0].kind!=="anchor"||deck.elements.length!==1)return;
  const e=deck.elements[0];
  if(![e.startNode,e.endNode].includes(deck.supports[0].nodeIndex)||e.corrosionAllowanceMm||e.fittingKind!=="straight")return;
  const L=Math.hypot(...minus(deck.nodesM[e.startNode],deck.nodesM[e.endNode]));
  const d=e.outerDiameterMm/1000,b=d-2*e.wallThicknessMm/1000;
  const mass=Math.PI/4*(deck.metalDensityKgM3*(d*d-b*b)+e.fluidDensityKgM3*b*b)+(e.insulationMassKgM??0);
  return 1.875104068711961**2/(2*Math.PI*L*L)*Math.sqrt(deck.youngsModulusPa*Math.PI*(d**4-b**4)/(64*mass));
}

export type Material={youngsModulusPa:number;poissonsRatio:number;densityKgM3:number};
export function localTee(layout:InstalledLayout,id:string,count:number,material:Material,
  headerLengthM:number,branchLengthM:number,pressure:number,moment:number):Tee{
  const body=layout.bodies.get(id);
  if(body?.kind!=="tee")throw Error("Select a dimensioned tee");
  const [left,right,branch]=body.ports;
  if(left.wallMm!==right.wallMm)throw Error("Unequal header thickness is outside this local shell model.");
  const reach=(p:typeof left)=>layout.spans.get(p.span)!.length+Math.hypot(...minus(p.point,body.center));
  if(headerLengthM/2>Math.min(reach(left),reach(right))||branchLengthM>reach(branch)||
    headerLengthM<branch.odMm*.0025||branchLengthM<branch.odMm*.001)
    throw Error("Local cuts must fit the incident spans and clear the tee intersection.");
  if(count%8||count<16||count>64)throw Error("Use multiples of 8 from 16 through 64 around the branch.");
  const m=count/8;
  return {mesh:{headerOdMm:left.odMm,headerWallMm:left.wallMm,branchOdMm:branch.odMm,branchWallMm:branch.wallMm,
    headerLengthM,branchLengthM,nCirc:count,nBack:m*2,nRings:2*m,nEnd:m,nBranch:2*m,padThicknessMm:0},
    ...material,internalPressurePa:pressure,branchMomentNm:[moment,0,0]};
}

/** Isolate the two spans around a single elbow. The blind end is a boundary, never an extra stub. */
export function branchPath(net:Net,layout:InstalledLayout,id:string,n:number){
  const body=layout.bodies.get(id);
  if(body?.kind!=="elbow"||!body.normal||!body.sweep||!body.radiusMm)throw Error("Choose an installed bend.");
  if(!Number.isSafeInteger(n)||n<1||n>128)throw Error("Choose 1–128 divisions per reach.");
  const other=(s:string)=>{
    const span=layout.edges.get(id)!.find(x=>x.id===s)!;
    const end=span.startNodeId===id?span.endNodeId:span.startNodeId;
    const line=layout.spans.get(s)!;
    return {id:end,point:span.startNodeId===id?line.b:line.a};
  };
  const reverse=net.nodes.find(x=>x.id===other(body.ports[0].span).id)?.kind==="dead_leg";
  const [a,b]=reverse?[body.ports[1],body.ports[0]]:body.ports;
  const start=other(a.span),end=other(b.span);
  if(net.nodes.find(x=>x.id===end.id)?.kind!=="dead_leg"||layout.edges.get(end.id)?.length!==1)
    throw Error("The bend must directly feed one blind end.");
  const normal=times(body.normal,reverse?-1:1),radial=minus(a.point,body.center);
  const pts:V[]=[start.point],lengths:number[]=[];
  function add(point:V,ds?:number){
    const length=ds??Math.hypot(...minus(point,pts[pts.length-1]));
    if(!(length>1e-8))throw Error("Invalid cut length");
    pts.push(point);lengths.push(length);
  }
  for(let i=1;i<=n;i++)add(blend(start.point,a.point,i/n));
  for(let i=1;i<=n;i++){
    const t=body.sweep*i/n;
    add(i===n?b.point:plus(body.center,plus(times(radial,Math.cos(t)),times(cross3(normal,radial),Math.sin(t)))),
      body.radiusMm*.001*body.sweep/n);
  }
  for(let i=1;i<=n;i++)add(blend(b.point,end.point,i/n));
  return {pts,lengths,od:a.odMm,wall:a.wallMm,entry:start.id,end:end.id,inlet:a.span,outlet:b.span};
}
export function branchBeam(net:Net,l:InstalledLayout,id:string,n:number,material:Material,contents:number,allowable:number,alpha:number,modes:number):Beam{
  if(!Number.isSafeInteger(modes)||modes<1||allowable<=0)throw Error("Check mode count and allowable.");
  const path=branchPath(net,l,id,n);
  return {name:"Local blind branch · gravity only",nodesM:path.pts,
    allowableScPa:allowable*1e6,allowableShPa:allowable*1e6,thermalAlphaPerK:alpha*1e-6,numModes:modes,
    elements:path.lengths.map((_,i)=>({
      id:(i<n?path.inlet:i<2*n?id:path.outlet)+"::"+i,startNode:i,endNode:i+1,
      outerDiameterMm:path.od,wallThicknessMm:path.wall,fittingKind:"straight",pressurePa:0,deltaTempC:0,
      fluidDensityKgM3:contents,insulationMassKgM:0
    })),supports:[{kind:"anchor",nodeIndex:0}],youngsModulusPa:material.youngsModulusPa,
    poissonsRatio:material.poissonsRatio,metalDensityKgM3:material.densityKgM3};
}
export function branchAcoustic(net:Net,l:InstalledLayout,id:string,n:number,q:number,
  lo:number,hi:number,steps:number,damping:number,viscosity:number):AcousticNetworkSpec{
  const path=branchPath(net,l,id,n);
  const s=net.segments.find(v=>v.id===path.inlet)!,t=net.segments.find(v=>v.id===path.outlet)!;
  if(s.speedOfSoundMs!==t.speedOfSoundMs||s.fluidDensityKgM3!==t.fluidDensityKgM3||s.operatingPressurePa!==t.operatingPressurePa||
    s.fluidPhase!==t.fluidPhase||s.fluidPhase==="two_phase")throw Error("Use consistent single-phase fluid properties across the elbow.");
  if(!(hi>lo&&lo>0&&steps>=2&&steps<=10000&&Number.isInteger(steps)&&damping>=0&&viscosity>0&&q!==0&&s.operatingPressurePa>0))
    throw Error("Check sweep, source, viscosity and pressure.");
  return {nodes:path.pts.map((positionM,i)=>({id:i===0?path.entry:i===path.lengths.length?path.end:id+"@"+i,
    positionM,bcKind:i===0?"open":i===path.lengths.length?"closed":"internal"})),
    pipes:path.lengths.map((lengthOverrideM,i)=>({id:id+"::"+i,startNode:i,endNode:i+1,
      lengthOverrideM,innerDiameterMm:path.od-2*path.wall,dampingFactor:damping})),
    fluidDensityKgM3:s.fluidDensityKgM3,linePressurePa:s.operatingPressurePa,speedOfSoundMs:s.speedOfSoundMs,
    kinematicViscosityM2s:viscosity,sources:[{nodeIndex:path.lengths.length,qReM3s:q,qImM3s:0}],
    freqMinHz:lo,freqMaxHz:hi,numFreqSteps:steps};
}

export function gapResponse(normal:V,translationMm:V,gapMm:number,stiffnessNmm:number){
  if(gapMm<0||!(stiffnessNmm>0))throw Error("Invalid clearance law");
  const axis=unit3(normal),x=dot3(axis,translationMm);
  return times(axis,-Math.sign(x)*Math.max(0,Math.abs(x)-gapMm)*stiffnessNmm);
}
