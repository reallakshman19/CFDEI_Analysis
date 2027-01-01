import type {
  AsmeFlangeClass,
  FluidPhase,
  PipingNetworkSpec,
  PipingNodeKind,
  PipingSegmentSpec,
  PipingSupportClass,
  Vec3,
} from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import type { ElbowRadiusType, ValveStyle } from "./pipingSpecCatalog";
import { applyInstalledDimension, suggestCatalogPart } from "./topoFixEngine";

export interface IsoRouteProcessDefaults {
  nps: string;
  schedule: string;
  outerDiameterMm: number;
  wallThicknessMm: number;
  sectionSource?: string;
  fluidViscosityPaS?: number;
  fluidPhase: FluidPhase;
  fluidDensityKgM3: number;
  fluidVelocityMs: number;
  speedOfSoundMs: number;
  operatingPressurePa: number;
  supportClass: PipingSupportClass;
  ratingClass?: AsmeFlangeClass;
  valveStyle?: ValveStyle;
  elbowType?: ElbowRadiusType;
}

export interface ExtendIsoRouteInput {
  fromNodeId: string;
  deltaM: Vec3;
  snapNodeId?: string | null;
  endKind?: PipingNodeKind;
  endLabel?: string;
  autoFittings?: boolean;
  defaults: IsoRouteProcessDefaults;
}

export interface IsoActionResult {
  net: PipingNetworkSpec;
  selection: PipingPickHit | null;
  activeNodeId: string | null;
  label: string;
  notice?: string;
}

export function roundVec3(v: Vec3): Vec3 {
  return [Number(v[0].toFixed(9)), Number(v[1].toFixed(9)), Number(v[2].toFixed(9))];
}

export function nextNodeLabel(net: PipingNetworkSpec, prefix = "N"): string {
  const used = new Set(net.nodes.map((n) => n.label));
  let idx = net.nodes.length + 1;
  while (used.has(`${prefix}-${idx}`)) idx += 1;
  return `${prefix}-${idx}`;
}

export function stampHardwareDimensions(
  net: PipingNetworkSpec,
  nodeId: string,
  defaults: IsoRouteProcessDefaults
): PipingNetworkSpec {
  const node = net.nodes.find((n) => n.id === nodeId);
  if (!node) return net;
  if (node.kind === "anchor" || node.kind === "guide") {
    const family = node.kind === "anchor" ? "ANCHOR" : "GUIDE";
    return {
      ...net,
      nodes: net.nodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              supportClass: node.kind === "anchor" ? "stiff" : "medium_stiff",
              supports: [{ id: `${nodeId}_${family.toLowerCase()}`, family, tag: node.label }],
            }
          : n
      ),
    };
  }
  const part = suggestCatalogPart(net, node, {
    ratingClass: defaults.ratingClass ?? net.lineClass?.ratingClass,
    valveStyle: defaults.valveStyle ?? "globe_control",
    elbowType: defaults.elbowType ?? "LR_1_5D",
  });
  return part ? applyInstalledDimension(net, nodeId, part) : net;
}

export { remapNodeSegmentHost, remapSplitNetworkHosts } from "./segmentHostRemap";

export function buildCommonRouteParams(defaults: IsoRouteProcessDefaults) {
  return {
    npsLabel: defaults.nps.endsWith('"') ? defaults.nps : `${defaults.nps}"`,
    schedule: defaults.schedule,
    outerDiameterMm: defaults.outerDiameterMm,
    wallThicknessMm: defaults.wallThicknessMm,
    sectionSource: defaults.sectionSource,
    fluidViscosityPaS: defaults.fluidViscosityPaS,
    fluidPhase: defaults.fluidPhase,
    fluidDensityKgM3: defaults.fluidDensityKgM3,
    fluidVelocityMs: defaults.fluidVelocityMs,
    speedOfSoundMs: defaults.speedOfSoundMs,
    operatingPressurePa: defaults.operatingPressurePa,
    supportClass: defaults.supportClass,
  };
}

export type SegmentHostUpdate = Pick<
  PipingSegmentSpec,
  "fluidPhase" | "fluidDensityKgM3" | "fluidVelocityMs" | "speedOfSoundMs" | "operatingPressurePa" | "supportClass"
>;
