import type {PipingStructuralSource} from "@g3d/core-contracts";

export function SourceProcessLedger({source}:{source:PipingStructuralSource}){
 const rows=Object.values(source.operatingEvidence);
 const mass=rows.filter(x=>x.componentDryMassKg!==undefined);
 const sum=mass.reduce((a,x)=>a+x.componentDryMassKg!,0);
 const fmt=(v:number|undefined)=>v===undefined?"not supplied":Number(v.toFixed(6)).toString();
 return <details><summary>Source process and component mass ledger ({rows.length})</summary>
 <p>Source-only inventory, not mechanical assignment. {mass.length} explicit dry mass records · {fmt(sum)} kg total known dry component mass; missing quantities are not zero. Do not add a component mass to an overlapping pipe representation.</p>
 <div className="max-h-56 overflow-y-auto">{rows.map(r=><p key={r.componentId} className="border-t border-slate-700 py-1 break-words">
 {r.componentKind} · {r.componentId}<br/>
 Material {r.materialId??"not supplied"} · T installed/operating {fmt(r.installationTempC)}/{fmt(r.temperature1C)} °C · P {fmt(r.pressure1Pa)} Pa ({r.pressureBasis??"unknown basis"})<br/>
 CA {fmt(r.corrosionAllowanceMm)} mm · insulation {fmt(r.insulationThicknessMm)} mm · {fmt(r.insulationMassKgM)} kg/m · component dry mass {fmt(r.componentDryMassKg)} kg ({r.dryMassConflict?"CONFLICT — review source":r.dryMassBasis??"not supplied"})
 </p>)}</div>
 </details>;
}
