/** Structural-only conforming subdivision. Preserve all original node identities and
 * exact source nodal forces/couples. New points have zero imposed load. Extend only
 * explicitly reviewed continuous clamped edges; no pressure interpolation or FVM remesh. */
interface ShellMesh {node_coords:number[];quad_conn:number[];supports:{node_index:number;fixed_dofs:boolean[]}[]}
export function refineMappedShell<T extends ShellMesh>(cfg:T,nodeIds:string[],levels:number){
 if(!Number.isInteger(levels)||levels<0||levels>2)throw Error("Shell refinement level must be 0, 1 or 2.");
 if(!levels)return {cfg,nodeIds};
 // Bound cost before allocating. Quad subdivision can at most add five nodes per quad each step.
 let current={...cfg,node_coords:cfg.node_coords.slice(),quad_conn:cfg.quad_conn.slice(),supports:cfg.supports.slice()},ids=nodeIds.slice();
 const used=new Set(ids); const newId=(id:string)=>{if(used.has(id))throw Error("Reserved refinement node identity collides with source.");used.add(id);ids.push(id);};
 for(let level=1;level<=levels;level++){
  const p=current.node_coords,q:number[]=[],fixed=new Set(current.supports.map(s=>s.node_index)),cache=new Map<string,number>();
  const push=(pos:number[],label:string)=>{if(p.length/3>=30000)throw Error("Refined shell exceeds 30,000-node candidate memory bound. Use a coarser source or one refinement.");const i=p.length/3;p.push(...pos);newId(label);return i;};
  const mid=(a:number,b:number)=>{const key=[a,b].sort((x,y)=>x-y).join(":");const prior=cache.get(key);if(prior!==undefined)return prior;
   const i=push([0,1,2].map(k=>(p[a*3+k]+p[b*3+k])/2),"refinement:"+level+":edge:"+key);cache.set(key,i);if(fixed.has(a)&&fixed.has(b))fixed.add(i);return i;};
  for(let i=0;i<current.quad_conn.length;i+=4){
   const [a,b,c,d]=current.quad_conn.slice(i,i+4),ab=mid(a,b),bc=mid(b,c),cd=mid(c,d),da=mid(d,a),
    center=push([0,1,2].map(k=>(p[a*3+k]+p[b*3+k]+p[c*3+k]+p[d*3+k])/4),"refinement:"+level+":face:"+i/4);
   q.push(a,ab,center,da,ab,b,bc,center,center,bc,c,cd,da,center,cd,d);
   if([a,b,c,d].every(x=>fixed.has(x)))fixed.add(center);
  }
  current={...current,node_coords:p,quad_conn:q,supports:[...fixed].map(node_index=>({node_index,fixed_dofs:[true,true,true,true,true,true]}))};
 }
 return {cfg:current,nodeIds:ids};
}
