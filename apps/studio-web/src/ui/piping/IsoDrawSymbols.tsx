import type { PipingNodeSpec, PipingSegmentSpec } from "@g3d/core-contracts";
import type { IsoProjectedPoint } from "./isoDrawCore";

interface SegProps {
  seg: PipingSegmentSpec;
  a: IsoProjectedPoint;
  b: IsoProjectedPoint;
  startKind: PipingNodeSpec["kind"];
  endKind: PipingNodeSpec["kind"];
  selected: boolean;
  lengthLabel: string;
  onSelect: (stationT: number, clientX: number, clientY: number) => void;
}

export function IsoPipeSegmentSvg({
  seg,
  a,
  b,
  selected,
  lengthLabel,
  onSelect,
}: SegProps) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const screenLen = Math.hypot(dx, dy);
  const mx = (a.x + b.x) * 0.5;
  const my = (a.y + b.y) * 0.5;
  const strokeW = Math.max(3, Math.min(7.5, seg.outerDiameterMm * 0.022));
  const col = selected ? "#facc15" : seg.outerDiameterMm >= 300 ? "#38bdf8" : "#63e5cc";

  // Perpendicular normal for crisp label offset & weld end ticks
  const nx = screenLen > 1 ? -dy / screenLen : 0;
  const ny = screenLen > 1 ? dx / screenLen : -1;

  const pickStation = (e: React.MouseEvent<SVGElement>) => {
    e.stopPropagation();
    const rect = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1 ? Math.max(0.15, Math.min(0.85, ((px - a.x) * dx + (py - a.y) * dy) / lenSq)) : 0.5;
    onSelect(t, e.clientX, e.clientY);
  };

  return (
    <g
      className="iso-seg-group"
      data-iso-seg-id={seg.id}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={pickStation}
      style={{ cursor: "pointer", pointerEvents: "all" }}
    >
      {selected && (
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#facc15" strokeWidth={strokeW + 6} strokeOpacity={0.35} strokeLinecap="round" />
      )}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#091420" strokeWidth={strokeW + 3} strokeLinecap="round" />
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={strokeW} strokeLinecap="round" />
      {/* Wide transparent hit target */}
      <line data-iso-seg-hit={seg.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={24} strokeLinecap="round" style={{ pointerEvents: "stroke" }} />
      {/* Weld joint tick marks near ends */}
      {screenLen > 24 && (
        <>
          <line x1={a.x + dx * 0.08 - nx * 4} y1={a.y + dy * 0.08 - ny * 4} x2={a.x + dx * 0.08 + nx * 4} y2={a.y + dy * 0.08 + ny * 4} stroke="#cbd5e1" strokeWidth={1.4} />
          <line x1={a.x + dx * 0.92 - nx * 4} y1={a.y + dy * 0.92 - ny * 4} x2={a.x + dx * 0.92 + nx * 4} y2={a.y + dy * 0.92 + ny * 4} stroke="#cbd5e1" strokeWidth={1.4} />
        </>
      )}
      {screenLen > 34 && (
        <g transform={`translate(${(mx + nx * 13).toFixed(1)}, ${(my + ny * 13).toFixed(1)})`} pointerEvents="none">
          <rect x={-26} y={-9} width={52} height={16} rx={3} fill="#08131ee6" stroke={selected ? "#facc15" : "#274156"} strokeWidth={1} />
          <text textAnchor="middle" y={2.5} fill={selected ? "#fef08a" : "#cde4f6"} fontSize={9.5} fontFamily="ui-monospace, monospace">
            {lengthLabel}
          </text>
        </g>
      )}
    </g>
  );
}

interface NodeProps {
  node: PipingNodeSpec;
  pt: IsoProjectedPoint;
  angleDeg: number;
  selected: boolean;
  isOrigin: boolean;
  canDragExtend: boolean;
  onSelect: () => void;
  onStartExtendDrag: (e: React.PointerEvent<SVGGElement>) => void;
}

