import type { PipingNodeSpec, PipingSegmentSpec, PipingSupportRecordSpec } from "@g3d/core-contracts";
import type { IsoProjectedPoint } from "./isoDrawCore";
import type { IsoBasisVectors, IsoPlacedLabel } from "./isoDrawSceneModel";

interface SegProps {
  seg: PipingSegmentSpec;
  a: IsoProjectedPoint;
  b: IsoProjectedPoint;
  selected: boolean;
  onSelect: (stationT: number, clientX: number, clientY: number) => void;
  onContextMenu: (stationT: number, clientX: number, clientY: number) => void;
  onHover?: (text: string | null, x: number, y: number) => void;
}

function computeStationT(e: React.MouseEvent<SVGElement>, a: IsoProjectedPoint, b: IsoProjectedPoint): number {
  const svg = e.currentTarget.ownerSVGElement ?? e.currentTarget;
  const rect = svg.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  return lenSq > 1 ? Math.max(0.1, Math.min(0.9, ((px - a.x) * dx + (py - a.y) * dy) / lenSq)) : 0.5;
}

export function IsoPipeSegmentSvg({ seg, a, b, selected, onSelect, onContextMenu, onHover }: SegProps) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const screenLen = Math.hypot(dx, dy);
  const strokeW = Math.max(3, Math.min(7.5, seg.outerDiameterMm * 0.022));
  const col = selected ? "#facc15" : seg.outerDiameterMm >= 300 ? "#38bdf8" : "#63e5cc";
  const nx = screenLen > 1 ? -dy / screenLen : 0;
  const ny = screenLen > 1 ? dx / screenLen : -1;

  return (
    <g
      className="iso-seg-group"
      data-iso-seg-id={seg.id}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onSelect(computeStationT(e, a, b), e.clientX, e.clientY); }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onContextMenu(computeStationT(e, a, b), e.clientX, e.clientY); }}
      onMouseEnter={(e) => onHover?.(`${seg.label} · ${seg.npsLabel} Sch ${seg.schedule} (Right-click for actions)`, e.clientX, e.clientY)}
      onMouseLeave={() => onHover?.(null, 0, 0)}
      style={{ cursor: "pointer", pointerEvents: "all" }}
    >
      {selected && (
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#facc15" strokeWidth={strokeW + 6} strokeOpacity={0.35} strokeLinecap="round" />
      )}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#091420" strokeWidth={strokeW + 3} strokeLinecap="round" />
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={strokeW} strokeLinecap="round" />
      <line data-iso-seg-hit={seg.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={24} strokeLinecap="round" style={{ pointerEvents: "stroke" }} />
      {screenLen > 24 && (
        <>
          <line x1={a.x + dx * 0.08 - nx * 4} y1={a.y + dy * 0.08 - ny * 4} x2={a.x + dx * 0.08 + nx * 4} y2={a.y + dy * 0.08 + ny * 4} stroke="#cbd5e1" strokeWidth={1.4} />
          <line x1={a.x + dx * 0.92 - nx * 4} y1={a.y + dy * 0.92 - ny * 4} x2={a.x + dx * 0.92 + nx * 4} y2={a.y + dy * 0.92 + ny * 4} stroke="#cbd5e1" strokeWidth={1.4} />
        </>
      )}
    </g>
  );
}

function resolveValveShape(node: PipingNodeSpec): "gate" | "globe" | "control" | "ball" | "check" | "psv" {
  if (node.kind === "psv") return "psv";
  const txt = `${node.componentGraphic?.subtype ?? ""} ${node.installed?.reference ?? ""}`.toUpperCase();
  if (/CHECK|NRV/.test(txt)) return "check";
  if (/CONTROL/.test(txt)) return "control";
  if (/GLOBE/.test(txt)) return "globe";
  if (/BALL/.test(txt)) return "ball";
  return "gate";
}

