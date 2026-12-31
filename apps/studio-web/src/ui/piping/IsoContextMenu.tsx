import type { AsmeFlangeClass, PipingNetworkSpec, PipingNodeSpec, PipingSegmentSpec, Vec3 } from "@g3d/core-contracts";
import { useEffect, useRef } from "react";
import type { IsoSignedAxis, IsoViewPreset } from "./isoDrawCore";
import { inspectNodeTurnGeometry, resolveDefaultReducerNps, type IsoSupportFamily } from "./isoDrawOpsExtra";
import type { ValveStyle } from "./pipingSpecCatalog";

export type IsoContextTarget =
  | { kind: "segment"; segment: PipingSegmentSpec; stationT: number; x: number; y: number }
  | { kind: "node"; node: PipingNodeSpec; x: number; y: number }
  | { kind: "canvas"; x: number; y: number };

interface Props {
  target: IsoContextTarget | null;
  net: PipingNetworkSpec;
  editAllowed: boolean;
  autoElbow: boolean;
  elbowRatioD: 1.5 | 1.0;
  onClose: () => void;
  onFocus3d: (kind: "node" | "segment", id: string) => void;
  onOpenInspectorTab: (tab: "spec" | "edit" | "process" | "support" | "validate") => void;
  onInsertAtSegment: (segId: string, t: number, kind: "valve" | "flange" | "reducer", opts?: { withFlanges?: boolean; minorNps?: string }) => void;
  onSplitSegment: (segId: string, t: number) => void;
  onJogSegment: (segId: string) => void;
  onCascadeSegmentSpec: (segId: string) => void;
  onUpdateValve: (nodeId: string, opts: { valveStyle?: ValveStyle; ratingClass?: AsmeFlangeClass; flipFlow?: boolean }) => void;
  onMateFlangeAtValve: (nodeId: string, side: "upstream" | "downstream" | "both") => void;
  onExtendFromNode: (nodeId: string, axis: IsoSignedAxis, lenM: number) => void;
  onPromoteFitting: (nodeId: string, kind: "elbow" | "tee" | "free", elbowType?: "LR_1_5D" | "SR_1_0D") => void;
  onBranchTee: (segId: string, stationT: number, dir: Vec3, legM: number) => void;
  onAssignSupport: (nodeId: string, family: IsoSupportFamily) => void;
  onDeleteEntity: (kind: "node" | "segment", id: string) => void;
  onFitView: () => void;
  onToggleGrid: () => void;
  onSelectPreset: (p: IsoViewPreset) => void;
  onToggleElbow: () => void;
}

