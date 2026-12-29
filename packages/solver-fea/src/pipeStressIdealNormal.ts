import {solveExactLinearConstraints,type ExactConstraintRow,type ExactLinearResult} from "./pipeStressExactConstraint";
export interface IdealNormalContact {id:string;terms:ExactConstraintRow["terms"];gapM:number;bilateral:boolean;stiffnessNm?:number;}
interface NormalRecord{id:string;active:boolean;normalForceN:number;clearanceM:number;reaction:Array<[number,number]>;stiffnessNm?:number;}
export interface NormalContactTrial{linear:ExactLinearResult;contacts:NormalRecord[];physicalReaction:number[];freeResidual:number;iterations:number;converged:boolean;}
/** First exact normal-only branch; ideal contacts are affine equalities active only when bearing. */
export function solveExactNormalContacts(n:number,k:Float64Array,f:Float64Array,base:ExactConstraintRow[],contacts:IdealNormalContact[],seed?:readonly boolean[]):NormalContactTrial{
 if(k.length!==n*n||f.length!==n)throw Error("Exact normal HOLD: invalid stiffness/force size");
 const ids=new Set(base.map(c=>c.id));for(const c of contacts){if(!c.id||ids.has(c.id)||!c.terms.length||c.terms.some(([i,v])=>!Number.isInteger(i)||i<0||i>=n||!Number.isFinite(v))||!Number.isFinite(c.gapM)||c.gapM<0||c.stiffnessNm!==undefined&&(!Number.isFinite(c.stiffnessNm)||c.stiffnessNm<=0)||c.bilateral&&c.gapM!==0)throw Error("Exact normal HOLD: invalid contact identity/gap/stiffness");ids.add(c.id);}
 const active=contacts.map((c,i)=>c.bilateral||(seed?.[i]??c.gapM===0)),visited=new Set<string>(),attempted=new Set<number>();
 const tolN=1e-6,tolU=1e-10;
 for(let iter=0;iter<100;iter++){
  const key=active.map(Number).join("");if(visited.has(key))throw Error("Exact normal HOLD: repeated incompatible contact active set");visited.add(key);
  const K=new Float64Array(k),F=new Float64Array(f),rows=[...base],rowIndex=new Map<number,number>();
  for(const [i,c] of contacts.entries())if(active[i]){
   const plane=-c.gapM;
   if(c.stiffnessNm===undefined){rowIndex.set(i,rows.length);rows.push({id:c.id,terms:c.terms,value:plane});}
   else for(const [a,x] of c.terms){F[a]+=c.stiffnessNm*plane*x;for(const [b,y] of c.terms)K[a*n+b]+=c.stiffnessNm*x*y;}
  }
  let linear:ExactLinearResult;try{linear=solveExactLinearConstraints(n,K,F,rows);}
  catch(e){
    const candidate=contacts.map((c,i)=>({i,projection:c.terms.reduce((sum,[d,v])=>sum+f[d]*v,0)})).filter(q=>!active[q.i]&&!attempted.has(q.i)).sort((a,b)=>a.projection-b.projection||a.i-b.i)[0];
    if(candidate&&/singular|invalid reduced stiffness diagonal/i.test(String(e))){active[candidate.i]=true;attempted.add(candidate.i);continue;}throw e;
  }
  if(linear.redundant.length)throw Error("Exact normal HOLD: indeterminate overlapping constraint reaction ownership");
  const records=contacts.map((c,i)=>{const closure=c.gapM+c.terms.reduce((s,[d,v])=>s+v*linear.displacements[d],0);const force=!active[i]?0:c.stiffnessNm===undefined?linear.constraintReactions[rowIndex.get(i)!]:-c.stiffnessNm*closure;return{id:c.id,active:active[i],normalForceN:force,clearanceM:closure,reaction:c.terms.map(([d,v])=>[d,v*force] as [number,number]),stiffnessNm:c.stiffnessNm};});
  const open=records.map((v,i)=>({v,i})).filter(({v,i})=>active[i]&&!contacts[i].bilateral&&v.normalForceN< -tolN).sort((a,b)=>a.v.normalForceN-b.v.normalForceN||a.i-b.i)[0];
  if(open){active[open.i]=false;continue;}
  const close=records.map((v,i)=>({v,i})).filter(({v,i})=>!active[i]&&v.clearanceM< -tolU).sort((a,b)=>a.v.clearanceM-b.v.clearanceM||a.i-b.i)[0];if(close){active[close.i]=true;continue;}
  for(const [i,c] of records.entries()){if(active[i]&&Math.abs(c.clearanceM+(c.stiffnessNm===undefined?0:c.normalForceN/c.stiffnessNm))>tolU)throw Error("Exact normal HOLD: original contact closure mismatch");}
  const physicalReaction=new Float64Array(n);
  base.forEach((r,i)=>r.terms.forEach(([j,v])=>physicalReaction[j]+=v*linear.constraintReactions[i]));records.forEach(c=>c.reaction.forEach(([j,v])=>physicalReaction[j]+=v));
  const residual=Float64Array.from({length:n},(_,i)=>linear.displacements.reduce((s,x,j)=>s+k[i*n+j]*x,0)-f[i]-physicalReaction[i]);
  const freeResidual=Math.hypot(...residual)/Math.max(1,Math.hypot(...f),Math.hypot(...physicalReaction));if(!Number.isFinite(freeResidual)||freeResidual>1e-6)throw Error("Exact normal HOLD: original physical equilibrium mismatch");
  return{linear,contacts:records,physicalReaction:Array.from(physicalReaction),freeResidual,iterations:iter+1,converged:true};
 }
 throw Error("Exact normal HOLD: iteration limit");
}
