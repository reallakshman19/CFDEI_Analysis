import type {NonlinearPipeStressSpec} from "@g3d/core-contracts";
type Entry=[number,number];
/** Exact rigid offsets: u_slave=u_master+theta_master x r; rotations equal.
 * Slave rows are eliminated in assembly (no artificial stiffness), preserving
 * virtual work, mass and actual physical displacement recovery. */
export function makePipeRigidMap(s:NonlinearPipeStressSpec){
 const rows:Entry[][]=Array.from({length:s.nodesM.length*6},(_,i)=>[[i,1]]);
 const slaves=new Set<number>();
 for(const link of s.rigidLinks??[]){
  const m=link.masterNode*6,n=link.slaveNode*6,[x,y,z]=s.nodesM[link.slaveNode].map((v,i)=>v-s.nodesM[link.masterNode][i]);slaves.add(link.slaveNode);
  rows[n]=[[m,1],[m+4,z],[m+5,-y]];
  rows[n+1]=[[m+1,1],[m+3,-z],[m+5,x]];
  rows[n+2]=[[m+2,1],[m+3,y],[m+4,-x]];
  for(let k=3;k<6;k++)rows[n+k]=[[m+k,1]];
 }
 const value=(u:Float64Array,i:number)=>rows[i].reduce((sum,[j,c])=>sum+c*u[j],0);
 const add=(f:Float64Array,i:number,v:number)=>{for(const [j,c] of rows[i])f[j]+=c*v;};
 return {rows,slaves,value,add};
}
