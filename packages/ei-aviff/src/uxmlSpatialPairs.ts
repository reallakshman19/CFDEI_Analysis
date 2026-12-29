import type { PointMm } from "./uxmlModel";
/** Ordered neighbor pairs within the same Euclidean tolerance as the old quadratic walk.
 * Bucketing uses raw coordinate units. Pair order is (i,j), preserving union-find behavior.
 */
export function forEachCoincidentPair(points:readonly PointMm[],tolerance:number,visit:(i:number,j:number)=>void):void{
  if(!Number.isFinite(tolerance)||tolerance<=0)throw new Error("Invalid UXML snap tolerance");
  const key=(x:number,y:number,z:number)=>`${x},${y},${z}`;
  const cells=new Map<string,number[]>();
  const loc=points.map(p=>[Math.floor(p.x/tolerance),Math.floor(p.y/tolerance),Math.floor(p.z/tolerance)] as const);
  loc.forEach(([x,y,z],i)=>{const k=key(x,y,z),a=cells.get(k)??[];a.push(i);cells.set(k,a);});
  for(let i=0;i<points.length;i++){
    const [x,y,z]=loc[i],indices:number[]=[];
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(let c=-1;c<=1;c++)for(const j of cells.get(key(x+a,y+b,z+c))??[])if(j>i)indices.push(j);
    indices.sort((a,b)=>a-b);
    for(const j of indices){
      const p=points[i],q=points[j];
      if(Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<=tolerance)visit(i,j);
    }
  }
}
