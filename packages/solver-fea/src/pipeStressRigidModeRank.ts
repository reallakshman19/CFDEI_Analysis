import type {NonlinearPipeStressSpec,Vec3} from "@g3d/core-contracts";
export interface ActiveSupportDirection{nodeIndex:number;direction:Vec3;rotationOnly?:boolean;}
export function supportRigidGroups(s:NonlinearPipeStressSpec){
 const a=s.nodesM.map(()=>[] as number[]);for(const e of [...s.elements,...(s.rigidBodies??[]),...(s.kinematicLinks??[]),...(s.junctions??[])]){a[e.startNode].push(e.endNode);a[e.endNode].push(e.startNode);}
 const anchored=new Set(s.supports.filter(q=>q.kind==="anchor").map(q=>q.nodeIndex)),visited=new Set<number>(),groups:number[][]=[];
 for(let i=0;i<a.length;i++){if(visited.has(i))continue;const q=[i];visited.add(i);for(let j=0;j<q.length;j++)for(const k of a[q[j]])if(!visited.has(k)){visited.add(k);q.push(k);}if(!q.some(x=>anchored.has(x)))groups.push(q);}
 return groups;
}
/** Exact independent rigid-mode geometry rank of active translational supports.
 * Use normalized dimensions, not a stiffness magnitude or arbitrary anchor.
 */
export function assertSupportRigidModeRank(nodes:Vec3[],groups:number[][],rows:ActiveSupportDirection[],label:string){
 for(const g of groups){
  const origin=nodes[g[0]],local=new Map(g.map(i=>[i,nodes[i].map((x,j)=>x-origin[j]) as Vec3]));
  const len=Math.max(1e-6,...Array.from(local.values(),v=>Math.hypot(...v))),basis:number[][]=[];
  for(const row of rows){const r=local.get(row.nodeIndex);if(!r)continue;const d=row.direction,l=Math.hypot(...d);if(!(l>0))continue;const rot=[r[1]*d[2]-r[2]*d[1],r[2]*d[0]-r[0]*d[2],r[0]*d[1]-r[1]*d[0]];
   const v=row.rotationOnly?[0,0,0,...d]:[...d,...rot.map(x=>x/len)],vlen=Math.hypot(...v);for(let j=0;j<6;j++)v[j]/=vlen;
   // Twice-orthogonalize to maintain accuracy at near-dependence.
   for(let pass=0;pass<2;pass++)for(const b of basis){const f=v.reduce((a,x,j)=>a+x*b[j],0);for(let j=0;j<6;j++)v[j]-=f*b[j];}
   const residual=Math.hypot(...v);if(residual>1e-8)basis.push(v.map(x=>x/residual));if(basis.length===6)break;
  }
  if(basis.length!==6)throw Error("Pipe stress HOLD: "+label+" active restraints constrain only "+basis.length+"/6 rigid modes in component at node "+g[0]+". No artificial anchor introduced.");
 }
}
/** PSD tangent in two local horizontal directions; rank-one slip retains its actual eigenvector. */
export function frictionTangentDirections(t:[number,number,number]):Vec3[]{
 const [a,b,c]=t,scale=Math.max(Math.abs(a),Math.abs(b),Math.abs(c));if(!(scale>0))return [];
 const det=a*b-c*c;if(det>1e-10*scale*scale)return [[1,0,0],[0,0,1]];
 return a>b?[[a,0,c]]:[[c,0,b]];
}