function ValveCadMark({ node, angleDeg }: { node: PipingNodeSpec; angleDeg: number }) {
  const shape = resolveValveShape(node);
  const flanged = !/BUTT|WELD|SW|SCRD/i.test(`${node.componentGraphic?.endPrep ?? ""}`);
  const revCheck = shape === "check" && node.componentGraphic?.flowDirection === "REVERSE";
  const ink = "#fbbf24";
  const bg = "#091420";
  const h = 7;
  const half = 10;
  const neck = 4;

  const ends = flanged ? (
    <>
      <rect x={-half - 2} y={-h - 1.5} width={2.8} height={(h + 1.5) * 2} rx={0.6} fill="#cbd5e1" stroke={bg} strokeWidth={0.8} />
      <rect x={half - 0.8} y={-h - 1.5} width={2.8} height={(h + 1.5) * 2} rx={0.6} fill="#cbd5e1" stroke={bg} strokeWidth={0.8} />
    </>
  ) : null;

  return (
    <g transform={`rotate(${(angleDeg + (revCheck ? 180 : 0)).toFixed(1)})`} data-iso-valve-style={shape}>
      {shape === "check" ? (
        <>
          <path d={`M${-half} ${-h} L${half - 2} 0 L${-half} ${h} Z`} fill={bg} stroke={ink} strokeWidth={1.9} strokeLinejoin="round" />
          <line x1={half - 1} y1={-h} x2={half - 1} y2={h} stroke={ink} strokeWidth={2.2} strokeLinecap="round" />
          {ends}
        </>
      ) : shape === "ball" ? (
        <>
          <path d={`M${-half} ${-h * 0.72} L${-neck} ${-h} H${neck} L${half} ${-h * 0.72} V${h * 0.72} L${neck} ${h} H${-neck} L${-half} ${h * 0.72} Z`} fill={bg} stroke={ink} strokeWidth={1.8} />
          <circle r={4.2} fill={bg} stroke={ink} strokeWidth={1.8} />
          <line x1={-2.6} y1={0} x2={2.6} y2={0} stroke={ink} strokeWidth={1.5} />
          <path d={`M0 ${-4.2} V${-h - 6.5} H6.5`} fill="none" stroke={ink} strokeWidth={1.9} strokeLinecap="round" />
          {ends}
        </>
      ) : shape === "control" ? (
        <>
          <path d={`M${-half} ${-h} L${-neck} -2 H${neck} L${half} ${-h} V${h} L${neck} 2 H${-neck} L${-half} ${h} Z`} fill={bg} stroke={ink} strokeWidth={1.8} strokeLinejoin="round" />
          <circle r={2.8} fill="#38bdf8" stroke={bg} strokeWidth={0.8} />
          <line x1={0} y1={-2.5} x2={0} y2={-h - 4.5} stroke={ink} strokeWidth={1.8} />
          <path d={`M-6.5 ${-h - 4.5} a6.5 5.2 0 0 1 13 0 Z`} fill="#1e3a5f" stroke="#38bdf8" strokeWidth={1.7} />
          {ends}
        </>
      ) : shape === "globe" ? (
        <>
          <path d={`M${-half} ${-h} L${-neck} -2 H${neck} L${half} ${-h} V${h} L${neck} 2 H${-neck} L${-half} ${h} Z`} fill={bg} stroke={ink} strokeWidth={1.8} strokeLinejoin="round" />
          <circle r={3.6} fill={ink} />
          <path d={`M0 -3 V${-h - 6.5} M-5 ${-h - 6.5} H5`} fill="none" stroke={ink} strokeWidth={1.8} strokeLinecap="round" />
          {ends}
        </>
      ) : (
        <>
          <path d={`M${-half} ${-h} L${-neck} -1.8 H${neck} L${half} ${-h} V${h} L${neck} 1.8 H${-neck} L${-half} ${h} Z`} fill={bg} stroke={ink} strokeWidth={1.8} strokeLinejoin="round" />
          <path d={`M0 -1.8 V${-h - 6.5} M-5 ${-h - 6.5} H5`} fill="none" stroke={ink} strokeWidth={1.8} strokeLinecap="round" />
          {ends}
        </>
      )}
    </g>
  );
}

function unitVec2(v: [number, number], fallback: [number, number] = [0, -1]): [number, number] {
  const len = Math.hypot(v[0], v[1]);
  return len > 0.02 ? [v[0] / len, v[1] / len] : fallback;
}

