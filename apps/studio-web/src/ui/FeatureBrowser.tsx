import type {
  FeaResultPayload,
  FeaStudySpec,
  Generic3dDocument,
  ModalResultPayload,
  ThermalResultPayload,
  VolumeMeshPayload,
} from "@g3d/core-contracts";

export interface FeatureBrowserProps {
  workspace: "model" | "simulate";
  doc: Generic3dDocument;
  selectedNodeIds: string[];
  study: FeaStudySpec;
  activeMesh: VolumeMeshPayload | null;
  activeResult: FeaResultPayload | null;
  activeModal: ModalResultPayload | null;
  activeThermal: ThermalResultPayload | null;
  onSelectNode: (nodeId: string, additive: boolean) => void;
  onToggleVisibility: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onRemoveConstraint: (id: string) => void;
  onRemoveLoad: (id: string) => void;
  onRemoveThermalBc: (id: string) => void;
  onSelectModeIndex?: (idx: number) => void;
  activeModeIndex?: number;
}

export function FeatureBrowser({
  workspace, doc, selectedNodeIds, study, activeMesh, activeResult, activeModal, activeThermal,
  onSelectNode, onToggleVisibility, onDeleteNode, onRemoveConstraint, onRemoveLoad, onRemoveThermalBc,
  onSelectModeIndex, activeModeIndex = 0,
}: FeatureBrowserProps) {
  const selectedSet = new Set(selectedNodeIds);

  if (workspace === "model") {
    return (
      <div className="flex flex-1 flex-col overflow-hidden text-xs">
        <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <span>Feature Tree</span>
          <span className="font-mono text-[10px] text-slate-500">{doc.rootNodeIds.length} bodies</span>
        </div>

        <ul className="flex-1 space-y-1 overflow-y-auto p-2">
          {doc.rootNodeIds.map((id) => {
            const node = doc.nodes[id];
            if (!node) return null;
            const isSel = selectedSet.has(id);
            const badge =
              node.type === "primitive" ? node.op.kind
              : node.type === "boolean" ? node.booleanOp
              : node.type;
            return (
              <li key={id} className={`group flex items-center gap-1 rounded px-1.5 py-1 ${isSel ? "bg-sky-600/25 ring-1 ring-sky-500/60" : "hover:bg-slate-800/70"}`}>
                <button
                  type="button"
                  onClick={() => onToggleVisibility(id)}
                  title={node.visible ? "Hide body" : "Show body"}
                  className={`w-5 text-center font-mono text-[11px] ${node.visible ? "text-slate-300" : "text-slate-600"}`}
                >
                  {node.visible ? "●" : "○"}
                </button>
                <button
                  type="button"
                  onClick={(e) => onSelectNode(id, e.ctrlKey || e.metaKey || e.shiftKey)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                >
                  <span className={`truncate font-medium ${node.visible ? "text-slate-100" : "text-slate-500 line-through"}`}>
                    {node.name}
                  </span>
                  <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                    {badge}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteNode(id)}
                  title="Delete node"
                  className="hidden rounded px-1 text-slate-500 hover:bg-slate-700 hover:text-rose-300 group-hover:inline-block"
                >
                  ×
                </button>
              </li>
            );
          })}
          {doc.rootNodeIds.length === 0 && (
            <li className="p-2 text-slate-500">
              Use the top ribbon to create solids or choose <span className="text-sky-400">Load Demo...</span>.
            </li>
          )}
        </ul>

        <div className="border-t border-slate-800 px-3 py-1.5 font-mono text-[10px] text-slate-500">
          Tip: Ctrl+Click 2+ bodies for Boolean
        </div>
      </div>
    );
  }

  // Simulate Study Tree
  const thermalBcs = study.thermalSettings?.boundaries ?? [];
  return (
    <div className="flex flex-1 flex-col overflow-y-auto p-2.5 text-xs space-y-3">
      <div className="border-b border-slate-800 pb-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">Study Tree</div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-300">{study.name}</div>
      </div>

      <section className="space-y-1">
        <div className="font-semibold text-slate-300">Supports ({study.constraints.length})</div>
        {study.constraints.length === 0 && <div className="font-mono text-[10px] text-slate-500">None assigned</div>}
        {study.constraints.map((c) => (
          <div key={c.id} className="flex items-center justify-between rounded bg-slate-950/70 px-2 py-1 font-mono text-[10px] text-emerald-200">
            <span className="truncate">{c.kind} · F#{c.targets[0]?.entityId ?? "?"}</span>
            <button type="button" onClick={() => onRemoveConstraint(c.id)} className="text-slate-500 hover:text-rose-400">×</button>
          </div>
        ))}
      </section>

      <section className="space-y-1">
        <div className="font-semibold text-slate-300">Mechanical Loads ({study.loads.length})</div>
        {study.loads.length === 0 && <div className="font-mono text-[10px] text-slate-500">None assigned</div>}
        {study.loads.map((l) => (
          <div key={l.id} className="flex items-center justify-between rounded bg-slate-950/70 px-2 py-1 font-mono text-[10px] text-amber-200">
            <span className="truncate">
              {l.kind === "gravity" ? "Gravity" : l.kind === "pressure" ? `P=${(l.pressurePa / 1e6).toFixed(2)} MPa` : `F=[${l.vectorN.join(",")}]N`}
            </span>
            <button type="button" onClick={() => onRemoveLoad(l.id)} className="text-slate-500 hover:text-rose-400">×</button>
          </div>
        ))}
      </section>

      {(study.analysisType === "thermal_steady" || study.analysisType === "coupled_thermal_static") && (
        <section className="space-y-1">
          <div className="font-semibold text-slate-300">Thermal BCs ({thermalBcs.length})</div>
          {thermalBcs.length === 0 && <div className="font-mono text-[10px] text-slate-500">None assigned</div>}
          {thermalBcs.map((b) => (
            <div key={b.id} className="flex items-center justify-between rounded bg-slate-950/70 px-2 py-1 font-mono text-[10px] text-rose-200">
              <span className="truncate">
                {b.kind === "fixed_temp" ? `T=${b.temperatureC}°C` : b.kind === "convection" ? `h=${b.hWm2K} (${b.ambientTempC}°C)` : `q=${b.fluxWm2} W/m²`}
              </span>
              <button type="button" onClick={() => onRemoveThermalBc(b.id)} className="text-slate-500 hover:text-rose-400">×</button>
            </div>
          ))}
        </section>
      )}

      {activeMesh && (
        <section className="space-y-0.5 rounded border border-slate-800 bg-slate-950/70 p-2 font-mono text-[10px] text-slate-400">
          <div className="font-semibold text-slate-200">Mesh Audit ({activeMesh.elementType.toUpperCase()})</div>
          <div>Elems: {activeMesh.qualityStats.elementCount.toLocaleString()} · Nodes: {activeMesh.qualityStats.nodeCount.toLocaleString()}</div>
          <div>Min Jac: {activeMesh.qualityStats.minScaledJacobian.toFixed(3)} · AR: {activeMesh.qualityStats.maxAspectRatio.toFixed(2)} · Inv: {activeMesh.qualityStats.invertedElementCount}</div>
        </section>
      )}

      {activeModal && (
        <section className="space-y-1">
          <div className="font-semibold text-sky-300">Natural Modes ({activeModal.modes.length})</div>
          <div>{activeModal.formulation??"FE"} · {activeModal.dofCount.toLocaleString()} solver DOFs · {activeModal.iterations} iterations · {activeModal.converged?"Converged":"NOT CONVERGED — held"}; mode shapes are normalized.</div>
          <div>Cumulative directional effective mass X/Y/Z: {[0,1,2].map(i=>(100*activeModal.modes.reduce((v,m)=>v+m.effectiveMassRatio[i],0)).toFixed(1)+"%").join(" / ")}</div>
          <div className="max-h-36 space-y-1 overflow-y-auto">
            {activeModal.modes.map((m, idx) => (
              <button
                key={m.modeIndex}
                type="button"
                onClick={() => onSelectModeIndex?.(idx)}
                className={`flex w-full items-center justify-between rounded px-2 py-1 font-mono text-[10px] ${
                  activeModeIndex === idx ? "bg-sky-600/30 text-sky-100 ring-1 ring-sky-500" : "bg-slate-950/70 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <span>Mode {m.modeIndex}</span>
                <span>{m.frequencyHz.toFixed(2)} Hz{m.residualNorm!==undefined?` · residual ${m.residualNorm.toExponential(1)}`:""}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {activeThermal && (
        <section className="space-y-0.5 rounded border border-rose-900/60 bg-rose-950/30 p-2 font-mono text-[10px] text-rose-200">
          <div className="font-semibold">Thermal Summary</div>
          <div>T: {activeThermal.minTemp.toFixed(1)} .. {activeThermal.maxTemp.toFixed(1)} °C</div>
          <div>Max Flux: {activeThermal.maxFluxWm2.toFixed(1)} W/m²</div>
          <div>Bal Err: {(activeThermal.energyBalanceRelError * 100).toExponential(1)}%</div>
        </section>
      )}

      {activeResult && (
        <section className="space-y-0.5 rounded border border-emerald-900/60 bg-emerald-950/30 p-2 font-mono text-[10px] text-emerald-200">
          <div className="font-semibold">Static Summary</div>
          <div>Max VM: {(activeResult.maxVonMisesPa / 1e6).toFixed(2)} MPa</div>
          <div>Max Disp: {(activeResult.maxDisplacementM * 1000).toFixed(3)} mm</div>
          <div>Min SF: {activeResult.minSafetyFactor.toFixed(2)}×</div>
        </section>
      )}
    </div>
  );
}