function HardwareMarkSvg({ kind, angleDeg }: { kind: PipingNodeSpec["kind"]; angleDeg: number }) {
  if (kind === "valve" || kind === "psv") {
    return (
      <g transform={`rotate(${angleDeg.toFixed(1)})`}>
        <path d="M-11 -7 L0 0 L-11 7 Z M11 -7 L0 0 L11 7 Z" fill="#091420" stroke="#fbbf24" strokeWidth={1.8} strokeLinejoin="round" />
        <path d="M0 0 V-13 M-5 -13 H5" stroke="#fbbf24" strokeWidth={1.8} strokeLinecap="round" />
      </g>
    );
  }
  if (kind === "flange") {
    return (
      <g transform={`rotate(${angleDeg.toFixed(1)})`}>
        <rect x={-5} y={-9} width={3.2} height={18} rx={1} fill="#38bdf8" stroke="#08131e" strokeWidth={0.9} />
        <rect x={1.8} y={-9} width={3.2} height={18} rx={1} fill="#38bdf8" stroke="#08131e" strokeWidth={0.9} />
      </g>
    );
  }
  if (kind === "reducer") {
    return (
      <g transform={`rotate(${angleDeg.toFixed(1)})`}>
        <path d="M-9 -8 L9 -4 V4 L-9 8 Z" fill="#091420" stroke="#a78bfa" strokeWidth={1.8} strokeLinejoin="round" />
      </g>
    );
  }
  if (kind === "anchor") {
    return (
      <g>
        <circle r={8.5} fill="#091420" stroke="#34d399" strokeWidth={2} />
        <path d="M-5 -5 L5 5 M5 -5 L-5 5" stroke="#34d399" strokeWidth={1.9} strokeLinecap="round" />
      </g>
    );
  }
  if (kind === "guide") {
    return (
      <g transform={`rotate(${angleDeg.toFixed(1)})`}>
        <path d="M-10 -12 V-6 M10 -12 V-6 M-13 -9 H-6 M6 -9 H13 M-10 12 V6 M10 12 V6 M-13 9 H-6 M6 9 H13" stroke="#f59e0b" strokeWidth={1.8} strokeLinecap="round" />
      </g>
    );
  }
  if (kind === "elbow") {
    return <circle r={6} fill="#091420" stroke="#fb923c" strokeWidth={2.2} />;
  }
  if (kind === "tee" || kind === "sbc" || kind === "dead_leg") {
    return (
      <g>
        <circle r={7} fill="#091420" stroke="#f472b6" strokeWidth={2} />
        <circle r={2.5} fill="#f472b6" />
      </g>
    );
  }
  return <circle r={4.5} fill="#091420" stroke="#93c5fd" strokeWidth={1.8} />;
}

export function IsoNodeGlyphSvg({
  node,
  pt,
  angleDeg,
  selected,
  isOrigin,
  canDragExtend,
  onSelect,
  onStartExtendDrag,
}: NodeProps) {
  return (
    <g
      className="iso-node-group"
      data-iso-node-id={node.id}
      transform={`translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      style={{ cursor: "pointer", pointerEvents: "all" }}
    >
      {(selected || isOrigin) && (
        <circle r={13} fill="none" stroke={selected ? "#facc15" : "#38bdf8"} strokeWidth={1.6} strokeDasharray={isOrigin ? "3 2" : undefined} />
      )}
      <circle r={14} fill="transparent" />
      <HardwareMarkSvg kind={node.kind} angleDeg={angleDeg} />
      <g transform="translate(11, -11)" pointerEvents="none">
        <text
          fill={selected ? "#fde047" : "#dbeafe"}
          fontSize={10}
          fontWeight={selected ? 700 : 500}
          fontFamily="ui-monospace, monospace"
          stroke="#07111b"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {node.label}
        </text>
      </g>
      {canDragExtend && (isOrigin || selected) && (
        <g
          className="iso-extend-handle"
          data-iso-extend-handle={node.id}
          transform="translate(0, 22)"
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartExtendDrag(e);
          }}
          style={{ cursor: "crosshair" }}
        >
          <title>Drag to extend pipe along snapped 3D axis (Shift = fine step)</title>
          <circle r={9.5} fill="#facc15" stroke="#08131e" strokeWidth={2} />
          <path d="M-4 0 H4 M0 -4 V4" stroke="#08131e" strokeWidth={2} strokeLinecap="round" />
        </g>
      )}
    </g>
  );
}
