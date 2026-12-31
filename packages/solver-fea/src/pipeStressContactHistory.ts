import type { PipeStressHistoryStep,ExactContactHistoryReceipt } from "@g3d/core-contracts";
export type Slip2 = [number, number];
/** Trial Coulomb return mapping; caller commits trial slip only upon equilibrium. */
export function frictionReturn(u: Slip2, committed: Slip2, k: number, normalN: number, mu: number) {
  if (normalN <= 0 || mu <= 0) return { reaction: [0,0] as Slip2, slip: [...u] as Slip2, sliding: false, tangent: [0,0,0] as [number,number,number] };
  const tx=-k*(u[0]-committed[0]), tz=-k*(u[1]-committed[1]), norm=Math.hypot(tx,tz), cap=mu*normalN;
  if (norm<=cap) return {reaction:[tx,tz] as Slip2,slip:[...committed] as Slip2,sliding:false,tangent:[k,k,0] as [number,number,number]};
  const sx=tx/norm, sz=tz/norm, rx=cap*sx, rz=cap*sz, ct=k*cap/norm;
  return {reaction:[rx,rz] as Slip2,slip:[u[0]+rx/k,u[1]+rz/k] as Slip2,sliding:true,tangent:[ct*(1-sx*sx),ct*(1-sz*sz),-ct*sx*sz] as [number,number,number]};
}
export interface TrialState { converged: boolean; residual: number; iterations: number;exactContacts?:ExactContactHistoryReceipt[] }
export function advancePipePath<T extends TrialState>(caseId:string, from:Float64Array, to:Float64Array, initial:T|undefined, history:boolean, solve:(f:Float64Array,seed:T|undefined,fraction?:number)=>T, receipts:PipeStressHistoryStep[],schedule?:readonly number[]): T {
  let state=initial, fraction=0, step=history?1/8:1, attempts=0;
  while(fraction<1-1e-12 && attempts++<512){
    const target=schedule?schedule[attempts-1]:Math.min(1,fraction+step);if(target===undefined)throw Error("Pipe stress HOLD: reviewed load schedule did not reach full load.");const f=Float64Array.from(from,(v,i)=>v+target*(to[i]-v));
    let trial:T|undefined, reason:string|undefined;
    try {trial=solve(f,state,target);} catch(e){reason=e instanceof Error?e.message:String(e);}
    const accepted=Boolean(trial?.converged);
    receipts.push({caseId,fraction:target,accepted,residual:trial&&Number.isFinite(trial.residual)?trial.residual:null,iterations:trial?.iterations??0,reason:accepted?undefined:(reason??"Residual did not converge"),...(accepted&&trial?.exactContacts?{exactContacts:trial.exactContacts}:{})});
    if(accepted){state=trial; fraction=target;step=Math.min(history?1/8:1,step*2);}
    else {if(schedule)throw Error(`Pipe stress HOLD: ${caseId} reviewed fraction ${target} rejected; no changed source schedule. Cause: ${reason??"Residual did not converge"}.`);step/=2;if(step<1/1024)throw new Error(`Pipe stress HOLD: ${caseId} rejected near fraction ${target}; no accepted final state. Cause: ${reason??"Residual did not converge"}.`);}
  }
  if(fraction<1-1e-12||!state)throw new Error(`Pipe stress HOLD: ${caseId} step limit.`);
  return state;
}
