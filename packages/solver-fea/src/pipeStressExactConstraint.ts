/** Sparse affine equality elimination. No penalty stiffness; redundant reactions remain indeterminate. */
export interface ExactConstraintRow {id:string;terms:Array<readonly [number,number]>;value:number;}
type Entries=Array<readonly [number,number]>;
interface Pivot {id:string;position:number;terms:Entries;value:number;original:Entries;}
export interface ExactConstraintProjection {dimension:number;freeDofs:number[];rows:Entries[];offset:Float64Array;pivots:Pivot[];redundant:string[];originalIds:string[];}
const TOL=1e-12;
function accumulate(m:Map<number,number>,i:number,x:number){const v=(m.get(i)??0)+x;if(v===0)m.delete(i);else m.set(i,v);}
export function eliminateExactConstraints(n:number,original:readonly ExactConstraintRow[]):ExactConstraintProjection{
 if(!Number.isInteger(n)||n<1)throw Error("Exact constraint HOLD: invalid dimension");
 const ids=new Set<string>(),pivots:Pivot[]=[],redundant:string[]=[];
 for(const [index,r] of original.entries()){
  if(!r.id||ids.has(r.id)||!Number.isFinite(r.value)||!r.terms.length)throw Error("Exact constraint HOLD: invalid row identity/value");ids.add(r.id);
  const m=new Map<number,number>();for(const [i,v] of r.terms){if(!Number.isInteger(i)||i<0||i>=n||!Number.isFinite(v))throw Error("Exact constraint HOLD: invalid row coefficient");accumulate(m,i,v);}
  const scale=Math.max(0,...Array.from(m.values(),Math.abs));if(!(scale>0))throw Error("Exact constraint HOLD: zero original row");
  for(const [i,v] of m)m.set(i,v/scale);let value=r.value/scale;
  const combo=new Map<number,number>([[index,1/scale]]);
  for(const p of pivots){const a=m.get(p.position)??0;if(a===0)continue;m.delete(p.position);for(const [j,v] of p.terms)if(j!==p.position)accumulate(m,j,-a*v);value-=a*p.value;for(const [j,v] of p.original)accumulate(combo,j,-a*v);}
  const max=Math.max(0,...Array.from(m.values(),Math.abs));if(max<=TOL){if(Math.abs(value)>TOL*Math.max(1,Math.abs(r.value/scale)))throw Error("Exact constraint HOLD: inconsistent row "+r.id);redundant.push(r.id);continue;}
  const pos=[...m].sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])||a[0]-b[0])[0][0],d=m.get(pos)!;
  pivots.push({id:r.id,position:pos,terms:[...m].map(([i,v])=>[i,v/d]),value:value/d,original:[...combo].map(([i,v])=>[i,v/d])});
 }
 const constrained=new Set(pivots.map(p=>p.position)),freeDofs=Array.from({length:n},(_,i)=>i).filter(i=>!constrained.has(i));
 const rows:Entries[]=Array.from({length:n},()=>[]),offset=new Float64Array(n);
 freeDofs.forEach((d,i)=>rows[d]=[[i,1]]);
 for(const p of [...pivots].reverse()){const m=new Map<number,number>();let b=p.value;for(const [d,v] of p.terms)if(d!==p.position){b-=v*offset[d];for(const [j,x] of rows[d])accumulate(m,j,-v*x);}
  offset[p.position]=b;rows[p.position]=[...m];}
 return{dimension:n,freeDofs,rows,offset,pivots,redundant,originalIds:original.map(x=>x.id)};
}
export function expandExactProjection(p:ExactConstraintProjection,q:ArrayLike<number>):Float64Array{
 if(q.length!==p.freeDofs.length)throw Error("Exact constraint HOLD: reduced displacement dimension");
 return Float64Array.from(p.rows,(r,i)=>p.offset[i]+r.reduce((s,[j,v])=>s+v*q[j],0));
}
export function projectExactForce(p:ExactConstraintProjection,f:ArrayLike<number>):Float64Array{
 if(f.length!==p.dimension)throw Error("Exact constraint HOLD: force dimension");
 const out=new Float64Array(p.freeDofs.length);for(let i=0;i<p.dimension;i++)for(const [j,v] of p.rows[i])out[j]+=v*f[i];return out;
}
/** Return C^T multiplier decomposition of physical reaction and the remaining unconstrained force. */
export function recoverExactConstraintMultipliers(p:ExactConstraintProjection,reaction:ArrayLike<number>){
 if(reaction.length!==p.dimension)throw Error("Exact constraint HOLD: reaction dimension");
 const remaining=Float64Array.from(reaction),multipliers=new Float64Array(p.originalIds.length);
 for(const pivot of p.pivots){const lambda=remaining[pivot.position];for(const [i,v] of pivot.terms)remaining[i]-=v*lambda;for(const [i,v] of pivot.original)multipliers[i]+=v*lambda;}
 return{multipliers,remaining,indeterminate:[...p.redundant]};
}

