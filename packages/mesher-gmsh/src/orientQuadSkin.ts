import type {Vec3} from "@g3d/core-contracts";
export type QuadFaceWitness={quads:ReadonlyArray<number>;point:Vec3|null;normal:Vec3|null};
const key=(a:number,b:number)=>a<b?`${a}:${b}`:`${b}:${a}`;
export const quadKey=(q:ReadonlyArray<number>)=>[...q].sort((a,b)=>a-b).join(":");
const reverse=(q:number[])=>[q[0],q[3],q[2],q[1]];
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
/** Resolve shell winding by shared-edge parity. A witnessed CAD face
 * fixes the component sign; all other witnesses must agree. For an
 * unwitnessed closed component, signed volume provides its orientation. */
export function orientQuadSkin(coords:Float64Array,raw:ReadonlyArray<number>,witnesses:ReadonlyArray<QuadFaceWitness>):number[]{
 const quads=Array.from({length:raw.length/4},(_,i)=>Array.from(raw.slice(i*4,i*4+4)));
 const edges=new Map<string,Array<{i:number;dir:number}>>(),byKey=new Map(quads.map((q,i)=>[quadKey(q),i]));
 for(let i=0;i<quads.length;i++)for(let e=0;e<4;e++){const a=quads[i][e],b=quads[i][(e+1)%4],k=key(a,b),v=edges.get(k)??[];v.push({i,dir:a<b?1:-1});edges.set(k,v);}
 if([...edges.values()].some(v=>v.length>2))throw Error("MITC4 shell has a non-manifold shared edge.");
 const signs=new Int8Array(quads.length),componentOf=new Int32Array(quads.length),components:number[][]=[];
 for(let seed=0;seed<quads.length;seed++){if(signs[seed])continue;const id=components.length,queue=[seed];signs[seed]=1;
  for(let j=0;j<queue.length;j++){const i=queue[j];componentOf[i]=id;const q=quads[i];for(let e=0;e<4;e++){const a=q[e],b=q[(e+1)%4],pair=edges.get(key(a,b))!;if(pair.length!==2)continue;const other=pair.find(v=>v.i!==i)!;const required=-signs[i]*(a<b?1:-1)*other.dir;if(signs[other.i]&&signs[other.i]!==required)throw Error("MITC4 shell orientation is inconsistent.");if(!signs[other.i]){signs[other.i]=required;queue.push(other.i);}}}
  components.push(queue);
 }
 for(let i=0;i<quads.length;i++)if(signs[i]<0)quads[i]=reverse(quads[i]);
 const at=(i:number):Vec3=>[coords[3*i],coords[3*i+1],coords[3*i+2]],orientation=new Map<number,number>();
 for(const w of witnesses){if(!w.point||!w.normal)continue;const pt=w.point,n=w.normal;let nearest=-1,dist=Infinity;
  for(let j=0;j<w.quads.length;j+=4){const i=byKey.get(quadKey(w.quads.slice(j,j+4)));if(i===undefined)throw Error("Shell face witness is not in the mesh.");const q=quads[i],center=q.map(at).reduce((a,v)=>[a[0]+v[0]/4,a[1]+v[1]/4,a[2]+v[2]/4] as Vec3,[0,0,0] as Vec3);const d=Math.hypot(...sub(center,pt));if(d<dist){nearest=i;dist=d;}}
  if(nearest<0)throw Error("Shell CAD orientation witness missing.");
  const q=quads[nearest].map(at),v=cross(sub(q[1],q[0]),sub(q[2],q[0])),alignment=dot(v,n)/(Math.hypot(...v)*Math.hypot(...n));
  if(!Number.isFinite(alignment)||Math.abs(alignment)<.9)throw Error("Shell normal witness not aligned; select or refine the physical face.");
  const component=componentOf[nearest],sign=alignment>0?1:-1,prior=orientation.get(component);
  if(prior!==undefined&&prior!==sign)throw Error("CAD normal witnesses disagree on shell winding.");
  orientation.set(component,sign);
 }
 for(let id=0;id<components.length;id++){
  const comp=components[id];let sign=orientation.get(id);
  if(sign===undefined){let volume=0,closed=true;const ref=at(quads[comp[0]][0]);for(const i of comp){const q=quads[i];for(let e=0;e<4;e++)if(edges.get(key(q[e],q[(e+1)%4]))!.length!==2)closed=false;const p=q.map(v=>sub(at(v),ref));volume+=dot(p[0],cross(p[1],p[2]))+dot(p[0],cross(p[2],p[3]));}if(closed&&Math.abs(volume)>1e-24)sign=volume>0?1:-1;}
  if(sign===-1)for(const i of comp)quads[i]=reverse(quads[i]);
 }
 return quads.flat();
}
