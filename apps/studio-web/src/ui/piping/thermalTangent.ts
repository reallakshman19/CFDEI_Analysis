import {dot3,minus,plus,times,unit3,type NonlinearPipeStressSpec as Deck} from "@g3d/core-contracts";

/** Split the free chord extension between the two straight tangents. The two
 * offsets are a change of coordinates, not imposed motions at a support.
 * The original curved element still carries all elastic moments. */
export function tangentOffsets(deck:Deck,index:number,strain:number){
 const arc=deck.elements[index],{startNode:a,endNode:b}=arc;
 const problem=()=>Error("Bend "+arc.id+" needs a thermal moment. Use two unrestrained tangent joints with straight neighbours.");
 if(!arc.physicalArc)throw problem();
 function tangent(i:number){
   if(deck.supports.some(s=>s.nodeIndex===i)||
      [...deck.rigidBodies??[],...deck.kinematicLinks??[],...deck.junctions??[]].some(s=>s.startNode===i||s.endNode===i))
     throw problem();
   const edges=deck.elements.filter(e=>e!==arc&&(e.startNode===i||e.endNode===i));
   const e=edges[0];
   if(edges.length!==1||e.fittingKind!=="straight"||e.physicalArc)throw problem();
   const v=unit3(minus(deck.nodesM[e.startNode===i?e.endNode:e.startNode],deck.nodesM[i]));
   const radius=unit3(minus(deck.nodesM[i],arc.physicalArc!.centerM));
   if(Math.abs(dot3(v,radius))>1e-7||Math.abs(dot3(v,arc.physicalArc!.normal))>1e-7)throw problem();
   return v;
 }
 const u=tangent(a),v=tangent(b),c=dot3(u,v);
 const chord=times(minus(deck.nodesM[b],deck.nodesM[a]),strain);
 // deltaB - deltaA = thermal strain times the chord, with zero change of rotation.
 const det=1-c*c;
 if(!(det>1e-10))throw problem();
 const start=times(u,(c*dot3(v,chord)-dot3(u,chord))/det);
 const end=times(v,(dot3(v,chord)-c*dot3(u,chord))/det);
 const residual=Math.hypot(...minus(plus(start,chord),end));
 if(!(residual<=1e-12+1e-8*Math.hypot(...chord)))throw problem();
 return {id:arc.id,startNode:a,endNode:b,start,end,chord,residual};
}
