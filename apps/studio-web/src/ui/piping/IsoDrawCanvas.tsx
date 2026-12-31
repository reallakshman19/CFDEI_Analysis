import type { PipingNetworkSpec, PipingNodeKind, Vec3 } from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createIsoOffsetJog,
  deleteIsoEntity,
  extendIsoRoute,
  resolveIsoProcessDefaults,
  spliceIsoInlineComponent,
  stretchIsoSegment,
  type IsoActionResult,
} from "./isoDrawActions";
import {
  automaticIsoRouteAxis,
  DEFAULT_ISO_CAMERA,
  findMagneticIsoNode,
  fitIsoCameraToNodes,
  ISO_AXIS_META,
  ISO_VIEW_PRESETS,
  parseTypedXYZ,
  resolveWorkingPlanePoint,
  screenDeltaToWorldAxis,
  type IsoAxisLock,
  type IsoCameraState,
  type IsoDraftPlane,
  type IsoDragAxisSnap,
  type IsoProjectedPoint,
  type IsoSignedAxis,
  type IsoViewPreset,
  type IsoViewportSize,
} from "./isoDrawCore";
import {
  buildIsoGhostPreview,
  buildIsoGridLines,
  buildIsoProjectedScene,
  buildIsoTriad,
  incidentScreenAngleDeg,
} from "./isoDrawSceneModel";
import { IsoNodeGlyphSvg, IsoPipeSegmentSvg } from "./IsoDrawSymbols";
import { IsoDrawToolbar, type IsoToolMode } from "./IsoDrawToolbar";
import { canvasSourceProtected } from "./pipingCanvasActions";

interface Props {
  net: PipingNetworkSpec;
  selection: PipingPickHit | null;
  activeSection?: { npsLabel: string; schedule: string; outerDiameterMm: number; wallThicknessMm: number } | null;
  canUndo: boolean;
  canRedo: boolean;
  onSelect: (hit: PipingPickHit | null) => void;
  onCommit: (nextNet: PipingNetworkSpec, label: string, nextSel?: PipingPickHit | null) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSwitchTo3dSolid: () => void;
}

interface DragRouteState {
  mode: "route" | "orbit" | "pan";
  startX: number;
  startY: number;
  fromNodeId?: string;
  baseCam: IsoCameraState;
  snap?: IsoDragAxisSnap | null;
  tieNode?: { id: string; label: string; pt: IsoProjectedPoint } | null;
}