function ArrowTowardCenter({ dir, col, dist = 6, len = 12, gap = 0 }: { dir: [number, number]; col: string; dist?: number; len?: number; gap?: number }) {
  const angle = (Math.atan2(dir[1], dir[0]) * 180) / Math.PI;
  const tip = dist + (gap > 0 ? 5 : 0);
  return (
    <g transform={`rotate(${angle.toFixed(1)})`}>
      <path d={`M${tip + len} 0 H${tip} M${tip + 4} -3.2 L${tip} 0 L${tip + 4} 3.2`} fill="none" stroke={col} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      {gap > 0 && <path d={`M4 0 H${tip - 1.5}`} stroke={col} strokeWidth={1.6} strokeDasharray="1.8 2" />}
    </g>
  );
}

function SupportMark({ fam, gap, basis, tangentDeg, springAxis }: { fam: string; gap: number; basis: IsoBasisVectors; tangentDeg: number; springAxis?: keyof IsoBasisVectors }) {
  if (!fam || fam === "FREE") return null;

  if (fam === "ANCHOR") {
    return (
      <g data-iso-support-mark="anchor">
        <circle r={10} fill="#091420" stroke="#34d399" strokeWidth={2.2} />
        <path d="M-6 -6 L6 6 M6 -6 L-6 6" stroke="#34d399" strokeWidth={2} strokeLinecap="round" />
        <path d="M-8 10 H8 L0 16 Z" fill="#064e3b" stroke="#34d399" strokeWidth={1.4} />
      </g>
    );
  }
  if (fam === "REST" || fam === "HOLDDOWN") {
    const down = unitVec2([-basis.Y[0], -basis.Y[1]], [0, 1]);
    const angle = (Math.atan2(down[1], down[0]) * 180) / Math.PI;
    return (
      <g data-iso-support-mark={fam.toLowerCase()} transform={`rotate(${(angle - 90).toFixed(1)})`}>
        <path d="M-8 6 H8 M0 6 V15 M-10 15 H10 M-7 19 H7" fill="none" stroke="#fbbf24" strokeWidth={2.1} strokeLinecap="round" />
        {fam === "HOLDDOWN" && <path d="M-6 -6 H6 M0 -15 V-6 M-4 -10 L0 -6 L4 -10" fill="none" stroke="#f472b6" strokeWidth={1.9} strokeLinecap="round" />}
      </g>
    );
  }
  if (fam === "SPRING_CAN" || fam === "SPRING_HANGER" || fam === "SPRING") {
    const up = unitVec2(basis[springAxis??"Y"], [0, -1]);
    const angle = (Math.atan2(up[1], up[0]) * 180) / Math.PI + 90;
    return (
      <g data-iso-support-mark="spring" transform={`rotate(${angle.toFixed(1)})`}>
        <path d="M0 -4 V-8 L-4.5 -10.5 L4.5 -13.5 L-4.5 -16.5 L4.5 -19.5 L0 -22 V-25 M-7 -25 H7" fill="none" stroke="#c084fc" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </g>
    );
  }
  if (fam === "LINE_STOP" || fam === "LIMIT_STOP") {
    const rad = (tangentDeg * Math.PI) / 180;
    const tVec: [number, number] = [Math.cos(rad), Math.sin(rad)];
    return (
      <g data-iso-support-mark="stop">
        <ArrowTowardCenter dir={tVec} col="#fb923c" gap={gap} />
        <ArrowTowardCenter dir={[-tVec[0], -tVec[1]]} col="#fb923c" gap={gap} />
      </g>
    );
  }
  // GUIDE: bilateral arrows perpendicular to projected pipe tangent along transverse axes
  const rad = (tangentDeg * Math.PI) / 180;
  const nVec: [number, number] = [-Math.sin(rad), Math.cos(rad)];
  return (
    <g data-iso-support-mark="guide">
      <ArrowTowardCenter dir={nVec} col="#38bdf8" dist={7} gap={gap} />
      <ArrowTowardCenter dir={[-nVec[0], -nVec[1]]} col="#38bdf8" dist={7} gap={gap} />
    </g>
  );
}

