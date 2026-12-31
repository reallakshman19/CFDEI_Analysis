import {resection} from "./piping/modelCommands";
import {
  DEFAULT_MATERIAL_ID,
  type EmpiricalFieldMap,
  type EmpiricalMethodId,
  type FeaResultPayload,
  type FeaStudySpec,
  type Generic3dDocument,
  type MaterialSpec,
  type ModalResultPayload,
  type PipeScheduleInfo,
  type PipingNetworkSpec, type PipeStressReviewInput,type PriorColdMechanicalProjection,type PriorColdScheduleReceipt,
  type PipingNodeSpec,
  type PipingScreeningReport,
  type PipingSegmentSpec,
  type StressLinearizationPayload,
  type ThermalResultPayload,
  type Vec3,
  type VolumeMeshPayload,
  type VolumetricSlicePayload,
  type WorkerProgress,
} from "@g3d/core-contracts";
import type { PinnedFeaProbe, PipingPickHit, ViewportPickHit } from "@g3d/viewport-gpu";
import { lazy, Suspense } from "react";
import { historyManager } from "../state";
import { buildEiDemoNetwork, type EiDemoNetworkId } from "./eiDemoNetworks";
const FeatureBrowser = lazy(() => import("./FeatureBrowser").then(m => ({default:m.FeatureBrowser})));
import { deleteSelectedEntity } from "./piping/aivFivNetworkOps";
const PropertiesInspector = lazy(() => import("./PropertiesInspector").then(m => ({default:m.PropertiesInspector})));
import type {EiPrototypeTool} from "./piping/eiPrototypeControlCatalog";
import type { StudioWorkspaceMode } from "./StudioRibbon";
import { deleteNodeCommand, updateNodeCommand } from "./useCadActions";
import { assignMaterialCommand } from "./useEngineeringCoupling";
import type { SlicePlaneState } from "./VolumetricSlicePanel";

const PipingBrowserPanel = lazy(() => import("./piping/PipingBrowserPanel").then((m) => ({ default: m.PipingBrowserPanel })));
const PipingInspectorPanel = lazy(() => import("./piping/PipingInspectorPanel").then((m) => ({ default: m.PipingInspectorPanel })));
const PostProcessDrawer = lazy(() => import("./PostProcessDrawer").then((m) => ({ default: m.PostProcessDrawer })));
const SimulateInspector = lazy(() => import("./SimulateInspector").then((m) => ({ default: m.SimulateInspector })));

export interface StudioLeftSidebarProps {
  workspace: StudioWorkspaceMode;
  doc: Generic3dDocument;
  selectedNodeIds: string[];
  study: FeaStudySpec;
  activeMesh: VolumeMeshPayload | null;
  activeResult: FeaResultPayload | null;
  activeModal: ModalResultPayload | null;
  activeThermal: ThermalResultPayload | null;
  activeModeIndex: number;
  pipingNet: PipingNetworkSpec;
  pipingReport: PipingScreeningReport | null;
  pipingSel: PipingPickHit | null;
  onSelectNode: (id: string, add: boolean) => void;
  onDeleteNode: (id: string) => void;
  onStudyChange: (next: FeaStudySpec) => void;
  onSelectModeIndex: (idx: number) => void;
  onSetPipingSel: (hit: PipingPickHit | null) => void;
  onSetPipingNet: (next: PipingNetworkSpec, label?: string) => void;
  onNewBlankPiping: () => void;
  onOpenEiTool?: (tool:EiPrototypeTool)=>void;
  onTriggerPcfImport: () => void;
  onTriggerEitImport?: () => void;
  onTriggerUxmlImport?: () => void;
  onTriggerJsonNetImport: () => void;
  onPushPipingToStress: (review: PipeStressReviewInput) => void;
  onPushPriorPipingToStress:(p:PriorColdMechanicalProjection,s:PriorColdScheduleReceipt)=>void;
  onFitViewport: () => void;
}

