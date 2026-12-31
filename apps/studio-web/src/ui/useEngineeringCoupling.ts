import {reviewMass} from "./piping/massReview";
import {updateInstalledHosts} from "@g3d/core-contracts";
import {
  modelInputs, bindStress, reviewNetworkForPipeStress,buildPriorColdMechanicalSpec,type PriorColdMechanicalProjection,type PriorColdScheduleReceipt,
  type PipeStressReviewInput,
  buildTeeSubmodelFromEiNode,
  type AcousticNetworkResult,
  type AcousticNetworkSpec,
  type EngineeringWorkspaceState,
  type Generic3dDocument,
  type PipingNetworkSpec,
  type PipingScreeningReport,
  type SurgeNetworkResult,
  type SurgeNetworkSpec,
  type PersistedEmpiricalState,
} from "@g3d/core-contracts";
import { historyManager } from "../state";

export function commitEmpiricalState(
  doc: Generic3dDocument,
  next: PersistedEmpiricalState
): void {
  historyManager.execute({
    id: `emp_${Date.now().toString(36)}`,
    label: `Empirical (${next.activeMethod})`,
    forwardOps: [{ type: "setDocMeta", patch: { metadata: { empiricalState: next } } }],
    inverseOps: [{ type: "setDocMeta", patch: { metadata: { empiricalState: doc.metadata?.empiricalState } } }],
  });
}

/**
 * Executes an undoable `setEngineering` DeltaOp against the unified Generic3dDocument,
 * automatically queuing OPFS/IDB persistence and full Ctrl+Z / Ctrl+Y history support.
 */
export function commitEngineeringPatch(
  doc: Generic3dDocument,
  patch: Partial<EngineeringWorkspaceState>,
  label: string
): void {
  const prevEng = doc.engineering ?? {};
  if(patch.pipingNetwork)patch={...patch,pipingNetwork:reviewMass(prevEng.pipingNetwork,updateInstalledHosts(patch.pipingNetwork))};
  if (patch.pipingNetwork) {
    const before = prevEng.pipingNetwork;
    if (before && JSON.stringify(before) === JSON.stringify(patch.pipingNetwork) && Object.keys(patch).length === 1) return;
    if (!before || modelInputs(before) !== modelInputs(patch.pipingNetwork)) {
      patch = { ...patch, pipingRevision: (prevEng.pipingRevision ?? 0) + 1 };
    }
  }
  if (patch.stressBinding) patch={...patch,stressBinding:{...patch.stressBinding,revision:patch.pipingRevision??prevEng.pipingRevision??0}};
  if (patch.pipeStressSpec && !patch.stressBinding) patch = { ...patch, stressBinding: undefined };
  const inversePatch: Partial<EngineeringWorkspaceState> = {};
  for (const key of Object.keys(patch) as Array<keyof EngineeringWorkspaceState>) {
    (inversePatch as Record<string, unknown>)[key] =
      prevEng[key] !== undefined ? structuredClone(prevEng[key]) : undefined;
  }
  historyManager.execute({
    id: `eng_${Date.now().toString(36)}`,
    label,
    forwardOps: [{ type: "setEngineering", patch }],
    inverseOps: [{ type: "setEngineering", patch: inversePatch }],
  });
}

export function handoffEiNodeToTeeSubmodel(
  doc: Generic3dDocument,
  network: PipingNetworkSpec,
  report: PipingScreeningReport,
  nodeId: string
): string {
  const { teeSubmodel, link, couplingLinks } = buildTeeSubmodelFromEiNode(
    network,
    report,
    nodeId,
    doc.engineering?.couplingLinks
  );
  commitEngineeringPatch(
    doc,
    { pipingNetwork: network, teeSubmodel, couplingLinks },
    `Couple EI -> 3D Tee (${nodeId})`
  );
  return link.summary;
}

export function handoffEiNetworkToPipeStress(
  doc: Generic3dDocument,
  network: PipingNetworkSpec,
  reviewed: PipeStressReviewInput
): { ok: boolean; message: string } {
  const result = reviewNetworkForPipeStress(network, reviewed);
  if (!result.spec) return { ok: false, message: `Pipe Stress HOLD: ${result.issues.length} unresolved review issues.` };
  commitEngineeringPatch(doc, { pipingNetwork: network, pipeStressSpec: result.spec, stressBinding: bindStress(network, result.spec, doc.engineering) }, `Reviewed EI -> B31.3 Stress (${network.name})`);
  return { ok: true, message: `Transferred ${result.spec.elements.length} reviewed members and ${result.spec.supports.length} exact restraint records. Candidate only.` };
}

export function handoffPriorColdMechanicalReference(doc:Generic3dDocument,p:PriorColdMechanicalProjection,s:PriorColdScheduleReceipt):{ok:boolean;message:string}{
  try{const spec=buildPriorColdMechanicalSpec(p,s,"DOUBLE_DOUBLE_SPARSE_REFERENCE");commitEngineeringPatch(doc,{pipeStressSpec:spec},"Reviewed prior cold reference → high precision (drawing unchanged)");return {ok:true,message:"Reviewed exact prior source reference transferred. Original drawing unchanged; explicit Rust solve required."};}catch(e){return {ok:false,message:String(e)};}
}

export function handoffAcousticForcesToPipeStress(
  doc: Generic3dDocument,
  acousticSpec: AcousticNetworkSpec,
  acousticResult: AcousticNetworkResult
): string {
  // An envelope is not a common-frequency, phase-resolved load case. Keep the
  // exact source inputs, but never generate or modify a structural model here.
  commitEngineeringPatch(doc, { acousticNetwork: acousticSpec }, "Stage acoustic source inputs (structural transfer held)");
  return `Acoustic screening staged: ${acousticResult.reachPeakForces.length} reach envelopes. Structural transfer HOLD: coherent phase/frequency and reviewed source mapping required.`;
}

export function handoffSurgeThrustsToPipeStress(
  doc: Generic3dDocument,
  surgeSpec: SurgeNetworkSpec,
  surgeResult: SurgeNetworkResult
): string {
  // Independent maxima at different times cannot be applied simultaneously.
  commitEngineeringPatch(doc, { surgeNetwork: surgeSpec }, "Stage surge source inputs (structural transfer held)");
  return `Surge screening staged: ${surgeResult.nodeEnvelopes.length} node envelopes. Structural transfer HOLD: common-time signed loads and reviewed source mapping required.`;
}

import { MATERIAL_PRESETS } from "./materialLibrary";

export function assignMaterialCommand(doc: Generic3dDocument, nodeId: string, matId: string): void {
  const node = doc.nodes[nodeId];
  if (!node || !("materialId" in node)) return;
  const preset = MATERIAL_PRESETS.find((m) => m.id === matId);
  const forwardOps = [
    ...(preset && !(matId in doc.materials) ? [{ type: "setMaterial" as const, material: preset }] : []),
    { type: "setNode" as const, node: { ...node, materialId: matId } },
  ];
  historyManager.execute({
    id: `mat_${Date.now().toString(36)}`,
    label: "Assign Material",
    forwardOps,
    inverseOps: [{ type: "setNode", node }],
  });
}

export function startPanelResize(
  side: "left" | "right",
  startX: number,
  startW: number,
  setW: (next: number) => void
): void {
  const onMove = (ev: MouseEvent) => {
    const delta = ev.clientX - startX;
    setW(Math.max(200, Math.min(440, side === "left" ? startW + delta : startW - delta)));
  };
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}
