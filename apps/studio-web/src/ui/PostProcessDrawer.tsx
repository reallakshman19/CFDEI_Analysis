import type {
  FeaResultPayload,
  FeaStudySpec,
  Generic3dDocument,
  ModalResultPayload,
  StressLinearizationPayload,
  ThermalResultPayload,
  Vec3,
  VolumeMeshPayload,
  VolumetricSlicePayload,
} from "@g3d/core-contracts";
import type { PinnedFeaProbe } from "@g3d/viewport-gpu";
import { useState } from "react";
import { downloadEngineeringReportHtml } from "./engineeringReport";
import { PinnedProbesPanel } from "./PinnedProbesPanel";
import { StressLinearizationPanel } from "./StressLinearizationPanel";
import { VolumetricSlicePanel, type SlicePlaneState } from "./VolumetricSlicePanel";

export interface PostProcessDrawerProps {
  doc: Generic3dDocument;
  study: FeaStudySpec;
  mesh: VolumeMeshPayload | null;
  staticResult: FeaResultPayload | null;
  modalResult: ModalResultPayload | null;
  thermalResult: ThermalResultPayload | null;
  deformScale: number;
  sliceState: SlicePlaneState;
  activeSlice: VolumetricSlicePayload | null;
  sliceBusy: boolean;
  onSliceChange: (next: SlicePlaneState) => void;
  linearization: StressLinearizationPayload | null;
  linBusy: boolean;
  linError: string | null;
  onRunLinearization: (a: Vec3, b: Vec3, samples: number) => void;
  pinnedProbes: readonly PinnedFeaProbe[];
  pinModeEnabled: boolean;
  onTogglePinMode: (enabled: boolean) => void;
  onRenamePin: (id: string, label: string) => void;
  onRemovePin: (id: string) => void;
  onClearPins: () => void;
}

export function PostProcessDrawer(props: PostProcessDrawerProps) {
  const [tab, setTab] = useState<"slice" | "asme" | "probes" | "report">("slice");

  return (
    <div className="border-t border-slate-800 bg-slate-900/90 px-3 py-2.5 text-xs">
      <div className="mb-2 flex items-center gap-1 rounded bg-slate-950 p-0.5 font-mono text-[10px]">
        {(["slice", "asme", "probes", "report"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 rounded py-1 uppercase ${
              tab === t ? "bg-sky-600 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "slice" && (
        <VolumetricSlicePanel
          mesh={props.mesh}
          displayUnit={props.doc.displayUnit}
          state={props.sliceState}
          activeSlice={props.activeSlice}
          busy={props.sliceBusy}
          onChange={props.onSliceChange}
        />
      )}

      {tab === "asme" && (
        <StressLinearizationPanel
          mesh={props.mesh}
          displayUnit={props.doc.displayUnit}
          pinnedProbes={props.pinnedProbes}
          linearization={props.linearization}
          busy={props.linBusy}
          errorText={props.linError}
          onRunLinearization={props.onRunLinearization}
        />
      )}

      {tab === "probes" && (
        <PinnedProbesPanel
          pins={props.pinnedProbes}
          pinModeEnabled={props.pinModeEnabled}
          deformScale={props.deformScale}
          studyName={props.study.name}
          onTogglePinMode={props.onTogglePinMode}
          onRenamePin={props.onRenamePin}
          onRemovePin={props.onRemovePin}
          onClearPins={props.onClearPins}
        />
      )}

      {tab === "report" && (
        <div className="space-y-2 text-xs">
          {props.staticResult?.equilibriumAudit && (
            <div className="space-y-0.5 rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px] text-slate-300">
              <div className="font-semibold text-emerald-300">Equilibrium Audit</div>
              <div>Force Err: {(props.staticResult.equilibriumAudit.forceBalanceRelError * 100).toExponential(2)}%</div>
              <div>Moment Err: {(props.staticResult.equilibriumAudit.momentBalanceRelError * 100).toExponential(2)}%</div>
              <div>Applied F (N): {props.staticResult.equilibriumAudit.totalAppliedForceN.map(v=>v.toFixed(2)).join(", ")}</div><div>Reaction F (N): {props.staticResult.equilibriumAudit.totalReactionForceN.map(v=>v.toFixed(2)).join(", ")}</div><div>Applied M (Nm): {props.staticResult.equilibriumAudit.totalAppliedMomentNm.map(v=>v.toFixed(2)).join(", ")}</div><div>Reaction M (Nm): {props.staticResult.equilibriumAudit.totalReactionMomentNm.map(v=>v.toFixed(2)).join(", ")}</div><div>Max Jump: {props.staticResult.equilibriumAudit.maxStressDiscontinuityPa===undefined?"Not assessed":`${(props.staticResult.equilibriumAudit.maxStressDiscontinuityPa / 1e6).toFixed(2)} MPa`}</div>
            </div>
          )}
          <button
            type="button"
            disabled={!props.mesh}
            onClick={() =>
              downloadEngineeringReportHtml({
                doc: props.doc,
                study: props.study,
                mesh: props.mesh,
                staticResult: props.staticResult,
                modalResult: props.modalResult,
                thermalResult: props.thermalResult,
                linearization: props.linearization,
                pinnedProbes: props.pinnedProbes,
              })
            }
            className="w-full rounded bg-emerald-600 py-1.5 font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            Download Engineering Report (.HTML)
          </button>
        </div>
      )}
    </div>
  );
}