export function StudioLeftSidebar(p: StudioLeftSidebarProps) {
  if (p.workspace === "piping") {
    if (!p.pipingReport) return <div className="p-3 text-xs text-slate-400">Loading EI piping engine...</div>;
    return (
      <Suspense fallback={null}>
        <PipingBrowserPanel
          network={p.pipingNet}
          report={p.pipingReport}
          selectedId={p.pipingSel?.id ?? null}
          onSelect={(kind, id) => p.onSetPipingSel({ kind, id })}
          onNewBlank={p.onNewBlankPiping} onOpenEiTool={p.onOpenEiTool}
          onLoadBenchmark={net=>{p.onSetPipingNet(net,"Load engineering benchmark");p.onSetPipingSel(null);p.onFitViewport();}}
          onLoadDemo={(id: EiDemoNetworkId) => {
            p.onSetPipingNet(buildEiDemoNetwork(id), `Load EI Demo ${id}`);
            p.onSetPipingSel(null);
            p.onFitViewport();
          }}
          onTriggerPcfImport={p.onTriggerPcfImport}
          onTriggerEitImport={p.onTriggerEitImport}
          onTriggerUxmlImport={p.onTriggerUxmlImport}
          onTriggerJsonImport={p.onTriggerJsonNetImport}
          onPushToPipeStress={p.onPushPipingToStress} onPushPriorToPipeStress={p.onPushPriorPipingToStress}
        />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={null}><FeatureBrowser
      workspace={p.workspace === "simulate" ? "simulate" : "model"}
      doc={p.doc}
      selectedNodeIds={p.selectedNodeIds}
      study={p.study}
      activeMesh={p.activeMesh}
      activeResult={p.activeResult}
      activeModal={p.activeModal}
      activeThermal={p.activeThermal}
      activeModeIndex={p.activeModeIndex}
      onSelectNode={p.onSelectNode}
      onToggleVisibility={(id) => {
        const n = p.doc.nodes[id];
        if (n) updateNodeCommand(p.doc, { ...n, visible: !n.visible }, `Toggle ${n.name}`);
      }}
      onDeleteNode={(id) => {
        deleteNodeCommand(p.doc, id);
        p.onDeleteNode(id);
      }}
      onRemoveConstraint={(id) => p.onStudyChange({ ...p.study, constraints: p.study.constraints.filter((c) => c.id !== id) })}
      onRemoveLoad={(id) => p.onStudyChange({ ...p.study, loads: p.study.loads.filter((l) => l.id !== id) })}
      onRemoveThermalBc={(id) =>
        p.onStudyChange({
          ...p.study,
          thermalSettings: {
            ...(p.study.thermalSettings ?? { referenceTempC: 20, boundaries: [] }),
            boundaries: (p.study.thermalSettings?.boundaries ?? []).filter((b) => b.id !== id),
          },
        })
      }
      onSelectModeIndex={p.onSelectModeIndex}
    /></Suspense>
  );
}

export interface StudioRightSidebarProps {
  workspace: StudioWorkspaceMode;
  doc: Generic3dDocument;
  selectedHit: ViewportPickHit | null;
  selectedNodeIds: string[];
  study: FeaStudySpec;
  simRunning?: boolean;
  simProgress: WorkerProgress | null;
  simError: string | null;
  meshCached?: boolean;
  activeMesh: VolumeMeshPayload | null;
  activeResult: FeaResultPayload | null;
  activeModal: ModalResultPayload | null;
  activeThermal: ThermalResultPayload | null;
  deformScale: number;
  sliceState: SlicePlaneState;
  activeSlice: VolumetricSlicePayload | null;
  sliceBusy: boolean;
  linearization: StressLinearizationPayload | null;
  linBusy: boolean;
  linError: string | null;
  pinnedProbes: PinnedFeaProbe[];
  pinModeEnabled: boolean;
  pipingNet: PipingNetworkSpec;
  pipingReport: PipingScreeningReport | null;
  schedules: readonly PipeScheduleInfo[];
  pipingSel: PipingPickHit | null;
  onPreviewMesh?: () => void;
  onStudyChange: (next: FeaStudySpec) => void;
  onSliceChange: (next: SlicePlaneState) => void;
  onRunLinearization: (a: Vec3, b: Vec3, n: number) => void;
  onTogglePinMode: (enabled: boolean) => void;
  onRenamePin: (id: string, label: string) => void;
  onRemovePin: (id: string) => void;
  onClearPins: () => void;
  onSetPipingNet: (next: PipingNetworkSpec, label?: string) => void;
  onSetPipingSel: (hit: PipingPickHit | null) => void;
  onInspectEmpirical: (method: Exclude<EmpiricalMethodId, "benchmarks">, inputs: EmpiricalFieldMap) => void;
  onLaunchTeeSubmodel: (nodeId: string) => void;
  onLaunchInternalCfd?: (target: { node?: PipingNodeSpec; seg?: PipingSegmentSpec }) => void;
  onExportUxml?: () => void;
}

export function StudioRightSidebar(p: StudioRightSidebarProps) {
  if (p.workspace === "piping") {
    if (!p.pipingReport) return <div className="p-3 text-xs text-slate-400">Loading EI piping engine...</div>;
    return (
      <Suspense fallback={null}>
        <PipingInspectorPanel
          network={p.pipingNet}
          report={p.pipingReport}
          schedules={p.schedules}
          selected={p.pipingSel}
          onUpdateNode={(next) =>
            p.onSetPipingNet({ ...p.pipingNet, nodes: p.pipingNet.nodes.map((n) => (n.id === next.id ? next : n)) }, `Edit ${next.label}`)
          }
          onUpdateSegment={(next) =>
            p.onSetPipingNet(p.pipingNet.structuralSource || p.pipingNet.uxmlMeta
              ? {...p.pipingNet,segments:p.pipingNet.segments.map(s=>s.id===next.id?next:s)}
              : resection(p.pipingNet,next.id,next),"Edit "+next.label)
          }
          onDeleteSelected={() => {
            if (!p.pipingSel) return;
            p.onSetPipingNet(deleteSelectedEntity(p.pipingNet, p.pipingSel.kind, p.pipingSel.id), `Delete ${p.pipingSel.kind}`);
            p.onSetPipingSel(null);
          }}
          onRenameNetwork={(name) => p.onSetPipingNet({ ...p.pipingNet, name }, `Rename ${name}`)}
          onInspectInEmpirical={p.onInspectEmpirical}
          onLaunchTeeSubmodel={p.onLaunchTeeSubmodel}
          onLaunchInternalCfd={p.onLaunchInternalCfd}
          onExportUxml={p.onExportUxml}
        />
      </Suspense>
    );
  }
  if (p.workspace === "model") {
    return (
      <Suspense fallback={null}><PropertiesInspector
        doc={p.doc}
        selectedNodeId={p.selectedNodeIds[0] ?? p.selectedHit?.nodeId ?? null}
        selectedFaceId={p.selectedHit?.faceId ?? 0}
        selectedEdgeId={p.selectedHit?.edgeId ?? 0}
        onUpdateNode={(n, lbl) => updateNodeCommand(p.doc, n, lbl)}
        onAssignMaterialToNode={(nodeId, matId) => assignMaterialCommand(p.doc, nodeId, matId)}
      /></Suspense>
    );
  }
  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <Suspense fallback={null}>
        <SimulateInspector
          selectedHit={p.selectedHit}
          displayUnit={p.doc.displayUnit}
          study={p.study}
          progress={p.simProgress}
          errorText={p.simError}
          activeResult={p.activeResult}
          simRunning={p.simRunning}
          hasMesh={Boolean(p.activeMesh)}
          meshCached={p.meshCached}
          onPreviewMesh={p.onPreviewMesh}
          onStudyChange={p.onStudyChange}
          onAssignMaterial={(material: MaterialSpec) => {
            historyManager.execute({
              id: `smat_${Date.now().toString(36)}`,
              label: `Material ${material.name}`,
              forwardOps: [{ type: "setMaterial", material: { ...material, id: DEFAULT_MATERIAL_ID } }],
              inverseOps: [],
            });
          }}
        />
        {p.activeMesh && (
          <PostProcessDrawer
            doc={p.doc}
            study={p.study}
            mesh={p.activeMesh}
            staticResult={p.activeResult}
            modalResult={p.activeModal}
            thermalResult={p.activeThermal}
            deformScale={p.deformScale}
            sliceState={p.sliceState}
            activeSlice={p.activeSlice}
            sliceBusy={p.sliceBusy}
            onSliceChange={p.onSliceChange}
            linearization={p.linearization}
            linBusy={p.linBusy}
            linError={p.linError}
            onRunLinearization={p.onRunLinearization}
            pinnedProbes={p.pinnedProbes}
            pinModeEnabled={p.pinModeEnabled}
            onTogglePinMode={p.onTogglePinMode}
            onRenamePin={p.onRenamePin}
            onRemovePin={p.onRemovePin}
            onClearPins={p.onClearPins}
          />
        )}
      </Suspense>
    </div>
  );
}
