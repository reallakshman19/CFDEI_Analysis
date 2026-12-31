import {cross3,dot3,minus,plus,times,unit3,type Vec3 as V} from "@g3d/core-contracts";
import type {Tee} from "./toeDistance";
import type {FaceReference} from "./signedComparison";
import {physicalDeck} from "./independentStations";
import {normalized} from "./TeeReference";

type Cell={x:V[];u:number[][][]};
type Packet={format:string;deck:Tee["deck"];cells:Record<number,Cell>;meshHash:string;digest:string;
 rows:(Omit<FaceReference["rows"][number],"inner"|"outer">&{innerElements:number[];outerElements:number[]})[]};
const nodes:V[]=[];
for(let z=-1;z<=1;z++)for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++)
 if([x,y,z].filter(v=>!v).length<=1)nodes.push([x,y,z]);
const zero=():V=>[0,0,0];
function map(c:Cell,a:V){
 let pos=zero();
 const J=[zero(),zero(),zero()],D:number[][]=[];
 for(const [i,n] of nodes.entries()){
   const edge=n.indexOf(0),b=n.map((v,k)=>1+v*a[k]);
   const g=edge<0?dot3(n,a)-2:2*(1-a[edge]**2);
   const prod=b[0]*b[1]*b[2];
   pos=plus(pos,times(c.x[i],prod*g/8));
   D.push(n.map((v,k)=>{
     const d=(v*b[(k+1)%3]*b[(k+2)%3]*g+prod*(edge<0?v:edge===k?-4*a[k]:0))/8;
     J[k]=plus(J[k],times(c.x[i],d));return d;
   }));
 }
 const det=dot3(J[0],cross3(J[1],J[2]));
 if(!(det>0))throw Error("Invalid HEX20 orientation.");
 const dual=J.map((_,k)=>times(cross3(J[(k+1)%3],J[(k+2)%3]),1/det));
 return {pos,D,dual};
}
function tensor(c:Cell,p:V,load:number[],A:V,T:V,G:number,nu:number){
 if(c?.x.length!==20||c.u.length!==20||!c.x.every(v=>v.length===3&&v.every(Number.isFinite)))
   throw Error("Expected 20 physical nodes.");
 let a=zero();
 for(let step=0;step<12;step++){
   const {pos,dual}=map(c,a),r=minus(p,pos);
   if(Math.hypot(...r)<1e-13)break;
   a=plus(a,dual.map(v=>dot3(v,r)) as V);
 }
 const {pos,D,dual}=map(c,a);
 if(Math.hypot(...minus(p,pos))>1e-11||!a.every(v=>Math.abs(v)<=1.03))
   throw Error("Gauge outside HEX20 mapping.");
 const grad=[zero(),zero(),zero()];
 for(let i=0;i<20;i++){
   if(c.u[i].length!==3)throw Error("Expected three displacement directions.");
   const d=dual.reduce((s,v,k)=>plus(s,times(v,D[i][k])),zero());
   c.u[i].forEach((row,j)=>{
     if(row.length!==4||!row.every(Number.isFinite))throw Error("Check pressure and moment fields.");
     grad[j]=plus(grad[j],times(d,row.reduce((s,v,k)=>s+v*load[k],0)));
   });
 }
 const deriv=(v:V,w:V)=>dot3(v,grad.map(g=>dot3(g,w)) as V);
 const hydro=2*G*nu/(1-2*nu)*grad.reduce((s,v,k)=>s+v[k],0);
 return [2*G*deriv(A,A)+hydro,2*G*deriv(T,T)+hydro,G*(deriv(A,T)+deriv(T,A))] as V;
}
export function recoverSolid(level:Tee,file:Packet):FaceReference{
 const d=level.deck;
 const deck={...file.deck,internalPressurePa:d.internalPressurePa,branchMomentNm:d.branchMomentNm};
 if(file.format!=="HEX20-SI-bore-MPa-500Nm-v1"||!deck.rightHand||!deck.borePressure||!d.rightHand||
    normalized(physicalDeck(deck))!==normalized(physicalDeck(d))||file.rows.length!==32)
   throw Error("Check HEX20 format, material, cylinders and bore loading.");
 const load=[d.internalPressurePa/1e6,...d.branchMomentNm.map(v=>v/500)];
 const G=d.youngsModulusPa/1e6/(2+2*d.poissonsRatio);
 const rows=file.rows.map(r=>{
   const A:V=r.side==="branch"?[0,1,0]:[1,0,0];
   const T=cross3(unit3(minus(r.point,times(A,dot3(A,r.point)))),A);
   function face(ids:number[],p?:V){
     if(!p||!ids.length||ids.length>8||new Set(ids).size!==ids.length||!ids.every(i=>Number.isSafeInteger(i)&&i>=0))
       throw Error("Check gauge and unique element IDs.");
     return times(ids.reduce((s,id)=>plus(s,tensor(file.cells[id],p,load,A,T,G,d.poissonsRatio)),zero()),1/ids.length);
   }
   return {...r,outer:face(r.outerElements,r.outerPoint),inner:face(r.innerElements,r.innerPoint)};
 });
 return {deck,rows,kind:"solid",axes:"axial-normalCrossAxial",weight:"equal",meshHash:file.meshHash,
   digest:file.digest,method:"HEX20 displacement recovery · 3D elasticity · pressure and moment superposition"};
}