export function IsoContextMenu(p: Props) {
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!p.target) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") p.onClose(); };
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) p.onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onDown); };
  }, [p.target, p.onClose]);

  if (!p.target) return null;
  const t = p.target;
  const left = Math.max(8, Math.min((typeof window !== "undefined" ? window.innerWidth : 1280) - 255, t.x + 4));
  const top = Math.max(8, Math.min((typeof window !== "undefined" ? window.innerHeight : 800) - 360, t.y + 4));

  const act = (fn: () => void) => () => { fn(); p.onClose(); };
  const btn = (label: string, fn: () => void, danger = false, disabled = false) => (
    <button type="button" className={danger ? "iso-ctx-item is-danger" : "iso-ctx-item"} disabled={disabled} onClick={act(fn)}>
      {label}
    </button>
  );

  return (
    <div ref={menuRef} className="iso-context-menu" style={{ left, top }} role="menu" data-iso-context-menu>
      {t.kind === "segment" && (() => {
        const pct = Math.round(t.stationT * 100);
        const redNps = resolveDefaultReducerNps(t.segment);
        const a = p.net.nodes.find((n) => n.id === t.segment.startNodeId);
        const b = p.net.nodes.find((n) => n.id === t.segment.endNodeId);
        const dy = a && b ? Math.abs(b.positionM[1] - a.positionM[1]) : 0;
        const dx = a && b ? Math.abs(b.positionM[0] - a.positionM[0]) : 0;
        const len = a && b ? Math.hypot(b.positionM[0] - a.positionM[0], dy, b.positionM[2] - a.positionM[2]) || 1 : 1;
        const teeDir: Vec3 = dy / len > 0.9 ? [1, 0, 0] : [0, 1, 0];
        const teeAltDir: Vec3 = Math.abs(dx / len) > 0.9 ? [0, 0, 1] : [1, 0, 0];
        const dirLbl = (d: Vec3) => (d[0] > 0 ? "+X" : d[1] > 0 ? "+Y" : "+Z");
        return (
          <>
            <div className="iso-ctx-head">Pipe {t.segment.label} ({t.segment.npsLabel} Sch {t.segment.schedule})</div>
            {btn("Inspect Properties", () => p.onOpenInspectorTab("spec"))}
            {btn(`Insert Flanged Valve (${pct}%)`, () => p.onInsertAtSegment(t.segment.id, t.stationT, "valve", { withFlanges: true }), false, !p.editAllowed)}
            {btn(`Insert Valve Only (${pct}%)`, () => p.onInsertAtSegment(t.segment.id, t.stationT, "valve"), false, !p.editAllowed)}
            {btn(`Insert Flange Pair (${pct}%)`, () => p.onInsertAtSegment(t.segment.id, t.stationT, "flange"), false, !p.editAllowed)}
            {btn(`Insert ${redNps}" Reducer`, () => p.onInsertAtSegment(t.segment.id, t.stationT, "reducer", { minorNps: redNps }), false, !p.editAllowed)}
            {btn(`Branch Tee (${dirLbl(teeDir)} 2m)`, () => p.onBranchTee(t.segment.id, t.stationT, teeDir, 2), false, !p.editAllowed)}
            {btn(`Branch Tee (${dirLbl(teeAltDir)} 2m)`, () => p.onBranchTee(t.segment.id, t.stationT, teeAltDir, 2), false, !p.editAllowed)}
            <div className="iso-ctx-sep" />
            {btn(`Split Span at Click (${pct}%)`, () => p.onSplitSegment(t.segment.id, t.stationT), false, !p.editAllowed)}
            {btn("Resize / Edit Length...", () => p.onOpenInspectorTab("edit"), false, !p.editAllowed)}
            {btn("Add 5-Leg Expansion Jog", () => p.onJogSegment(t.segment.id), false, !p.editAllowed)}
            {btn("Cascade Spec Downstream", () => p.onCascadeSegmentSpec(t.segment.id), false, !p.editAllowed)}
            <div className="iso-ctx-sep" />
            {btn("Focus in 3D Solid", () => p.onFocus3d("segment", t.segment.id))}
            {btn("Delete Pipe Span", () => p.onDeleteEntity("segment", t.segment.id), true, !p.editAllowed)}
          </>
        );
      })()}

      {t.kind === "node" && (t.node.kind === "valve" || t.node.kind === "psv") && (
        <>
          <div className="iso-ctx-head">Valve {t.node.label}</div>
          {btn("Valve Properties & Sizing", () => p.onOpenInspectorTab("spec"))}
          <div className="iso-ctx-sublabel">Style</div>
          <div className="iso-ctx-row">
            {btn("Gate", () => p.onUpdateValve(t.node.id, { valveStyle: "gate" }), false, !p.editAllowed)}
            {btn("Globe", () => p.onUpdateValve(t.node.id, { valveStyle: "globe_control" }), false, !p.editAllowed)}
            {btn("Ball", () => p.onUpdateValve(t.node.id, { valveStyle: "ball" }), false, !p.editAllowed)}
            {btn("Check", () => p.onUpdateValve(t.node.id, { valveStyle: "check" }), false, !p.editAllowed)}
          </div>
          <div className="iso-ctx-sep" />
          {btn("+ Attach Inlet Flange (B16.5)", () => p.onMateFlangeAtValve(t.node.id, "upstream"), false, !p.editAllowed)}
          {btn("+ Attach Outlet Flange (B16.5)", () => p.onMateFlangeAtValve(t.node.id, "downstream"), false, !p.editAllowed)}
          {btn("+ Mate Both Flanges", () => p.onMateFlangeAtValve(t.node.id, "both"), false, !p.editAllowed)}
          {btn("Flip Flow Direction", () => p.onUpdateValve(t.node.id, { flipFlow: true }), false, !p.editAllowed)}
          <div className="iso-ctx-sep" />
          {btn("Focus in 3D Solid", () => p.onFocus3d("node", t.node.id))}
          {btn("Delete Valve", () => p.onDeleteEntity("node", t.node.id), true, !p.editAllowed)}
        </>
      )}

      {t.kind === "node" && t.node.kind !== "valve" && t.node.kind !== "psv" && (() => {
        const geom = inspectNodeTurnGeometry(p.net, t.node.id);
        const deg = geom.degree;
        const hasSup = Boolean(t.node.supports?.length || t.node.kind === "anchor" || t.node.kind === "guide");
        return (
          <>
            <div className="iso-ctx-head">{t.node.label} · {t.node.kind.toUpperCase()} ({deg} link{deg === 1 ? "" : "s"})</div>
            {btn("Extend +X (2m)", () => p.onExtendFromNode(t.node.id, "+X", 2), false, !p.editAllowed)}
            <div className="iso-ctx-row">
              {btn("-X", () => p.onExtendFromNode(t.node.id, "-X", 2), false, !p.editAllowed)}
              {btn("+Y", () => p.onExtendFromNode(t.node.id, "+Y", 2), false, !p.editAllowed)}
              {btn("-Y", () => p.onExtendFromNode(t.node.id, "-Y", 2), false, !p.editAllowed)}
              {btn("+Z", () => p.onExtendFromNode(t.node.id, "+Z", 2), false, !p.editAllowed)}
              {btn("-Z", () => p.onExtendFromNode(t.node.id, "-Z", 2), false, !p.editAllowed)}
            </div>
            {(geom.isCorner || t.node.kind === "elbow") && (
              <>
                <div className="iso-ctx-sep" />
                <div className="iso-ctx-sublabel">Corner · Elbow ({Math.round(geom.turnDeg)}°)</div>
                <div className="iso-ctx-row">
                  {btn(t.node.kind === "elbow" ? "1.5D LR Elbow" : "Add 1.5D Elbow", () => p.onPromoteFitting(t.node.id, "elbow", "LR_1_5D"), false, !p.editAllowed)}
                  {btn(t.node.kind === "elbow" ? "1.0D SR Elbow" : "Add 1.0D Elbow", () => p.onPromoteFitting(t.node.id, "elbow", "SR_1_0D"), false, !p.editAllowed)}
                </div>
                {t.node.kind === "elbow" && btn("Remove Elbow -> Free", () => p.onPromoteFitting(t.node.id, "free"), false, !p.editAllowed)}
              </>
            )}
            {deg === 3 && (
              <>
                <div className="iso-ctx-sep" />
                <div className="iso-ctx-sublabel">3-Pipe Junction · Tee</div>
                {btn(t.node.kind === "tee" ? "Refresh ASME B16.9 Tee" : "Add Tee (ASME B16.9)", () => p.onPromoteFitting(t.node.id, "tee"), false, !p.editAllowed)}
                {t.node.kind === "tee" && btn("Remove Tee -> Free", () => p.onPromoteFitting(t.node.id, "free"), false, !p.editAllowed)}
              </>
            )}
            <div className="iso-ctx-sep" />
            <div className="iso-ctx-sublabel">Restraint / Support</div>
            <div className="iso-ctx-row">
              {btn("Anchor", () => p.onAssignSupport(t.node.id, "ANCHOR"), false, !p.editAllowed)}
              {btn("Guide", () => p.onAssignSupport(t.node.id, "GUIDE"), false, !p.editAllowed)}
              {btn("Rest", () => p.onAssignSupport(t.node.id, "REST"), false, !p.editAllowed)}
              {btn("Stop", () => p.onAssignSupport(t.node.id, "LINE_STOP"), false, !p.editAllowed)}
              {btn("Spring", () => p.onAssignSupport(t.node.id, "SPRING_CAN"), false, !p.editAllowed)}
            </div>
            {hasSup && btn("Clear Support -> Free", () => p.onAssignSupport(t.node.id, "FREE"), false, !p.editAllowed)}
            <div className="iso-ctx-sep" />
            {btn("Edit Coordinates / Process...", () => p.onOpenInspectorTab("edit"))}
            {btn("Focus in 3D Solid", () => p.onFocus3d("node", t.node.id))}
            {p.net.nodes.length > 1 && btn("Delete Node", () => p.onDeleteEntity("node", t.node.id), true, !p.editAllowed)}
          </>
        );
      })()}

      {t.kind === "canvas" && (
        <>
          <div className="iso-ctx-head">Isometric Canvas</div>
          {btn("Fit All", p.onFitView)}
          {btn("Toggle Grid", p.onToggleGrid)}
          {btn(`Toggle Auto Elbow (${p.autoElbow ? `${p.elbowRatioD}D On` : "Off"})`, p.onToggleElbow)}
          <div className="iso-ctx-sublabel">Camera Views</div>
          <div className="iso-ctx-row">
            {btn("ISO NE", () => p.onSelectPreset("iso-ne"))}
            {btn("ISO NW", () => p.onSelectPreset("iso-nw"))}
            {btn("Plan", () => p.onSelectPreset("plan"))}
            {btn("Front", () => p.onSelectPreset("front"))}
          </div>
        </>
      )}
    </div>
  );
}
