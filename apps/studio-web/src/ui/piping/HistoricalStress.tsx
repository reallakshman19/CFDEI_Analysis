import { beamChordLength, networkLength, type EngineeringWorkspaceState } from "@g3d/core-contracts";
import { triggerTextDownload } from "../eiReportExporter";

/** Mounted instead of the computational modal. Unmount cancels the in-flight WASM worker. */
export function HistoricalStress({state, close}: { state: EngineeringWorkspaceState; close: () => void }) {
  const spec=state.pipeStressSpec!, net=state.pipingNetwork;
  const span=beamChordLength(spec);
  return <div role="dialog" aria-label="Historical pipe stress" className="fixed inset-0 z-50 grid place-items-center bg-slate-950/80">
    <section className="max-w-lg space-y-4 rounded-xl border border-amber-600 bg-slate-900 p-6 text-sm text-slate-100 shadow-xl">
      <h2 className="text-lg font-bold text-amber-300">Historical study · Review required</h2>
      <p>{state.stressBinding ? "The model or study inputs have changed." : "This saved study has no verified link to the drawing."} Previous results are not current.</p>
      <p className="font-mono">Model · {net ? networkLength(net).toFixed(3)+" m" : "unavailable"}<br/>Saved beam chords · {span.toFixed(3)} m</p>
      <p>Review the current network in Analysis and transfer it again to solve. Lengths alone cannot establish a match.</p>
      <div className="flex justify-between">
        <button onClick={()=>triggerTextDownload("historical-stress.json",JSON.stringify({status:"HISTORICAL",spec},null,2),"application/json")}>Export historical inputs</button>
        <button className="rounded bg-sky-700 px-4 py-2" onClick={close}>Close</button>
      </div>
    </section>
  </div>;
}