function NativeReactionMark({s,basis}:{s:PipingSupportRecordSpec;basis:IsoBasisVectors}) {
  const axis=s.axis as keyof IsoBasisVectors, v=basis[axis];
  if(!v||!["+","-","±"].includes(s.sign??""))return null;
  const signs=s.sign==="±"?[1,-1]:[s.sign==="+"?1:-1];
  const col=s.family.includes("STOP")?"#fb923c":"#38bdf8";
  return <g data-iso-support-mark="native-reaction" data-source-law={s.id} data-reaction-axis={s.axis} data-reaction-sign={s.sign} data-source-gap-mm={s.gapMm}>
    {Math.hypot(v[0],v[1])<.02?<circle r={5} fill="none" stroke={col} strokeDasharray="2 2"/>:signs.map(sign=><ArrowTowardCenter key={sign} dir={[-sign*v[0],-sign*v[1]]} col={col} gap={s.gapMm}/>)}
  </g>;
}

function NativeUnresolvedMark({s}:{s:PipingSupportRecordSpec}) {
  return <g data-iso-support-mark="native-unresolved" aria-label="Source restraint direction unresolved">
    <title>{String(s.sourceAttrs?.nativeLawReviewMessage??"Source restraint requires review")}</title>
    <path d="M 0 -13 L 11 7 L -11 7 Z" fill="#1f2937" stroke="#fbbf24" strokeWidth={1.8}/>
    <text textAnchor="middle" y={4} fontSize={13} fontWeight={700} fill="#fbbf24">!</text>
  </g>;
}

function SupportGlyphSvg({ node, basis, tangentDeg }: { node: PipingNodeSpec; basis: IsoBasisVectors; tangentDeg: number }) {
  const sups = node.supports?.length
    ? node.supports
    : node.kind === "anchor" || node.kind === "guide"
      ? [{ family: node.kind.toUpperCase(), gapMm: 0 }]
      : [];
  if (sups.length === 0) return null;
  return (
    <>
      {sups.map((s, idx) => (
        "sourceAttrs" in s&&s.sourceAttrs?.nativeLawUnresolved===true?<NativeUnresolvedMark key={s.id} s={s}/>: "sourceAttrs" in s&&(s.sourceAttrs?.nativeReactionDirection===true||s.sourceAttrs?.nativeIdealAxis===true)?<NativeReactionMark key={s.id} s={s} basis={basis}/>:<SupportMark key={`${s.family}_${idx}`} fam={s.family.toUpperCase()} gap={s.gapMm ?? 0} basis={basis} tangentDeg={tangentDeg} springAxis={"sourceAttrs" in s&&s.sourceAttrs?.nativeSpringRateNPerMm!==undefined?s.axis as keyof IsoBasisVectors:undefined} />
      ))}
    </>
  );
}

interface NodeProps {
  node: PipingNodeSpec;
  pt: IsoProjectedPoint;
  angleDeg: number;
  basis: IsoBasisVectors;
  selected: boolean;
  isOrigin: boolean;
  canDragExtend: boolean;
  onSelect: () => void;
  onContextMenu: (clientX: number, clientY: number) => void;
  onStartExtendDrag: (e: React.PointerEvent<SVGGElement>) => void;
  onHover?: (text: string | null, x: number, y: number) => void;
}

