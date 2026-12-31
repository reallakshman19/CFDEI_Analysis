import type { AsmeFlangeClass, PipingNetworkSpec, PipingNodeSpec, PipingSegmentSpec } from "@g3d/core-contracts";
import { useEffect, useRef } from "react";
import type { IsoSignedAxis, IsoViewPreset } from "./isoDrawCore";
import type { IsoSupportFamily } from "./isoDrawOpsExtra";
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
  onPromoteFitting: (nodeId: string, kind: "elbow" | "tee") => void;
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
        return (
          <>
            <div className="iso-ctx-head">Pipe {t.segment.label} ({t.segment.npsLabel} Sch {t.segment.schedule})</div>
            {btn("Inspect Properties", () => p.onOpenInspectorTab("spec"))}
            {btn(`Insert Flanged Valve (${pct}%)`, () => p.onInsertAtSegment(t.segment.id, t.stationT, "valve", { withFlanges: true }), false, !p.editAllowed)}
            {btn(`Insert Valve Only (${pct}%)`, () => p.onInsertAtSegment(t.segment.id, t.stationT, "valve"), false, !p.editAllowed)}
            {btn(`Insert Flange Pair (${pct}%)`, () => p.onInsertAtSegment(t.segment.id, t.stationT, "flange"), false, !p.editAllowed)}
            {btn('Insert 6" Reducer', () => p.onInsertAtSegment(t.segment.id, t.stationT, "reducer", { minorNps: "6" }), false, !p.editAllowed)}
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
        const deg = p.net.segments.filter((s) => s.startNodeId === t.node.id || s.endNodeId === t.node.id).length;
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
            <div className="iso-ctx-sep" />
            {deg === 2 && btn("Fit 1.5D Elbow @ Node", () => p.onPromoteFitting(t.node.id, "elbow"), false, !p.editAllowed)}
            {deg === 3 && btn("Fit ASME B16.9 Tee @ Node", () => p.onPromoteFitting(t.node.id, "tee"), false, !p.editAllowed)}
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
