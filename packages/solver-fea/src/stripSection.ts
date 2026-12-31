// A periodic shell junction with through-wall warping. In the common wall
// b = branch radius, h = header radius. The two strips share the overlap once.
import type {StripJob} from "@g3d/core-contracts";
export function legendre(n:number,x:number){
 let a=1,b=x;
 for(let k=2;k<=n;k++)[a,b]=[b,((2*k-1)*x*b-(k-1)*a)/k];
 return {value:b,previous:a};
}
export function lobatto(order:number){
 return Array.from({length:order+1},(_,i)=>{
   let x=-Math.cos(Math.PI*i/order);
   if(i&&i<order)for(let k=0;k<12;k++){
     const {value,previous}=legendre(order,x);
     x-=(x*value-previous)/((order+1)*value);
   }
   return {x:(x+1)/2,w:1/(order*(order+1)*legendre(order,x).value**2)};
 });
}

export function basis(knots:number[],v:number){
 const d:number[]=[],f:number[]=[];
 for(let i=0;i<knots.length;i++){
   let a=1,b=0;
   for(let j=0;j<knots.length;j++)if(j!==i){
     const h=knots[i]-knots[j];
     b=(b*(v-knots[j])+a)/h;
     a*=(v-knots[j])/h;
   }
   f.push(a);d.push(b);
 }
 return {f,d};
}

function line(radius:number,wall:number,reach:number,order:number){
 const outer=radius+wall/2,end=reach-wall/2;
 if(!(end>0&&radius>wall/2&&wall>0))throw Error("Check the tube dimensions and strip reach.");
 // Continuous cubic spans, graded towards the re-entrant corner.
 const ends=[radius-wall/2,outer,...[.03,.12,.4,1].map(s=>outer+end*s)];
 let count=0;
 const groups=ends.slice(1).map((b,k)=>{
   const a=ends[k],data=lobatto(k?3:order);
   const knots=data.map(q=>a+(b-a)*q.x),start=count;
   count+=knots.length-1;
   return {a,b,knots,start,weights:data.map(q=>q.w*(b-a))};
 });
 return {groups,last:count};
}

export type Derivative={ids:number[];d:number[]};
export type Sample={node:number;db:Derivative;dh:Derivative;weight:number;pb:number;ph:number};
export function section({deck,options}:StripJob){
 const {mesh}=deck,{order,reach}=options;
 const t=mesh.headerWallMm/1000,w=mesh.branchWallMm/1000;
 const R=(mesh.headerOdMm/1000-t)/2,r=(mesh.branchOdMm/1000-w)/2;
 const headerReachM=reach*Math.sqrt(R*t),branchReachM=reach*Math.sqrt(r*w);
 if(!(R-t/2>r+headerReachM&&r+headerReachM<mesh.headerLengthM/2&&branchReachM<mesh.branchLengthM))
   throw Error("Strip extends beyond the upper cylinder or the tube ends. Reduce reach.");
 const B=line(r,w,headerReachM,order),H=line(R,t,branchReachM,order);
 const nodes:{b:number;h:number;fixed:boolean;branch:boolean}[]=[],samples:Sample[]=[];
 const ids=new Map<number,number>();
 const cells=[];
 for(const bi of B.groups)for(const hj of H.groups){
   if(bi.start&&hj.start)continue;
   const at=bi.knots.map((b,i)=>hj.knots.map((h,j)=>{
     const key=(bi.start+i)*(H.last+1)+hj.start+j;
     const prev=ids.get(key);
     if(prev!==undefined)return prev;
     const branch=hj.start+j===H.last;
     ids.set(key,nodes.length);
     return nodes.push({b,h,fixed:branch||bi.start+i===B.last,branch})-1;
   }));
   cells.push({bi,hj,at});
   for(const [i,b] of bi.knots.entries())for(const [j,h] of hj.knots.entries()){
     const wb=bi.weights[i],wh=hj.weights[j];
     samples.push({node:at[i][j],weight:wb*wh,pb:!bi.start&&!i?wh:0,ph:!hj.start&&!j?wb:0,
       db:{ids:at.map(row=>row[j]),d:basis(bi.knots,b).d},dh:{ids:at[i],d:basis(hj.knots,h).d}});
   }
 }
 const n=2*options.harmonics+1,angles=Array.from({length:n},(_,i)=>i*2*Math.PI/n);
 return {t,w,R,r,nodes,samples,cells,angles,n,headerReachM,branchReachM};
}
export type Section=ReturnType<typeof section>;

// Real periodic cardinal basis. The odd grid has no unpaired Nyquist mode.
export function periodic(a:number,n:number){
 let f=1,d=0;
 for(let k=1;k<=Math.floor(n/2);k++){f+=2*Math.cos(k*a);d-=2*k*Math.sin(k*a);}
 return {f:f/n,d:d/n};
}
