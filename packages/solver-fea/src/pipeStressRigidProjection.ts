import type { Vec3 } from "@g3d/core-contracts";

/** Exact small-displacement rigid-body kinematics; no artificial elastic stiffness. */
export interface RigidProjectionLink {id:string;startNode:number;endNode:number;massKg:number;cogM:Vec3;}
type Entry=readonly [number,number];
export interface RigidProjection {
  rows:Entry[][];
  independent:boolean[];
  rootByNode:number[];
  fixed:boolean[];
}
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function createRigidProjection(nodes:Vec3[],links:RigidProjectionLink[],anchors:number[]):RigidProjection{
  const n=nodes.length,dof=n*6,fail=(s:string):never=>{throw new Error("Rigid projection HOLD: "+s);};
  const groups=nodes.map((_,i)=>i), find=(i:number):number=>{while(groups[i]!==i){groups[i]=groups[groups[i]];i=groups[i];}return i;};
  const ids=new Set<string>();
  for(const l of links){
    if(!l.id||ids.has(l.id)||!Number.isInteger(l.startNode)||!Number.isInteger(l.endNode)||l.startNode<0||l.endNode<0||l.startNode>=n||l.endNode>=n||l.startNode===l.endNode||!Number.isFinite(l.massKg)||l.massKg<0||!l.cogM.every(Number.isFinite))fail("invalid body identity, ports, mass or COG");
    ids.add(l.id);
    if(Math.hypot(...nodes[l.startNode].map((x,i)=>x-nodes[l.endNode][i]))<1e-9)fail("coincident rigid ports");
    const a=find(l.startNode),b=find(l.endNode);if(a===b)fail("redundant/cyclic rigid constraints lack unique load ownership");groups[b]=a;
  }
  const rootByNode=nodes.map((_,i)=>find(i));
  const rootAnchor=new Map<number,number>();
  const anchorSet=new Set<number>();
  for(const a of anchors){
    if(!Number.isInteger(a)||a<0||a>=n||anchorSet.has(a))fail("invalid/duplicate anchor");
    anchorSet.add(a);const r=rootByNode[a];if(rootAnchor.has(r))fail("multiple anchors on one rigid body; individual reactions indeterminate");rootAnchor.set(r,a);
  }
  rootByNode.forEach((r,i)=>{rootByNode[i]=rootAnchor.get(r)??r;});
  const independent=Array.from({length:dof},(_,d)=>rootByNode[Math.floor(d/6)]===Math.floor(d/6));
  const fixed=independent.map((v,d)=>!v||anchorSet.has(Math.floor(d/6)));
  const rows:Entry[][]=Array.from({length:dof},()=>[]);
  for(let i=0;i<n;i++){
    const r=rootByNode[i],d=nodes[i].map((x,j)=>x-nodes[r][j]) as Vec3;
    // u_i = u_r + theta_r × (x_i-x_r), theta_i = theta_r.
    const B=[[0,d[2],-d[1]],[-d[2],0,d[0]],[d[1],-d[0],0]];
    for(let j=0;j<3;j++){
      rows[6*i+j].push([6*r+j,1]);rows[6*i+j+3].push([6*r+j+3,1]);
      for(let k=0;k<3;k++)if(B[j][k]!==0)rows[6*i+j].push([6*r+3+k,B[j][k]]);
    }
  }
  return {rows,independent,rootByNode,fixed};
}
export function rigidExpand(p:RigidProjection,q:ArrayLike<number>):Float64Array{
  return Float64Array.from(p.rows,r=>r.reduce((s,[i,v])=>s+q[i]*v,0));
}
export function rigidProjectForce(p:RigidProjection,f:ArrayLike<number>):Float64Array{
  const g=new Float64Array(p.rows.length);p.rows.forEach((row,i)=>{for(const [j,v] of row)g[j]+=v*f[i];});return g;
}
export function rigidProjectDense(p:RigidProjection,K:ArrayLike<number>):Float64Array{
  const n=p.rows.length,ans=new Float64Array(n*n);
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){const v=K[i*n+j];if(v!==0)for(const [a,x] of p.rows[i])for(const [b,y] of p.rows[j])ans[a*n+b]+=x*v*y;}
  return ans;
}
/** Explicit mass at COG, represented as a force and moment about its named root port. */
export function rigidBodyLoad(link:RigidProjectionLink,nodes:Vec3[],acceleration:Vec3):{forceN:Vec3;momentNm:Vec3}{
  const forceN=acceleration.map(x=>x*link.massKg) as Vec3;
  return {forceN,momentNm:cross(link.cogM.map((x,i)=>x-nodes[link.startNode][i]) as Vec3,forceN)};
}
