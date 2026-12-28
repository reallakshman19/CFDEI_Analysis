import type { PipeFrameBasis, Vec3Tuple } from "./pipingGraphicMath";

export type DetailTier = "schematic_2d" | "compact_5p" | "engineering_3d";
export type DimSourceTier = "EXPLICIT" | "CATALOGUE" | "PROPORTIONAL_FALLBACK";

export type GraphicColorRole =
  | "pipe"
  | "bend"
  | "fitting"
  | "flange"
  | "flange_face"
  | "gasket"
  | "valve"
  | "bolt"
  | "rigid"
  | "rest"
  | "holddown"
  | "guide"
  | "axial"
  | "spring"
  | "warning";

export type GraphicPrimitive =
  | {
      kind: "cylinder";
      role: string;
      startMm: Vec3Tuple;
      endMm: Vec3Tuple;
      radiusMm: number;
      colorRole: GraphicColorRole;
      spanRole?: string;
      spanStartMm?: number;
      spanEndMm?: number;
    }
  | {
      kind: "frustum";
      role: string;
      startMm: Vec3Tuple;
      endMm: Vec3Tuple;
      radiusStartMm: number;
      radiusEndMm: number;
      colorRole: GraphicColorRole;
      offsetXMm?: number;
      offsetYMm?: number;
      spanRole?: string;
      spanStartMm?: number;
      spanEndMm?: number;
    }
  | {
      kind: "sphere";
      role: string;
      centerMm: Vec3Tuple;
      radiusMm: number;
      colorRole: GraphicColorRole;
      spanRole?: string;
    }
  | {
      kind: "torus_ring";
      role: string;
      centerMm: Vec3Tuple;
      normalDir: Vec3Tuple;
      majorRadiusMm: number;
      tubeRadiusMm: number;
      segments?: number;
      colorRole: GraphicColorRole;
      spanRole?: string;
    }
  | {
      kind: "arc_elbow";
      role: string;
      ep1Mm: Vec3Tuple;
      cpMm: Vec3Tuple;
      ep2Mm: Vec3Tuple;
      radiusMm: number;
      bendRadiusMm: number;
      segments?: number;
      colorRole: GraphicColorRole;
      spanRole?: string;
    }
  | {
      kind: "arrow";
      role: string;
      tipMm: Vec3Tuple;
      baseMm: Vec3Tuple;
      dir: Vec3Tuple;
      lengthMm: number;
      stemRadiusMm: number;
      headRadiusMm: number;
      headLengthMm: number;
      pointsTowardPipe?: boolean;
      isAxialParallel?: boolean;
      visualLaneApplied?: boolean;
      laneOffsetMm?: Vec3Tuple;
      laneDistMm?: number;
      spanRole?: string;
      colorRole: GraphicColorRole;
    }
  | {
      kind: "coil";
      role: string;
      centerMm: Vec3Tuple;
      axisDir: Vec3Tuple;
      crossDir: Vec3Tuple;
      bracketStartMm?: Vec3Tuple;
      bracketEndMm?: Vec3Tuple;
      coilCount: number;
      coilRadiusMm: number;
      lengthMm: number;
      wireRadiusMm: number;
      colorRole: GraphicColorRole;
      warningState?: boolean;
    }
  | {
      kind: "warning_badge";
      role: string;
      glyph: string;
      centerMm: Vec3Tuple;
      axisHintDir: Vec3Tuple | null;
      sizeMm: number;
      label: string;
      colorRole: GraphicColorRole;
    }
  | {
      kind: "axis_cue";
      role: string;
      startMm: Vec3Tuple;
      endMm: Vec3Tuple;
      dir: Vec3Tuple;
      dashed: boolean;
      colorRole: GraphicColorRole;
    };

export interface SupportGapResult {
  gapMm: number;
  gapPositive: boolean;
  rawValue: unknown;
  sourceField: string;
  recordScoped: true;
  carryForward: false;
}

export interface SupportProtocolInput {
  id?: string;
  node?: string;
  supportTag?: string;
  tag?: string;
  family?: string;
  restraintType?: string;
  typeCode?: string;
  rawType?: string;
  name?: string;
  axis?: string;
  signAxis?: string;
  sign?: string;
  gapMm?: number | string | null;
  gap?: number | string | null;
  gapUnit?: string;
  springResolved?: boolean;
  attrs?: Record<string, unknown>;
}

export interface SupportContextInput {
  point?: Vec3Tuple;
  center?: Vec3Tuple;
  tangent?: Vec3Tuple;
  worldUp?: Vec3Tuple;
  odMm?: number;
  supportScale?: number;
  slotIndex?: number;
  occupiedDirs?: Vec3Tuple[];
  clampVisualGap?: boolean;
}

export interface SupportGraphicIR {
  schema: string;
  kind: "SUPPORT";
  id: string;
  nodeId: string;
  tag: string;
  family: string;
  colorRole: GraphicColorRole;
  popupRequired: boolean;
  resolutionState: string;
  frame: {
    worldUp: Vec3Tuple;
    pipeTangent: Vec3Tuple;
    isVertical: boolean;
    lateralH: Vec3Tuple;
    lateralV: Vec3Tuple;
    horizontalAxes: [Vec3Tuple, Vec3Tuple];
  };
  gap: SupportGapResult & { rawTenXGapMm: number; visualGapSeparationMm: number };
  visualResolver: {
    axialNoOdHalfRadialContact: boolean;
    odTwoThirdsAppliedCount: number;
    odTwoThirdsFactor: number;
  };
  centerMm: Vec3Tuple;
  odMm: number;
  primitives: GraphicPrimitive[];
}

export interface DimensionAuditEntry {
  value: number;
  source: DimSourceTier;
}

export interface SpanContinuityResult {
  ok: boolean;
  coveredLengthMm: number;
  expectedLengthMm: number;
  gaps: Array<{ fromMm: number; toMm: number; beforeRole: string }>;
  overlaps: Array<{ fromMm: number; toMm: number; role: string }>;
}

export interface ComponentProtocolInput {
  id?: string;
  type?: string;
  rawType?: string;
  subtype?: string;
  ep1: Vec3Tuple;
  ep2: Vec3Tuple;
  odMm?: number;
  boreMm?: number;
  operatorDir?: Vec3Tuple | null;
  props?: Record<string, unknown>;
  catalogueDimensions?: Record<string, unknown>;
}

export interface ComponentGraphicIR {
  schema: string;
  kind: "COMPONENT";
  id: string;
  componentClass: string;
  subtype: string;
  endPrep: string;
  detailTier: DetailTier;
  ep1Mm: Vec3Tuple;
  ep2Mm: Vec3Tuple;
  dir: Vec3Tuple;
  operatorDir: Vec3Tuple;
  operatorDirSource: string;
  lengthMm: number;
  odMm: number;
  dimensionsAudit: Record<string, DimensionAuditEntry>;
  spanContinuity: SpanContinuityResult;
  primitives: GraphicPrimitive[];
}

export type _UnusedPipeFrameRef = PipeFrameBasis;