export function IsoDrawCanvas({
  net, selection, activeSection, canUndo, canRedo, onSelect, onCommit, onUndo, onRedo, onSwitchTo3dSolid,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<IsoViewportSize>({ width: 960, height: 640 });
  const [cam, setCam] = useState<IsoCameraState>(() => fitIsoCameraToNodes(net.nodes, DEFAULT_ISO_CAMERA, { width: 960, height: 640 }));
  const [viewPreset, setViewPreset] = useState<IsoViewPreset>("iso-ne");
  const [toolMode, setToolMode] = useState<IsoToolMode>("route");
  const [axisLock, setAxisLock] = useState<IsoAxisLock>("AUTO");
  const [stepM, setStepM] = useState(0.25);
  const [autoElbow, setAutoElbow] = useState(true);
  const [elbowRatioD, setElbowRatioD] = useState<1.5 | 1.0>(1.5);
  const [draftPlane, setDraftPlane] = useState<IsoDraftPlane>("3D");
  const [gridVisible, setGridVisible] = useState(true);
  const [drag, setDrag] = useState<DragRouteState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const editAllowed = !canvasSourceProtected(net);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 40 && r.height > 40) setViewport({ width: r.width, height: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeNodeId = selection?.kind === "node"
    ? selection.id
    : selection?.kind === "segment"
      ? net.segments.find((s) => s.id === selection.id)?.endNodeId ?? net.nodes.at(-1)?.id ?? null
      : net.nodes.at(-1)?.id ?? null;

  const activeNode = net.nodes.find((n) => n.id === activeNodeId) ?? net.nodes[0];
  const selectedSeg = selection?.kind === "segment" ? net.segments.find((s) => s.id === selection.id) : undefined;
  const defaults = useMemo(() => {
    const base = resolveIsoProcessDefaults(net, selectedSeg);
    return {
      ...base,
      ...(activeSection && !selectedSeg ? {
        nps: activeSection.npsLabel.replace(/[^0-9.]/g, "") || base.nps,
        schedule: activeSection.schedule,
        outerDiameterMm: activeSection.outerDiameterMm,
        wallThicknessMm: activeSection.wallThicknessMm,
      } : {}),
      elbowType: (elbowRatioD === 1.0 ? "SR_1_0D" : "LR_1_5D") as "LR_1_5D" | "SR_1_0D",
    };
  }, [net, selectedSeg, activeSection, elbowRatioD]);

  const autoAxis = useMemo(() => automaticIsoRouteAxis(net, activeNode?.id), [net, activeNode?.id]);
  const scene = useMemo(() => buildIsoProjectedScene(net, cam, viewport), [net, cam, viewport]);
  const gridLines = useMemo(() => buildIsoGridLines(gridVisible, cam, viewport, 0), [gridVisible, cam, viewport]);
  const triad = useMemo(() => buildIsoTriad(cam), [cam]);
  const selectedSegItem = selectedSeg ? scene.projectedSegs.find((s) => s.seg.id === selectedSeg.id) : undefined;

  const ghostPreview = useMemo(
    () => drag?.mode === "route"
      ? buildIsoGhostPreview(drag.fromNodeId, scene.nodeMap, scene.projById, drag.snap, drag.tieNode, cam, viewport)
      : null,
    [drag, scene.nodeMap, scene.projById, cam, viewport]
  );

  const applyResult = (res: IsoActionResult | null, fallbackMsg?: string) => {
    if (!res) { if (fallbackMsg) setNotice(fallbackMsg); return; }
    setNotice(res.notice ?? res.label);
    onCommit(res.net, res.label, res.selection);
  };

  const startRouteDrag = (fromId: string, clientX: number, clientY: number) => {
    if (!editAllowed) { setNotice("Source-bound piping cannot be directly modified here."); return; }
    setDrag({ mode: "route", fromNodeId: fromId, startX: clientX, startY: clientY, baseCam: cam, snap: null, tieNode: null });
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || (e.button === 0 && e.altKey)) { setDrag({ mode: "pan", startX: e.clientX, startY: e.clientY, baseCam: cam }); return; }
    if (e.button === 2) { setDrag({ mode: "orbit", startX: e.clientX, startY: e.clientY, baseCam: cam }); return; }
    if (e.button === 0 && toolMode === "route" && activeNode && editAllowed) { startRouteDrag(activeNode.id, e.clientX, e.clientY); return; }
    if (e.button === 0 && toolMode === "select") setDrag({ mode: "orbit", startX: e.clientX, startY: e.clientY, baseCam: cam });
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (drag.mode === "pan") { setCam({ ...drag.baseCam, panX: drag.baseCam.panX + dx, panY: drag.baseCam.panY + dy }); return; }
    if (drag.mode === "orbit") {
      setCam({ ...drag.baseCam, yawDeg: (drag.baseCam.yawDeg - dx * 0.45 + 360) % 360, pitchDeg: Math.max(-89, Math.min(89, drag.baseCam.pitchDeg + dy * 0.4)) });
      return;
    }
    if (drag.mode === "route" && drag.fromNodeId) {
      const rect = e.currentTarget.getBoundingClientRect();
      const mag = findMagneticIsoNode(e.clientX - rect.left, e.clientY - rect.top, scene.projectedNodes, drag.fromNodeId, 20);
      if (mag) { setDrag({ ...drag, snap: null, tieNode: { id: mag.id, label: mag.label, pt: scene.projById.get(mag.id)! } }); return; }
      const snap = screenDeltaToWorldAxis(dx, dy, cam, { lockedAxis: axisLock, stepM: e.shiftKey ? 0.05 : stepM, minScreenPx: 10 });
      setDrag({ ...drag, snap, tieNode: null });
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    if (drag.mode === "route" && drag.fromNodeId) {
      if (drag.tieNode) {
        applyResult(extendIsoRoute(net, { fromNodeId: drag.fromNodeId, deltaM: [0, 0, 0], snapNodeId: drag.tieNode.id, autoFittings: autoElbow, defaults }));
      } else if (drag.snap && drag.snap.lengthM >= 0.05) {
        applyResult(extendIsoRoute(net, { fromNodeId: drag.fromNodeId, deltaM: drag.snap.deltaM, autoFittings: autoElbow, defaults }));
      }
    } else if (drag.mode === "orbit" && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) {
      onSelect(null);
    }
    setDrag(null);
  };

  const handleAddAxisLeg = (lengthM: number, endKind: PipingNodeKind) => {
    if (!activeNode) return;
    const ax: IsoSignedAxis = axisLock === "AUTO" ? autoAxis : axisLock === "X" ? "+X" : axisLock === "Y" ? "+Y" : axisLock === "Z" ? "+Z" : axisLock;
    const d = ISO_AXIS_META[ax].dir;
    applyResult(extendIsoRoute(net, { fromNodeId: activeNode.id, deltaM: [d[0] * lengthM, d[1] * lengthM, d[2] * lengthM], endKind, autoFittings: autoElbow, defaults }));
  };

  const handleAddXyzTarget = (rawXyz: string, unit: "m" | "mm") => {
    if (!activeNode) return;
    const parsed = parseTypedXYZ(rawXyz, unit);
    if (!parsed) { setNotice("Enter X, Y, Z coordinates separated by commas or spaces."); return; }
    const target = resolveWorkingPlanePoint(activeNode.positionM, parsed, { plane: draftPlane, gridM: 0.01 });
    const deltaM: Vec3 = [Number((target[0] - activeNode.positionM[0]).toFixed(4)), Number((target[1] - activeNode.positionM[1]).toFixed(4)), Number((target[2] - activeNode.positionM[2]).toFixed(4))];
    applyResult(extendIsoRoute(net, { fromNodeId: activeNode.id, deltaM, autoFittings: autoElbow, defaults }), "Target point is identical to origin node.");
  };

  return (
    <div ref={hostRef} className="iso-stage" data-iso-draw-stage>
      <IsoDrawToolbar
        editAllowed={editAllowed} toolMode={toolMode} viewPreset={viewPreset} axisLock={axisLock} autoAxis={autoAxis}
        stepM={stepM} autoElbow={autoElbow} elbowRatioD={elbowRatioD} draftPlane={draftPlane}
        activeNodeLabel={activeNode?.label ?? "Origin"} selectedSeg={selectedSeg}
        selectedSegLenM={selectedSegItem?.lenM ?? null} selection={selection} gridVisible={gridVisible}
        canUndo={canUndo} canRedo={canRedo} notice={notice} onSetToolMode={setToolMode}
        onSelectPreset={(preset) => {
          setViewPreset(preset);
          const p = ISO_VIEW_PRESETS[preset];
          setCam((c) => fitIsoCameraToNodes(net.nodes, { ...c, yawDeg: p.yawDeg, pitchDeg: p.pitchDeg }, viewport));
        }}
        onFitView={() => setCam((c) => fitIsoCameraToNodes(net.nodes, c, viewport))}
        onToggleGrid={() => setGridVisible((g) => !g)} onSetAxisLock={setAxisLock}
        onCycleStepM={() => setStepM((s) => (s === 0.1 ? 0.25 : s === 0.25 ? 0.5 : s === 0.5 ? 1 : 0.1))}
        onToggleAutoElbow={() => setAutoElbow((v) => !v)} onToggleElbowRatio={() => setElbowRatioD((r) => (r === 1.5 ? 1.0 : 1.5))}
        onSetDraftPlane={setDraftPlane} onAddAxisLeg={handleAddAxisLeg} onAddXyzTarget={handleAddXyzTarget}
        onSpliceInline={(kind, minor) =>
          selectedSeg &&
          applyResult(
            spliceIsoInlineComponent(net, selectedSeg.id, 0.5, kind, defaults, minor),
            kind === "reducer" ? "Choose an outlet NPS different from the upstream pipe for a reducer." : undefined
          )
        }
        onCreateJog={(ax, off) => selectedSeg && applyResult(createIsoOffsetJog(net, selectedSeg.id, ax, off, defaults), "Jog axis must be perpendicular to pipe span (>=0.4m).")}
        onStretchSpan={(len) => selectedSeg && applyResult(stretchIsoSegment(net, selectedSeg.id, len))}
        onDeleteSelected={() => applyResult(deleteIsoEntity(net, selection))} onUndo={onUndo} onRedo={onRedo} onSwitchTo3dSolid={onSwitchTo3dSolid}
      />

      <svg
        className="iso-svg-canvas" width={viewport.width} height={viewport.height}
        onContextMenu={(e) => e.preventDefault()} onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove} onPointerUp={handleSvgPointerUp}
        onWheel={(e) => { e.preventDefault(); const f = e.deltaY < 0 ? 1.12 : 0.89; setCam((c) => ({ ...c, zoomPxPerM: Math.max(12, Math.min(260, Number((c.zoomPxPerM * f).toFixed(2)))) })); }}
        data-iso-svg-canvas
      >
        {gridLines.map((gl) => (
          <line key={gl.key} x1={gl.a.x} y1={gl.a.y} x2={gl.b.x} y2={gl.b.y} stroke={gl.major ? "#27435c" : "#152536"} strokeWidth={gl.major ? 1.2 : 0.8} />
        ))}
        {scene.projectedSegs.map(({ seg, aNode, bNode, a, b, lenM }) => (
          <IsoPipeSegmentSvg
            key={seg.id} seg={seg} a={a} b={b} startKind={aNode.kind} endKind={bNode.kind}
            selected={selection?.kind === "segment" && selection.id === seg.id}
            lengthLabel={lenM < 1 ? `${Math.round(lenM * 1000)}mm` : `${lenM.toFixed(2)}m`}
            onSelect={(t) => {
              if (toolMode === "split_fitting" && editAllowed) applyResult(spliceIsoInlineComponent(net, seg.id, t, "valve", defaults));
              else { onSelect({ kind: "segment", id: seg.id }); setNotice(`Selected ${seg.label} (${lenM.toFixed(3)} m)`); }
            }}
          />
        ))}
        {scene.sortedNodes.map(({ node, pt }) => (
          <IsoNodeGlyphSvg
            key={node.id} node={node} pt={pt} angleDeg={incidentScreenAngleDeg(net, node.id, scene.projById)}
            selected={selection?.kind === "node" && selection.id === node.id} isOrigin={activeNode?.id === node.id}
            canDragExtend={editAllowed}
            onSelect={() => {
              if (toolMode === "split_fitting" && selection?.kind === "node") {
                const hit = net.segments.find((s) => s.startNodeId === node.id || s.endNodeId === node.id);
                if (hit) applyResult(spliceIsoInlineComponent(net, hit.id, 0.5, "valve", defaults));
              } else { onSelect({ kind: "node", id: node.id }); setNotice(`Active origin: ${node.label}`); }
            }}
            onStartExtendDrag={(ev) => startRouteDrag(node.id, ev.clientX, ev.clientY)}
          />
        ))}
        {ghostPreview && (
          <g pointerEvents="none" data-iso-ghost-preview>
            <line x1={ghostPreview.fromPt.x} y1={ghostPreview.fromPt.y} x2={ghostPreview.toPt.x} y2={ghostPreview.toPt.y} stroke={ghostPreview.isTie ? "#22d3ee" : "#fbbf24"} strokeWidth={4} strokeDasharray="7 5" strokeLinecap="round" />
            <circle cx={ghostPreview.toPt.x} cy={ghostPreview.toPt.y} r={ghostPreview.isTie ? 11 : 6} fill="none" stroke={ghostPreview.isTie ? "#22d3ee" : "#fbbf24"} strokeWidth={2.2} />
            <g transform={`translate(${((ghostPreview.fromPt.x + ghostPreview.toPt.x) * 0.5).toFixed(1)}, ${(((ghostPreview.fromPt.y + ghostPreview.toPt.y) * 0.5) - 18).toFixed(1)})`}>
              <rect x={-106} y={-11} width={212} height={19} rx={4} fill="#07111be8" stroke="#fbbf24" strokeWidth={1.2} />
              <text textAnchor="middle" y={2} fill="#fef08a" fontSize={10} fontWeight={600} fontFamily="ui-monospace, monospace">{ghostPreview.label}</text>
            </g>
          </g>
        )}
        <g transform={`translate(${Math.max(12, viewport.width - 104)}, 86)`} pointerEvents="none">
          <circle cx={46} cy={46} r={38} fill="#08131ecc" stroke="#243c52" strokeWidth={1} />
          {triad.map((ax) => (
            <g key={ax.id}>
              <line x1={46} y1={46} x2={ax.tx} y2={ax.ty} stroke={ax.color} strokeWidth={2} strokeLinecap="round" />
              <text x={ax.tx + (ax.tx - 46) * 0.28} y={ax.ty + (ax.ty - 46) * 0.28 + 3} textAnchor="middle" fill={ax.color} fontSize={10} fontWeight={700} fontFamily="ui-monospace, monospace">{ax.id}</text>
            </g>
          ))}
        </g>
      </svg>
      <div className="iso-footer-hint">
        Left-drag: Route snapped axis (Shift = 50mm step) · Right-drag: Orbit · Middle/Alt-drag: Pan · Wheel: Zoom · {net.nodes.length} nodes · {net.segments.length} spans
      </div>
    </div>
  );
}