export function IsoNodeGlyphSvg({
  node, pt, angleDeg, basis, selected, isOrigin, canDragExtend, onSelect, onContextMenu, onStartExtendDrag, onHover,
}: NodeProps) {
  const isValve = node.kind === "valve" || node.kind === "psv";
  const hasSup = Boolean(node.supports?.length || node.kind === "anchor" || node.kind === "guide");

  return (
    <g
      className="iso-node-group"
      data-iso-node-id={node.id}
      transform={`translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onSelect(); }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onContextMenu(e.clientX, e.clientY); }}
      onMouseEnter={(e) => onHover?.(`${node.label} · ${node.kind.toUpperCase()}${node.installed?.reference ? ` (${node.installed.reference})` : ""} (Right-click)`, e.clientX, e.clientY)}
      onMouseLeave={() => onHover?.(null, 0, 0)}
      style={{ cursor: "pointer", pointerEvents: "all" }}
    >
      {(selected || isOrigin) && (
        <circle r={14} fill="none" stroke={selected ? "#facc15" : "#38bdf8"} strokeWidth={1.6} strokeDasharray={isOrigin ? "3 2" : undefined} />
      )}
      <circle r={15} fill="transparent" />
      {isValve ? (
        <ValveCadMark node={node} angleDeg={angleDeg} />
      ) : node.kind === "flange" ? (
        <g transform={`rotate(${angleDeg.toFixed(1)})`}>
          <rect x={-4.8} y={-9.5} width={3} height={19} rx={0.9} fill="#38bdf8" stroke="#08131e" strokeWidth={0.9} />
          <rect x={1.8} y={-9.5} width={3} height={19} rx={0.9} fill="#38bdf8" stroke="#08131e" strokeWidth={0.9} />
        </g>
      ) : node.kind === "reducer" ? (
        <g transform={`rotate(${angleDeg.toFixed(1)})`}>
          <path d="M-9 -8 L9 -4 V4 L-9 8 Z" fill="#091420" stroke="#a78bfa" strokeWidth={1.8} strokeLinejoin="round" />
        </g>
      ) : node.kind === "elbow" ? (
        <circle r={6.5} fill="#091420" stroke="#fb923c" strokeWidth={2.2} />
      ) : node.kind === "tee" ? (
        <g data-iso-tee-mark>
          <circle r={7.5} fill="#091420" stroke="#38bdf8" strokeWidth={2.1} />
          <path d="M-4.5 0 H4.5 M0 -4.5 V2" stroke="#38bdf8" strokeWidth={1.8} strokeLinecap="round" />
        </g>
      ) : node.kind === "sbc" || node.kind === "dead_leg" ? (
        <g><circle r={7} fill="#091420" stroke="#f472b6" strokeWidth={2} /><circle r={2.5} fill="#f472b6" /></g>
      ) : (
        <circle r={4.5} fill="#091420" stroke="#93c5fd" strokeWidth={1.8} />
      )}
      {hasSup && <SupportGlyphSvg node={node} basis={basis} tangentDeg={angleDeg} />}
      {canDragExtend && (isOrigin || selected) && (
        <g
          className="iso-extend-handle"
          data-iso-extend-handle={node.id}
          transform="translate(0, 23)"
          onPointerDown={(e) => { e.stopPropagation(); onStartExtendDrag(e); }}
          style={{ cursor: "crosshair" }}
        >
          <title>Drag to extend pipe along snapped 3D axis (Shift = fine 50mm step)</title>
          <circle r={9.5} fill="#facc15" stroke="#08131e" strokeWidth={2} />
          <path d="M-4 0 H4 M0 -4 V4" stroke="#08131e" strokeWidth={2} strokeLinecap="round" />
        </g>
      )}
    </g>
  );
}

export function IsoCanvasLabelsSvg({ labels }: { labels: ReadonlyArray<IsoPlacedLabel> }) {
  return (
    <g pointerEvents="none" className="iso-canvas-labels">
      {labels.map((lb) =>
        lb.kind === "segment" ? (
          <g key={lb.key} transform={`translate(${lb.x.toFixed(1)}, ${lb.y.toFixed(1)})`}>
            <rect x={-lb.w * 0.5} y={-8.5} width={lb.w} height={16} rx={3.5} fill="#07121ee8" stroke={lb.selected ? "#facc15" : "#27435c"} strokeWidth={1} />
            <text textAnchor="middle" y={2.5} fill={lb.selected ? "#fef08a" : "#d6ebfa"} fontSize={9.5} fontWeight={600} fontFamily="ui-monospace, monospace">
              {lb.text}
            </text>
          </g>
        ) : (
          <text
            key={lb.key}
            x={lb.x.toFixed(1)}
            y={lb.y.toFixed(1)}
            textAnchor="middle"
            fill={lb.selected ? "#fde047" : "#dbeafe"}
            fontSize={10}
            fontWeight={lb.selected ? 700 : 500}
            fontFamily="ui-monospace, monospace"
            stroke="#07111b"
            strokeWidth={3}
            paintOrder="stroke"
          >
            {lb.text}
          </text>
        )
      )}
    </g>
  );
}