function prepareDenseSpdExact(n:number,k:Float64Array){
 const a=Float64Array.from({length:n},(_,i)=>{const v=k[i*n+i];if(!Number.isFinite(v)||v<=0)throw Error("Exact constraint HOLD: singular reduced stiffness diagonal");return 1/Math.sqrt(v);}),L=new Float64Array(n*n);
 for(let i=0;i<n;i++)for(let j=0;j<=i;j++){let x=k[i*n+j]*a[i]*a[j];for(let h=0;h<j;h++)x-=L[i*n+h]*L[j*n+h];if(i===j){if(!Number.isFinite(x)||x<=0)throw Error("Exact constraint HOLD: singular or indefinite reduced stiffness");L[i*n+j]=Math.sqrt(x);}else L[i*n+j]=x/L[j*n+j];}
 return (f:Float64Array)=>{const y=new Float64Array(n),z=new Float64Array(n);for(let i=0;i<n;i++){let v=f[i]*a[i];for(let j=0;j<i;j++)v-=L[i*n+j]*y[j];y[i]=v/L[i*n+i];}for(let i=n-1;i>=0;i--){let v=y[i];for(let j=i+1;j<n;j++)v-=L[j*n+i]*z[j];z[i]=v/L[i*n+i];}
 return z.map((v,i)=>v*a[i]);};
}
export interface ExactLinearResult{displacements:number[];constraintReactions:number[];unbalanced:number[];redundant:string[];maxConstraintError:number;relativeResidual:number;}
/** Independent bounded dense solution on the exact affine nullspace, not a penalty approximation. */
export function prepareExactLinearSystem(n:number,k:Float64Array,rows:ExactConstraintRow[]){
 if(k.length!==n*n||!k.every(Number.isFinite))throw Error("Exact constraint HOLD: invalid matrix");
 for(let i=0;i<n;i++)for(let j=0;j<i;j++)if(Math.abs(k[i*n+j]-k[j*n+i])>1e-12*Math.max(1,Math.abs(k[i*n+j]),Math.abs(k[j*n+i])))throw Error("Exact constraint HOLD: asymmetric stiffness");
 const p=eliminateExactConstraints(n,rows),nf=p.freeDofs.length,kr=new Float64Array(nf*nf),offsetLoad=new Float64Array(n);
 for(let i=0;i<n;i++)for(let j=0;j<n;j++){const v=k[i*n+j];offsetLoad[i]+=v*p.offset[j];if(v!==0)for(const [a,x] of p.rows[i])for(const [b,y] of p.rows[j])kr[a*nf+b]+=x*v*y;}
 const factor=nf?prepareDenseSpdExact(nf,kr):null;
 return (f:Float64Array,homogeneous=false):ExactLinearResult=>{
 if(f.length!==n||!f.every(Number.isFinite))throw Error("Exact constraint HOLD: invalid force");
 const effective=homogeneous?f:Float64Array.from(f,(v,i)=>v-offsetLoad[i]),q=factor?factor(projectExactForce(p,effective)):new Float64Array(0);
 const u=homogeneous?Float64Array.from(p.rows,r=>r.reduce((sum,[j,v])=>sum+q[j]*v,0)):expandExactProjection(p,q),r=new Float64Array(n);
 for(let i=0;i<n;i++){let v=-f[i];for(let j=0;j<n;j++)v+=k[i*n+j]*u[j];r[i]=v;}
 const re=recoverExactConstraintMultipliers(p,r),relativeResidual=Math.hypot(...re.remaining)/Math.max(1,Math.hypot(...f),Math.hypot(...r));
 const maxConstraintError=Math.max(0,...rows.map(c=>Math.abs(c.terms.reduce((v,[i,a])=>v+a*u[i],0)-(homogeneous?0:c.value))));
 if(!Number.isFinite(relativeResidual)||relativeResidual>1e-6||!Number.isFinite(maxConstraintError)||maxConstraintError>1e-10)throw Error("Exact constraint HOLD: independent full physical force or closure residual failed");
 return{displacements:Array.from(u),constraintReactions:Array.from(re.multipliers),unbalanced:Array.from(re.remaining),redundant:re.indeterminate,maxConstraintError,relativeResidual};
 };
}
export function solveExactLinearConstraints(n:number,k:Float64Array,f:Float64Array,rows:ExactConstraintRow[]):ExactLinearResult{return prepareExactLinearSystem(n,k,rows)(f);}
