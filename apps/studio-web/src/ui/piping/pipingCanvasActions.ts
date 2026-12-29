import type {
  PipeScheduleInfo,
  PipingNetworkSpec,
  PipingNodeKind,
  PipingSegmentSpec,
  Vec3,
} from "@g3d/core-contracts";
import type { PipingDrawCommit, PipingPickHit } from "@g3d/viewport-gpu";
import { connectExistingNodes, deleteSelectedEntity, extrudePipeRun } from "./aivFivNetworkOps";

export type PipingCanvasQuickAction =
  | { type: "toggleKind"; kind: PipingNodeKind }
  | { type: "deleteSelected" };

/** Direct authoring must not mutate a reviewed source graph or promote changed geometry. */
export function canvasSourceProtected(net:PipingNetworkSpec):boolean{
 return Boolean(net.structuralSource||net.uxmlMeta||net.nodes.some(n=>n.sourceAnchorIds?.length)||net.segments.some(s=>s.sourceBinding));
}

export function applyCanvasPipingDraw(
  net: PipingNetworkSpec,
  commit: PipingDrawCommit,
  schedules: readonly PipeScheduleInfo[],
  activeSeg?: PipingSegmentSpec
): { nextNet: PipingNetworkSpec; nextSel: PipingPickHit | null; label: string } | null {
  if(canvasSourceProtected(net)||!commit.deltaM.every(Number.isFinite)||Math.hypot(...commit.deltaM)<1e-6)return null;
  const refSeg = activeSeg ?? net.segments[net.segments.length - 1];
  const npsLabel = refSeg?.npsLabel ?? '8"';
  const schedule = refSeg?.schedule ?? "40";
  const schRow = schedules.find((s) => s.odMm > 0 && s.nps === npsLabel.replace(/[^0-9.]/g, ""));
  const outerDiameterMm = refSeg?.outerDiameterMm ?? schRow?.odMm ?? 219.1;
  const wallThicknessMm = refSeg?.wallThicknessMm ?? schRow?.wallsMm[schedule] ?? 8.18;
  const common = {
    npsLabel,
    schedule,
    outerDiameterMm,
    wallThicknessMm,
    fluidPhase: refSeg?.fluidPhase ?? ("gas" as const),
    fluidDensityKgM3: refSeg?.fluidDensityKgM3 ?? 18,
    fluidVelocityMs: refSeg?.fluidVelocityMs ?? 24,
    speedOfSoundMs: refSeg?.speedOfSoundMs ?? 420,
    fluidViscosityPaS: refSeg?.fluidViscosityPaS,
    operatingPressurePa: refSeg?.operatingPressurePa ?? 20e5,
    supportClass: refSeg?.supportClass ?? ("medium" as const),
  };

  if (commit.fromNodeId && commit.snapNodeId && commit.fromNodeId !== commit.snapNodeId) {
    const { network: nextNet, newSegmentId } = connectExistingNodes(net, commit.fromNodeId, commit.snapNodeId, common);
    return { nextNet, nextSel: { kind: "segment", id: newSegmentId }, label: `Tie Pipe ${npsLabel}` };
  }

  if (commit.fromNodeId) {
    const { network: nextNet, newNodeId } = extrudePipeRun(net, {
      fromNodeId: commit.fromNodeId,
      deltaM: commit.deltaM,
      endLabel: `N-${net.nodes.length + 1}`,
      endKind: "elbow",
      ...common,
    });
    return { nextNet, nextSel: { kind: "node", id: newNodeId }, label: `Draw Pipe ${npsLabel}` };
  }
  return null;
}

export function applyCanvasNodeMove(
  net: PipingNetworkSpec,
  nodeId: string,
  pos: Vec3
): PipingNetworkSpec {
  if(canvasSourceProtected(net)||!pos.every(Number.isFinite))return net;
  const rounded: Vec3 = [Number(pos[0].toFixed(3)), Number(pos[1].toFixed(3)), Number(pos[2].toFixed(3))];
  return {
    ...net,
    nodes: net.nodes.map((n) => (n.id === nodeId ? { ...n, positionM: rounded } : n)),
  };
}

export function applyCanvasQuickAction(
  net: PipingNetworkSpec,
  sel: PipingPickHit | null,
  action: PipingCanvasQuickAction
): { nextNet: PipingNetworkSpec; nextSel: PipingPickHit | null; label: string } | null {
  if (!sel||canvasSourceProtected(net)) return null;
  if (action.type === "deleteSelected") {
    return {
      nextNet: deleteSelectedEntity(net, sel.kind, sel.id),
      nextSel: null,
      label: `Delete ${sel.kind}`,
    };
  }
  if (action.type === "toggleKind" && sel.kind === "node") {
    const target = net.nodes.find((n) => n.id === sel.id);
    if (!target) return null;
    const nextKind = target.kind === action.kind ? "free" : action.kind;
    const supports = nextKind === "anchor"
      ? [{ id: `${target.id}_anc`, family: "ANCHOR", tag: target.label }]
      : nextKind === "guide"
        ? [{ id: `${target.id}_gde`, family: "GUIDE", tag: target.label }]
        : nextKind === "free" ? undefined : target.supports;
    return {
      nextNet: { ...net, nodes: net.nodes.map((n) => (n.id === target.id ? { ...n, kind: nextKind, supports } : n)) },
      nextSel: sel,
      label: `Set ${target.label} ${nextKind}`,
    };
  }
  return null;
}
