import {emptyNetwork} from "./ui/piping/modelCommands";
import {blankStudy,parseAndMigrateProjectJson,prepareProjectSave} from "./ui/projectFileActions";
import {
  APP_NAME,
  buildInternalCfdSpecFromPiping, hasUnresolvedPtsScreening,
  type AcousticNetworkPort, type CfdExporterPort, type ContactMpcPort, type DisplayUnit, type DynamicsCheckPort,
  type EitProjectData, type EmpiricalCalculatorPort, type FeaResultPayload, type FeaStudySpec, type FluidDynamicsPort,
  type LbmSolverPort, type ModalResultPayload, type OpenFoamCaseSpec, type OpenFoamDaemonPort, type PipeStressPort,
  type PipingNetworkSpec, type PipingScreeningPort, type PlasticityPort, type ShellPsdPort,
  type SolidKernelPort, type StressLinearizationPayload, type SurgeNetworkPort,
  type TeeSubmodelPort, type ThermalResultPayload, type Vec3, type VolumeMeshPayload,
  type VolumetricSlicePayload,
} from "@g3d/core-contracts";
import { type PipingDrawCommit, createPinnedProbeFromHit, type FeaAnimationMode, type PinnedFeaProbe, type PipingPickHit, type ViewportPickHit } from "@g3d/viewport-gpu";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { historyManager, PersistenceClient, useSceneStore } from "./state";
import type { DemoPresetId } from "./ui/demoModels";
import { initialPiping } from "./ui/initialPiping";
import type { EmpiricalHandoffSeed } from "./ui/empirical/useEmpiricalPersistence";
import type { FeaDisplayControls } from "./ui/FeaLegendHud";
import { connectExistingNodes, createBlankAivFivNetwork, extrudePipeRun } from "./ui/piping/aivFivNetworkOps";
import { applyCanvasNodeMove, applyCanvasPipingDraw, applyCanvasQuickAction,canvasSourceProtected } from "./ui/piping/pipingCanvasActions";
import type { SimulationActions } from "./ui/SimulateInspector";
import type { StudioModalFlags } from "./ui/StudioEngineeringModals";
import { buildMeshPreviewOverlay, buildModalOverlay, buildStaticViewportStyle, extractActiveScalarArray } from "./ui/studioHelpers";
import type { StudioWorkspaceMode } from "./ui/StudioRibbon";
const StudioRibbon=lazy(()=>import("./ui/StudioRibbon").then(m=>({default:m.StudioRibbon})));
const StudioLeftSidebar=lazy(()=>import("./ui/StudioSidePanels").then(m=>({default:m.StudioLeftSidebar})));
const StudioRightSidebar=lazy(()=>import("./ui/StudioSidePanels").then(m=>({default:m.StudioRightSidebar})));
import { addModifierCommand, createBooleanCommand, createPrimitiveCommand, createSketchCommand, deleteNodeCommand, importCadFileCommand } from "./ui/useCadActions";
import { commitEmpiricalState, commitEngineeringPatch, handoffAcousticForcesToPipeStress, handoffEiNetworkToPipeStress, handoffPriorColdMechanicalReference, handoffEiNodeToTeeSubmodel, handoffSurgeThrustsToPipeStress, startPanelResize } from "./ui/useEngineeringCoupling";
import { useSimulationController } from "./ui/useSimulationController";
import { useStudioHotkeys } from "./ui/useStudioHotkeys";
import { resolveSlicePlaneEquation, type SlicePlaneState } from "./ui/VolumetricSlicePanel";
import { ViewportCanvas, type ViewportCanvasHandle } from "./viewport/ViewportCanvas";
const ModelWorkbench = lazy(()=>import("./ui/piping/ModelWorkbench"));
const AivFivBottomDock = lazy(() => import("./ui/piping/AivFivBottomDock").then((m) => ({ default: m.AivFivBottomDock })));
const DiagnosticsDrawer = lazy(() => import("./ui/DiagnosticsDrawer").then((m) => ({ default: m.DiagnosticsDrawer })));
const EmpiricalWorkspace = lazy(() => import("./ui/empirical/EmpiricalWorkspace"));
const FeaLegendHud = lazy(() => import("./ui/FeaLegendHud").then((m) => ({ default: m.FeaLegendHud })));
const StudioEngineeringModals = lazy(() => import("./ui/StudioEngineeringModals").then((m) => ({ default: m.StudioEngineeringModals })));
export interface AppProps {
  kernel?: SolidKernelPort;
  simulationActions?: SimulationActions;
  pipingEngine?: PipingScreeningPort;
  empiricalEngine?: EmpiricalCalculatorPort;
  dynamicsEngine?: DynamicsCheckPort;
  fluidEngine?: FluidDynamicsPort;
  shellPsdEngine?: ShellPsdPort;
  cfdExporter?: CfdExporterPort;
  lbmSolver?: LbmSolverPort;
  teeSubmodelPort?: TeeSubmodelPort;
  plasticityPort?: PlasticityPort;
  contactPort?: ContactMpcPort;
  acousticNetPort?: AcousticNetworkPort;
  surgeNetPort?: SurgeNetworkPort;
  pipeStressPort?: PipeStressPort;
  openFoamDaemonPort?: OpenFoamDaemonPort;
  onEnsureEngineeringPorts?: () => Promise<{ pipingEngine?: PipingScreeningPort }>;
}
const INITIAL_MODALS: StudioModalFlags = {
  licences: false, sketch: false, sbc: false, fluid: false,
  shellPsd: false, cfd: false, teeSub: false, plasticity: false, contactMpc: false,
  acousticNet: false, surgeNet: false, pipeStress: false, openFoamDaemon: false, standardsDossier: false,
};
export function App({
  kernel, simulationActions, pipingEngine, empiricalEngine, dynamicsEngine, fluidEngine,
  shellPsdEngine, cfdExporter, lbmSolver, teeSubmodelPort, plasticityPort, contactPort,
  acousticNetPort, surgeNetPort, pipeStressPort, openFoamDaemonPort, onEnsureEngineeringPorts,
}: AppProps = {}) {
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;
  const doc = useSceneStore((s) => s.document);
  const dirty = useSceneStore((s) => s.dirty);
  const markSaved = useSceneStore((s) => s.markSaved);
  const loadDocument = useSceneStore((s) => s.loadDocument);
  const viewportRef = useRef<ViewportCanvasHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pcfInputRef = useRef<HTMLInputElement | null>(null);
  const eitInputRef = useRef<HTMLInputElement | null>(null);
  const uxmlInputRef = useRef<HTMLInputElement | null>(null);
  const jsonNetInputRef = useRef<HTMLInputElement | null>(null);
  const pinCounterRef = useRef(0);
  const [workspace, setWorkspace] = useState<StudioWorkspaceMode>("model");
  const [modelFirst, setModelFirst] = useState(false);
  const workbench = modelFirst && workspace === "piping";
  const drawRoute = useRef<((c:PipingDrawCommit)=>void)|null>(null); const benchmarkMode=useRef(false);
  const [canvasFocused, setCanvasFocused] = useState(false);
  const [leftWidthPx, setLeftWidthPx] = useState(258);
  const [rightWidthPx, setRightWidthPx] = useState(296);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [modals, setModals] = useState<StudioModalFlags>(INITIAL_MODALS);
  const [eiFocus,setEiFocus]=useState<string|null>(null);
  const [empiricalSeed, setEmpiricalSeed] = useState<EmpiricalHandoffSeed | null>(null);
  const [cfdSeed, setCfdSeed] = useState<OpenFoamCaseSpec | null>(null);
  const [eitProject, setEitProject] = useState<EitProjectData | null>(null);
  const [status, setStatus] = useState("Initializing storage...");
  const [storageBackend, setStorageBackend] = useState<"opfs" | "idb-fallback">("idb-fallback");
  const [selectedHit, setSelectedHit] = useState<ViewportPickHit | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [benchActive, setBenchActive] = useState(false);
  const [orbitSpin, setOrbitSpin] = useState(false);
  const [activeMesh, setActiveMesh] = useState<VolumeMeshPayload | null>(null);
  const [activeResult, setActiveResult] = useState<FeaResultPayload | null>(null);
  const [activeModal, setActiveModal] = useState<ModalResultPayload | null>(null);
  const [activeThermal, setActiveThermal] = useState<ThermalResultPayload | null>(null);
  const [activeModeIndex, setActiveModeIndex] = useState(0);
  const [pinnedProbes, setPinnedProbes] = useState<PinnedFeaProbe[]>([]);
  const [pinModeEnabled, setPinModeEnabled] = useState(true);
  const [animationMode, setAnimationMode] = useState<FeaAnimationMode>("off");
  const [feaDisplay, setFeaDisplay] = useState<FeaDisplayControls>({ field: "von_mises", deformScale: 25, isoBands: 10, showYieldExceedance: true, showMeshWireframe: false, showHotspots: true });
  const [sliceState, setSliceState] = useState<SlicePlaneState>({ enabled: false, axis: "y", flipped: false, fraction: 0.5 });
  const [activeSlice, setActiveSlice] = useState<VolumetricSlicePayload | null>(null);
  const [sliceBusy, setSliceBusy] = useState(false);
  const [linearization, setLinearization] = useState<StressLinearizationPayload | null>(null);
  const [linBusy, setLinBusy] = useState(false);
  const [linError, setLinError] = useState<string | null>(null);
  const [study, setStudy] = useState<FeaStudySpec>(blankStudy);
  const defaultPipingNet = useMemo(initialPiping, []);
  const blankModel = useMemo(emptyNetwork, [doc.id]);
  const pipingNet = doc.engineering?.pipingNetwork ?? (workbench?blankModel:defaultPipingNet);
  const exportXml=()=>import("./ui/piping/pipingFileImporters")
    .then(m=>setStatus(m.exportPipingUxmlDownload(pipingNet,pipingEngine)))
    .catch(e=>setStatus("UXML export failed · "+String(e)));
  const setPipingNet = (next: PipingNetworkSpec, label = "Update EI Piping") => commitEngineeringPatch(doc, { pipingNetwork: next }, label);
  const [pipingSel, setPipingSel] = useState<PipingPickHit | null>(null);
  useEffect(() => { viewportRef.current?.setPipeStressOverlay(null, null); }, [pipingNet, doc.engineering?.pipeStressSpec, doc.engineering?.asmeMaterialId, doc.engineering?.designTempC]);
  const pipingReport = useMemo(() => (pipingEngine && !hasUnresolvedPtsScreening(pipingNet) ? pipingEngine.evaluateNetwork(pipingNet) : null), [pipingEngine, pipingNet]);
  const aivPaths = useMemo(() => (pipingEngine?.traceAivPaths && !hasUnresolvedPtsScreening(pipingNet) ? pipingEngine.traceAivPaths(pipingNet) : []), [pipingEngine, pipingNet]);
  const schedules = useMemo(() => (pipingEngine?.listPipeSchedules ? pipingEngine.listPipeSchedules() : []), [pipingEngine]);
  const setModal = (key: keyof StudioModalFlags, open: boolean, focus?: string) => { if(open)setEiFocus(focus??null); if (open && key !== "licences" && key !== "sketch") void onEnsureEngineeringPorts?.(); setModals((m) => ({ ...m, [key]: open })); };
  const crossOriginIsolated = typeof globalThis.crossOriginIsolated === "boolean" && globalThis.crossOriginIsolated;
  const persistence = useMemo(() => new PersistenceClient({ getBaseDocument: () => useSceneStore.getState().document }), []);
  useEffect(() => {
    let mounted = true;
    const unsub = historyManager.subscribeDeltas((docId, ops) => {
      persistence.enqueueDeltas(docId, ops);
      setStatus(`Queued ${ops.length} delta(s)`);
    });
    void (async () => {
      try {
        await persistence.init();
        await persistence.saveBaseSnapshot(useSceneStore.getState().document, 0);
        const quota = await persistence.getQuotaStatus();
        if (mounted) { setStorageBackend(quota.backend); setStatus("Ready"); }
      } catch (err) { if (mounted) setStatus(err instanceof Error ? err.message : "Storage init error"); }
    })();
    return () => { mounted = false; unsub(); void persistence.dispose(); };
  }, [persistence]);
  useEffect(() => {
    viewportRef.current?.setBoundaryConditionGlyphs(study.constraints, study.loads, workspace === "simulate");
  }, [study.constraints, study.loads, workspace]);
  useEffect(() => {
    if (workspace === "piping" && pipingReport) {
      viewportRef.current?.clearFeaResult();
      viewportRef.current?.setPipingNetwork(pipingNet, pipingReport, pipingSel?.id ?? null);
    } else {
      viewportRef.current?.clearPipingNetwork();
    }
  }, [workspace, pipingNet, pipingReport, pipingSel]);
  useEffect(() => {
    if (workspace !== "simulate" || !sliceState.enabled || !activeMesh || !activeResult || !simulationActions?.sliceVolumeMesh) {
      viewportRef.current?.setClipPlane(false, 0);
      viewportRef.current?.setVolumetricSliceCap(null);
      setActiveSlice(null);
      return;
    }
    let cancelled = false;
    const { normal, offset } = resolveSlicePlaneEquation(activeMesh, sliceState);
    viewportRef.current?.setClipPlane(true, offset, normal);
    setSliceBusy(true);
    const scalars = extractActiveScalarArray(activeMesh, activeResult, feaDisplay.field);
    void simulationActions.sliceVolumeMesh(activeMesh, activeResult, scalars, normal, offset)
      .then((cap) => { if (!cancelled) { setActiveSlice(cap); viewportRef.current?.setVolumetricSliceCap(cap); } })
      .catch((err) => { if (!cancelled) setStatus(`Slice error: ${err instanceof Error ? err.message : String(err)}`); })
      .finally(() => { if (!cancelled) setSliceBusy(false); });
    return () => { cancelled = true; };
  }, [workspace, sliceState, activeMesh, activeResult, feaDisplay.field, simulationActions]);
  const syncPins = (next: PinnedFeaProbe[]) => { setPinnedProbes(next); viewportRef.current?.setPinnedProbes(next); };
  const showModalMode = (mesh: VolumeMeshPayload, modal: ModalResultPayload, modeIdx: number) => {
    const { result, style } = buildModalOverlay(study.id, modal, modeIdx);
    viewportRef.current?.setFeaResult(mesh, result, style);
    setAnimationMode("modal_harmonic"); viewportRef.current?.setFeaAnimationMode("modal_harmonic");
  };
  const { simRunning, simProgress, simError, meshCached, invalidateMeshCache, handlePreviewMesh, handleRunSimulation } = useSimulationController({
    doc, study, activeMesh, feaDisplay, simulationActions, viewportRef,
    setActiveMesh, setActiveResult, setActiveModal, setActiveThermal, setActiveModeIndex,
    setAnimationMode, setFeaDisplay, setLinearization, syncPins, setStatus,
  });
  const previewOverlay = useMemo(
    () => (activeMesh && !activeResult && !activeModal && !activeThermal ? buildMeshPreviewOverlay(study.id, activeMesh) : null),
    [activeMesh, activeResult, activeModal, activeThermal, study.id]
  );
  const handleLoadDemo = async (id: DemoPresetId) => {
    const demo = (await import("./ui/demoModels")).buildDemoPreset(id);
    loadDocument(demo.document, 0); setStudy(demo.study); invalidateMeshCache();
    setActiveMesh(null); setActiveResult(null); setActiveModal(null); setActiveThermal(null);
    setLinearization(null); setActiveSlice(null); setSliceState((s) => ({ ...s, enabled: false }));
    syncPins([]); viewportRef.current?.clearFeaResult();
    if (demo.document.activeCamera) viewportRef.current?.setCamera(demo.document.activeCamera);
    const p = demo.study.targetNodeIds[0];
    setSelectedNodeIds(p ? [p] : []); setSelectedHit(p ? { nodeId: p, faceId: 0 } : null);
    setStatus(`Loaded demo: ${demo.title}`);
  };
  const handleRunLinearization = async (pointA: Vec3, pointB: Vec3, numSamples: number) => {
    if (!activeMesh || !activeResult || !simulationActions?.linearizeStress) return;
    setLinBusy(true); setLinError(null);
    try { setLinearization(await simulationActions.linearizeStress(activeMesh, activeResult, pointA, pointB, numSamples)); }
    catch (err) { setLinError(err instanceof Error ? err.message : String(err)); }
    finally { setLinBusy(false); }
  };
  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    try {
      if(/\.g3d(?:\.json)?$/i.test(file.name)){
        if(simRunning||dirty)throw Error("Save current changes and finish/cancel the active solve before opening a project.");
        const loaded=parseAndMigrateProjectJson(await file.text()); historyManager.clear(); loadDocument(loaded.doc,0);setStudy(loaded.study);invalidateMeshCache();
        setActiveMesh(null);setActiveResult(null);setActiveModal(null);setActiveThermal(null);setLinearization(null);setActiveSlice(null);syncPins([]);viewportRef.current?.clearFeaResult();setSelectedHit(null);setSelectedNodeIds([]);setPipingSel(null);setEitProject(null);setWorkspace(loaded.doc.engineering?.pipingNetwork?"piping":"model");if(loaded.doc.activeCamera)viewportRef.current?.setCamera(loaded.doc.activeCamera);
        setStatus("Opened "+loaded.doc.name+(loaded.appliedSteps.length?" · "+loaded.appliedSteps.join("; "):"")+" · results require rerun");return;
      }
      const pip = await (await import("./ui/piping/pipingFileImporters")).importPipingDropFile(file, pipingEngine, onEnsureEngineeringPorts);
      if (pip) {
        if (pip.eit) setEitProject(pip.eit);
        setPipingNet(pip.net, pip.commitLabel); setPipingSel(null); setWorkspace("piping");
        setTimeout(() => viewportRef.current?.fitToScene(), 50); setStatus(pip.statusMsg); return;
      }
      const art = await importCadFileCommand(file);
      if (art.displayMesh) viewportRef.current?.upsertImportedMesh(art.node.id, art.displayMesh);
      setSelectedNodeIds([art.node.id]); setStatus(art.summary);
    } catch (err) { setStatus(err instanceof Error ? err.message : "Import failed"); }
  };
  const persistEmpirical = useCallback((next: Parameters<typeof commitEmpiricalState>[1]) => commitEmpiricalState(useSceneStore.getState().document, next), []);
  const fitPiping=()=>setTimeout(()=>viewportRef.current?.fitToScene(),60);
  const newBlankPiping = () => {
    setPipingNet(createBlankAivFivNetwork(), "Blank AIV/FIV Network");setPipingSel({kind:"node",id:"n_origin"});fitPiping();
  };
  const enterWorkbench=()=>{
    void onEnsureEngineeringPorts?.();
    if(!doc.engineering?.pipingNetwork)setPipingSel({kind:"node",id:blankModel.nodes[0].id});
    setWorkspace("piping");setModelFirst(true);setCanvasFocused(false);
    viewportRef.current?.setPipingToolMode("select");fitPiping();
  };
  const primaryNodeId = study.targetNodeIds[0] ?? selectedNodeIds[0] ?? doc.rootNodeIds[doc.rootNodeIds.length - 1];
  useStudioHotkeys(useMemo(() => ({
    onUndo: () => !benchmarkMode.current&&historyManager.undo(), onRedo: () => !benchmarkMode.current&&historyManager.redo(),
    onFitView: () => viewportRef.current?.fitToScene(), onSnapView: (p) => viewportRef.current?.snapToView(p),
    onSetGizmo: (m) => viewportRef.current?.setGizmoMode(m),
    onDeleteSelected: () => { if (workspace==="model" && selectedNodeIds[0]) { deleteNodeCommand(doc, selectedNodeIds[0]); setSelectedNodeIds([]); } },
    onEscape: () => { viewportRef.current?.setGizmoMode("off"); viewportRef.current?.setPipingToolMode("select"); setSelectedHit(null); setSelectedNodeIds([]); setPipingSel(null); },
  }), [selectedNodeIds, doc, workspace]));
  const startResize = (side: "left" | "right", x: number) =>
    startPanelResize(side, x, side === "left" ? leftWidthPx : rightWidthPx, side === "left" ? setLeftWidthPx : setRightWidthPx);
  const saveProject=async()=>{ await persistence.flushPendingDeltas(doc.id, true); const m = await persistence.saveProjectToLocalFile(prepareProjectSave(doc,study)); markSaved(); setStatus(`Saved via ${m}`); };
  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {!workbench && <Suspense fallback={null}><StudioRibbon onStudioPiping={enterWorkbench}
        appName={APP_NAME} workspace={workspace} displayUnit={doc.displayUnit} dirty={dirty}
        canBoolean={selectedNodeIds.length >= 2} hasSelection={Boolean(selectedNodeIds[0] || selectedHit?.nodeId)}
        analysisType={study.analysisType} simRunning={simRunning} hasMesh={Boolean(activeMesh)} meshCached={meshCached} diagnosticsOpen={diagnosticsOpen}
        onSwitchWorkspace={(next) => {
          if (next !== "model") void onEnsureEngineeringPorts?.();
          setWorkspace(next);
          if (next === "piping") { viewportRef.current?.setPipingToolMode("select"); setTimeout(() => viewportRef.current?.fitToScene(), 60); }
          else if (next === "model") { setAnimationMode("off"); viewportRef.current?.setFeaAnimationMode("off"); viewportRef.current?.clearFeaResult(); }
          else if (next === "simulate" && activeMesh) {
            if (activeResult) viewportRef.current?.setFeaResult(activeMesh, activeResult, buildStaticViewportStyle(doc, feaDisplay, activeResult));
            else if (previewOverlay) viewportRef.current?.setFeaResult(activeMesh, previewOverlay.result, previewOverlay.style);
          }
        }}
        onNewBlankPiping={newBlankPiping}
        onChangeUnit={(u: DisplayUnit) => historyManager.execute({ id: `unit_${Date.now().toString(36)}`, label: `Units ${u}`, forwardOps: [{ type: "setDocMeta", patch: { displayUnit: u } }], inverseOps: [{ type: "setDocMeta", patch: { displayUnit: doc.displayUnit } }] })}
        onCreatePrimitive={(k) => { const id = createPrimitiveCommand(doc, k); setSelectedNodeIds([id]); setSelectedHit({ nodeId: id, faceId: 0 }); viewportRef.current?.setSelection(id, 0); }}
        onCreateBoolean={(op) => { const id = createBooleanCommand(doc, op, selectedNodeIds); if (id) { setSelectedNodeIds([id]); setSelectedHit({ nodeId: id, faceId: 0 }); } }}
        onAddModifier={(m) => addModifierCommand(doc, selectedNodeIds[0] ?? selectedHit?.nodeId, m)}
        onLoadDemo={handleLoadDemo} onOpenSketcher={() => setModal("sketch", true)}
        onOpenSbcAnalyzer={() => setModal("sbc", true)} onOpenFluidDynamics={() => setModal("fluid", true)}
        onOpenShellPsd={() => setModal("shellPsd", true)} onOpenCfdLbm={() => setModal("cfd", true)}
        onOpenTeeSubmodel={() => setModal("teeSub", true)} onOpenPlasticity={() => setModal("plasticity", true)}
        onOpenContactMpc={() => setModal("contactMpc", true)} onOpenAcousticNet={() => setModal("acousticNet", true)}
        onOpenSurgeNet={() => setModal("surgeNet", true)} onOpenPipeStress={() => setModal("pipeStress", true)}
        onOpenFoamDaemon={() => setModal("openFoamDaemon", true)} onOpenStandardsDossier={() => setModal("standardsDossier", true)}
        onTriggerImport={() => fileInputRef.current?.click()}
        onChangeAnalysisType={(t) => setStudy({ ...study, analysisType: t })}
        onPreviewMesh={() => void handlePreviewMesh()} onRunSimulation={() => void handleRunSimulation()} onCancelSimulation={() => simulationActions?.cancelActiveJob()}
        onExportStep={() => primaryNodeId && void simulationActions?.exportStep(doc, primaryNodeId)}
        onExportInp={() => activeMesh && void simulationActions?.exportCalculixInp(doc, study, activeMesh)}
        onExportVtu={() => activeMesh && void simulationActions?.exportParaViewVtu(activeMesh, activeResult ?? undefined)}
        onUndo={() => historyManager.undo()} onRedo={() => historyManager.redo()}
        onSave={saveProject}
        onToggleDiagnostics={() => setDiagnosticsOpen((v) => !v)} onOpenLicences={() => setModal("licences", true)}
      /></Suspense>}
      {workspace === "empirical" ? (
        <Suspense fallback={<div className="flex flex-1 items-center justify-center bg-slate-950 text-xs text-slate-400">Loading EI Empirical Workbench...</div>}>
          <EmpiricalWorkspace engine={empiricalEngine} savedState={doc.metadata?.empiricalState} handoffSeed={empiricalSeed} onPersistState={persistEmpirical}
            linkedNetwork={doc.engineering?.pipingNetwork} linkedRevision={doc.engineering?.pipingRevision} asmeMaterialId={doc.engineering?.asmeMaterialId} designTempC={doc.engineering?.designTempC} unitSystem={doc.engineering?.unitSystem}
            onSyncEditsToPiping={(net, lbl) => { setPipingNet(net, lbl); setStatus(lbl); }} onOpenDetailedTool={(m, f) => setModal(m as keyof StudioModalFlags, true, f)}
            />
        </Suspense>
      ) : (
        <div className={workbench?"relative flex min-h-0 flex-1 pt-[54px]":"flex min-h-0 flex-1"}>
          {!workbench && !canvasFocused && (
            <>
              <aside style={{ width: leftWidthPx }} className="flex shrink-0 flex-col border-r border-slate-800 bg-slate-900/80">
                <Suspense fallback={null}><StudioLeftSidebar
                  workspace={workspace} doc={doc} selectedNodeIds={selectedNodeIds} study={study}
                  activeMesh={activeMesh} activeResult={activeResult} activeModal={activeModal} activeThermal={activeThermal} activeModeIndex={activeModeIndex}
                  pipingNet={pipingNet} pipingReport={pipingReport} pipingSel={pipingSel}
                  onSelectNode={(id, add) => {
                    const next = add ? (selectedNodeIds.includes(id) ? selectedNodeIds.filter((x) => x !== id) : [...selectedNodeIds, id]) : [id];
                    setSelectedNodeIds(next); setSelectedHit({ nodeId: id, faceId: 0 }); viewportRef.current?.setSelection(id, 0);
                  }}
                  onDeleteNode={(id) => setSelectedNodeIds((ids) => ids.filter((x) => x !== id))}
                  onStudyChange={setStudy}
                  onSelectModeIndex={(idx) => { setActiveModeIndex(idx); if (activeMesh && activeModal) showModalMode(activeMesh, activeModal, idx); }}
                  onSetPipingSel={setPipingSel} onSetPipingNet={setPipingNet} onNewBlankPiping={newBlankPiping} onOpenEiTool={tool=>{if(tool==="review")setModal("standardsDossier",true);else setModal(tool==="branchedAcoustic"?"acousticNet":tool==="shellPsd"?"shellPsd":tool==="venturiFvm"||tool==="slugFvm"?"cfd":tool==="sbc"||tool==="thermowell"||tool==="fatigue"?"sbc":"fluid",true,tool);}}
                  onTriggerPcfImport={() => pcfInputRef.current?.click()} onTriggerEitImport={() => eitInputRef.current?.click()} onTriggerUxmlImport={() => uxmlInputRef.current?.click()} onTriggerJsonNetImport={() => jsonNetInputRef.current?.click()}
                  onPushPipingToStress={(review) => { const receipt = handoffEiNetworkToPipeStress(doc, pipingNet, review); setStatus(receipt.message); if (receipt.ok) setModal("pipeStress", true); }} onPushPriorPipingToStress={(p,s)=>{const receipt=handoffPriorColdMechanicalReference(doc,p,s);setStatus(receipt.message);if(receipt.ok)setModal("pipeStress",true);}}
                  onFitViewport={() => setTimeout(() => viewportRef.current?.fitToScene(), 50)}
                /></Suspense>
              </aside>
              <div onMouseDown={(e) => startResize("left", e.clientX)} className="w-1 cursor-col-resize bg-slate-900 hover:bg-sky-600/60" />
            </>
          )}
          <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if(benchmarkMode.current){setStatus("Return to Project to import files.");return;} void handleImportFiles(e.dataTransfer.files); }}>
            <div className="relative min-h-0 flex-1">
              <ViewportCanvas
                ref={viewportRef} kernel={kernel} workspaceMode={workspace === "piping" ? "piping" : workspace === "simulate" ? "simulate" : "model"}
                hideViewCube={workspace === "simulate" && Boolean(activeResult || previewOverlay)}
                pipingSpec={workspace === "piping" ? pipingNet : null} pipingSelection={pipingSel}
                canvasFocused={canvasFocused} onToggleCanvasFocus={() => { setCanvasFocused((v) => !v); setTimeout(() => viewportRef.current?.fitToScene(), 50); }}
                onPickSelect={(hit, add) => { setSelectedHit(hit); if (!hit) { if (!add) setSelectedNodeIds([]); return; } setSelectedNodeIds((p) => (add ? (p.includes(hit.nodeId) ? p : [...p, hit.nodeId]) : [hit.nodeId])); }}
                onPipingPick={hit=>{if(!benchmarkMode.current)setPipingSel(hit);}}
                onPipingDrawCommit={(commit) => { if(benchmarkMode.current)return; if(workbench){drawRoute.current?.(commit);return;} if(canvasSourceProtected(pipingNet)){setStatus("Source-bound geometry held; use source review or create an authored project.");return;} const r = applyCanvasPipingDraw(pipingNet, commit, schedules, pipingSel?.kind === "segment" ? pipingNet.segments.find((s) => s.id === pipingSel.id) : undefined); if (r) { setPipingNet(r.nextNet, r.label); setPipingSel(r.nextSel); } }}
                onPipingNodeMoveCommit={(id, pos) => {if(benchmarkMode.current)return;if(canvasSourceProtected(pipingNet)){setStatus("Source-bound node move held; source unchanged.");return;}setPipingNet(applyCanvasNodeMove(pipingNet, id, pos), "Move Pipe Node");}}
                onPipingToggleKind={(kind) => { if(benchmarkMode.current)return; if(canvasSourceProtected(pipingNet)){setStatus("Source-bound restraint edits held; source unchanged.");return;}const r = applyCanvasQuickAction(pipingNet, pipingSel, { type: "toggleKind", kind }); if (r) { setPipingNet(r.nextNet, r.label); setPipingSel(r.nextSel); } }}
                onPipingDeleteSelected={() => { if(benchmarkMode.current)return; if(canvasSourceProtected(pipingNet)){setStatus("Source-bound deletion held; source unchanged.");return;}const r = applyCanvasQuickAction(pipingNet, pipingSel, { type: "deleteSelected" }); if (r) { setPipingNet(r.nextNet, r.label); setPipingSel(r.nextSel); } }}
                onFeaPinRequest={(hit, mesh) => { if (!pinModeEnabled) return; pinCounterRef.current += 1; const pin = createPinnedProbeFromHit(`pin_${pinCounterRef.current}`, `P${pinCounterRef.current}`, hit, mesh); if (pin) syncPins([...pinnedProbes, pin]); }}
                onStatusMessage={setStatus}
              />
              {workspace === "simulate" && (<Suspense fallback={null}><FeaLegendHud
                result={activeResult ?? previewOverlay?.result ?? null} controls={feaDisplay} animationMode={animationMode}
                onChange={(next) => { setFeaDisplay(next); const r = activeResult ?? previewOverlay?.result; if (r) viewportRef.current?.updateFeaStyle(buildStaticViewportStyle(doc, next, r)); }}
                onChangeAnimation={(m) => { setAnimationMode(m); viewportRef.current?.setFeaAnimationMode(m); }}
              /></Suspense>)}
              {diagnosticsOpen && (<Suspense fallback={null}><DiagnosticsDrawer
                open={diagnosticsOpen} reactRenders={renderCountRef.current} crossOriginIsolated={crossOriginIsolated}
                storageBackend={storageBackend} status={status} benchActive={benchActive} orbitSpin={orbitSpin}
                onToggleBench={async () => { if (benchActive) { viewportRef.current?.clearBenchmark(); setBenchActive(false); return; } await viewportRef.current?.loadBenchmark1M(); setBenchActive(true); }}
                onToggleSpin={() => { const n = !orbitSpin; setOrbitSpin(n); viewportRef.current?.setOrbitBenchmark(n); }}
                onClose={() => setDiagnosticsOpen(false)}
              /></Suspense>)}
            </div>
            {workspace === "piping" && pipingReport && !workbench && !canvasFocused && (
              <Suspense fallback={null}>
                <AivFivBottomDock
                  network={pipingNet} report={pipingReport} aivPaths={aivPaths} schedules={schedules} selected={pipingSel}
                  eitProject={eitProject} empiricalEngine={empiricalEngine} pipingEngine={pipingEngine}
                  onTriggerEitImport={() => eitInputRef.current?.click()}
                  onLoadEitBaseline={(proj) => { setEitProject(proj); setStatus(`Loaded EIT baseline: ${proj.title}`); }}
                  onApplyEitNetwork={(net) => { setPipingNet(net, `Load ${net.name}`); setPipingSel(null); setTimeout(() => viewportRef.current?.fitToScene(), 50); }}
                  onInspectEmpirical={(method, inputs) => { void onEnsureEngineeringPorts?.(); setEmpiricalSeed({ method, inputs, nonce: Date.now() }); setWorkspace("empirical"); }}
                  onSelect={(kind, id) => setPipingSel({ kind, id })}
                  onExtrudeRun={(inp) => {
                    const { network: nextNet, newNodeId } = extrudePipeRun(pipingNet, inp);
                    setPipingNet(nextNet, `Extrude ${inp.npsLabel}`); setPipingSel({ kind: "node", id: newNodeId });
                    setTimeout(() => viewportRef.current?.fitToScene(), 40);
                  }}
                  onConnectNodes={(a, b, opts) => {
                    const { network: nextNet, newSegmentId } = connectExistingNodes(pipingNet, a, b, opts);
                    setPipingNet(nextNet, "Connect Nodes"); setPipingSel({ kind: "segment", id: newSegmentId });
                  }}
                />
              </Suspense>
            )}
          </main>
          {workbench && <Suspense fallback={<div>Loading piping tools…</div>}>
            <ModelWorkbench dynamics={dynamicsEngine} shell={shellPsdEngine} fluid={fluidEngine} exporter={cfdExporter} benchmarkMode={active=>{benchmarkMode.current=active;}} engines={{empirical:empiricalEngine,beam:pipeStressPort,tee:teeSubmodelPort,acoustic:acousticNetPort}} viewport={viewportRef} key={pipingNet.id} doc={doc} net={pipingNet} report={pipingReport} rows={schedules} sel={pipingSel}
              dirty={dirty} commit={setPipingNet} pick={setPipingSel} draw={drawRoute} focused={canvasFocused}
              status={status} save={saveProject} open={()=>fileInputRef.current?.click()}
              templates={()=>{void onEnsureEngineeringPorts?.();setWorkspace("empirical");setCanvasFocused(false);}}
              exit={()=>{setModelFirst(false);setCanvasFocused(false);}} fit={fitPiping}
              solve={()=>setModal("pipeStress",true)} exportXml={exportXml}
              transfer={(review,grade,tempC)=>{
                const q=grade?{...pipingNet,lineClass:{nps:pipingNet.lineClass?.nps??"",schedule:pipingNet.lineClass?.schedule??"",grade,tempC}}:pipingNet;
                const r=handoffEiNetworkToPipeStress(doc,q,review);setStatus(r.message);if(r.ok)setModal("pipeStress",true);
              }}/>
          </Suspense>}
          {!workbench && !canvasFocused && (
            <>
              <div onMouseDown={(e) => startResize("right", e.clientX)} className="w-1 cursor-col-resize bg-slate-900 hover:bg-sky-600/60" />
              <aside style={{ width: rightWidthPx }} className="flex shrink-0 flex-col border-l border-slate-800 bg-slate-900/80">
            <Suspense fallback={null}><StudioRightSidebar
              workspace={workspace} doc={doc} selectedHit={selectedHit} selectedNodeIds={selectedNodeIds}
              study={study} simRunning={simRunning} simProgress={simProgress} simError={simError} meshCached={meshCached}
              activeMesh={activeMesh} activeResult={activeResult} activeModal={activeModal} activeThermal={activeThermal}
              deformScale={feaDisplay.deformScale} sliceState={sliceState} activeSlice={activeSlice} sliceBusy={sliceBusy}
              linearization={linearization} linBusy={linBusy} linError={linError}
              pinnedProbes={pinnedProbes} pinModeEnabled={pinModeEnabled}
              pipingNet={pipingNet} pipingReport={pipingReport} schedules={schedules} pipingSel={pipingSel}
              onPreviewMesh={() => void handlePreviewMesh()} onStudyChange={setStudy} onSliceChange={setSliceState}
              onRunLinearization={(a, b, n) => void handleRunLinearization(a, b, n)} onTogglePinMode={setPinModeEnabled}
              onRenamePin={(id, label) => syncPins(pinnedProbes.map((p) => (p.id === id ? { ...p, label } : p)))}
              onRemovePin={(id) => syncPins(pinnedProbes.filter((p) => p.id !== id))} onClearPins={() => syncPins([])}
              onSetPipingNet={setPipingNet} onSetPipingSel={setPipingSel}
              onInspectEmpirical={(method, inputs) => { void onEnsureEngineeringPorts?.(); setEmpiricalSeed({ method, inputs, nonce: Date.now() }); setWorkspace("empirical"); }}
              onLaunchTeeSubmodel={(nid) => { if (pipingReport) { setStatus(handoffEiNodeToTeeSubmodel(doc, pipingNet, pipingReport, nid)); setModal("teeSub", true); } }}
              onLaunchInternalCfd={({ node, seg }) => {
                const spec = buildInternalCfdSpecFromPiping({ network: pipingNet, node, segment: seg });
                setCfdSeed(spec); setModal("openFoamDaemon", true); setStatus(`Prepared internal CFD "${spec.caseName}" (${spec.solver})`);
              }}
              onExportUxml={exportXml}
            /></Suspense></aside></>)}
        </div>
      )}
      <div role="status" aria-label="Studio status" className="shrink-0 truncate bg-slate-950 px-3 py-0.5 font-mono text-[10px] text-slate-300" title={status}>{status}</div>
      <input ref={fileInputRef} type="file" accept=".stl,.step,.stp,.brep,.pcf,.json,.eit,.uxml,.xml,.g3d,.g3d.json" className="hidden" onChange={(e) => { void handleImportFiles(e.target.files); e.target.value = ""; }} />
      <input ref={pcfInputRef} type="file" accept=".pcf" className="hidden" onChange={(e) => { void handleImportFiles(e.target.files); e.target.value = ""; }} />
      <input ref={eitInputRef} type="file" accept=".eit" className="hidden" onChange={(e) => { void handleImportFiles(e.target.files); e.target.value = ""; }} />
      <input ref={uxmlInputRef} type="file" accept=".uxml,.xml" className="hidden" onChange={(e) => { void handleImportFiles(e.target.files); e.target.value = ""; }} />
      <input ref={jsonNetInputRef} aria-label="Import piping network JSON" type="file" accept=".json" className="hidden" onChange={(e) => { void handleImportFiles(e.target.files); e.target.value = ""; }} />
      {Object.values(modals).some(Boolean) && (<Suspense fallback={null}><StudioEngineeringModals
        flags={modals} eiFocus={eiFocus} doc={doc} seedFoamSpec={cfdSeed} study={study} activeMesh={activeMesh}
        activeCadMesh={modals.openFoamDaemon ? (viewportRef.current?.getActiveCadMesh(primaryNodeId) ?? null) : null}
        pipingReport={pipingReport} staticFeaResult={activeResult} onCaptureViewport={() => viewportRef.current?.captureScreenshotDataUrl() ?? null}
        onChangeUnitSystem={(u) => commitEngineeringPatch(doc, { unitSystem: u }, `Unit System ${u}`)}
        onApplyAsmeMaterial={(g, t) => { commitEngineeringPatch(doc, { asmeMaterialId: g, designTempC: t }, `ASME II-D ${g} @ ${t}C`); setStatus(`Applied ASME II-D ${g} @ ${t}°C`); }}
        onLaunchFlangeFromB165={(spec, lbl) => { commitEngineeringPatch(doc, { flangeSubmodel: spec }, `B16.5 ${lbl}`); setModal("standardsDossier", false); setModal("contactMpc", true); setStatus(`Loaded ${lbl} into V2.4 Flange Contact`); }}
        onUpdateDossierMeta={(m) => commitEngineeringPatch(doc, { dossierMeta: m }, "Update Dossier Metadata")}
        dynamicsEngine={dynamicsEngine} fluidEngine={fluidEngine} shellPsdEngine={shellPsdEngine} cfdExporter={cfdExporter} lbmSolver={lbmSolver}
        teeSubmodelPort={teeSubmodelPort} plasticityPort={plasticityPort} contactPort={contactPort} acousticNetPort={acousticNetPort}
        surgeNetPort={surgeNetPort} pipeStressPort={pipeStressPort} openFoamDaemonPort={openFoamDaemonPort}
        onClose={(k) => setModal(k, false)} onPersistPipeStressSpec={(s) => commitEngineeringPatch(doc, { pipeStressSpec: s }, `Update ${s.name ?? "Pipe Stress"}`)}
        onCommitSketch={(p) => { const id = createSketchCommand(p); setSelectedNodeIds([id]); setSelectedHit({ nodeId: id, faceId: 0 }); setModal("sketch", false); }}
        onBuild3dSbcModel={(d, st, lbl) => { loadDocument(d, 0); setStudy(st); setModal("sbc", false); setWorkspace("simulate"); if (d.activeCamera) viewportRef.current?.setCamera(d.activeCamera); setStatus(`Generated ${lbl}`); }}
        onDisplayShellSubmodel={(d, fit) => { viewportRef.current?.setShellSubmodel(d); if (fit && d) setTimeout(() => viewportRef.current?.fitToScene(), 30); }}
        onPushAcousticToStress={(s, r) => { setStatus(handoffAcousticForcesToPipeStress(doc, s, r)); }}
        onPushSurgeToStress={(s, r) => { setStatus(handoffSurgeThrustsToPipeStress(doc, s, r)); }}
        onDisplayPipeStress3d={(s, r, sc, fit) => { viewportRef.current?.setPipeStressOverlay(s, r, sc); if (fit && s) setTimeout(() => viewportRef.current?.fitToScene(), 30); }}
        onDisplayOpenFoamVtk3d={(sl, f) => { viewportRef.current?.setOpenFoamSliceOverlay(sl, f); if (sl) setTimeout(() => viewportRef.current?.fitToScene(), 30); }}
        onShowPlasticResult={(mesh, res) => { setActiveMesh(mesh); setActiveResult(res); setWorkspace("simulate"); viewportRef.current?.setFeaResult(mesh, res, buildStaticViewportStyle(doc, feaDisplay, res)); }}
      /></Suspense>)}
    </div>
  );
}
