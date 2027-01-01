import type { AsmeFlangeClass, PipingNetworkSpec, PipingNodeKind, PipingNodeSpec, PipingSegmentSpec, Vec3 } from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import { useState } from "react";
import {
  ISO_AXIS_META,
  ISO_VIEW_PRESETS,
  type IsoAxisLock,
  type IsoDraftPlane,
  type IsoSignedAxis,
  type IsoViewPreset,
} from "./isoDrawCore";
import type { InlineStationPreset } from "./isoDrawFittingOps";
import { inspectNodeTurnGeometry, resolveDefaultReducerNps, type IsoSupportFamily } from "./isoDrawOpsExtra";
import type { IsoPlacementTool } from "./IsoPropertyWaterfall";

export type IsoCanvasMode = "select" | "extend" | "support";

interface Props {
  editAllowed: boolean;
  canvasMode: IsoCanvasMode;
  activeTool: IsoPlacementTool;
  viewPreset: IsoViewPreset;
  axisLock: IsoAxisLock;
  autoAxis: IsoSignedAxis;
  stepM: number;
  autoElbow: boolean;
  elbowRatioD: 1.5 | 1.0;
  draftPlane: IsoDraftPlane;
  ratingClass: AsmeFlangeClass;
  net: PipingNetworkSpec;
  activeNode: PipingNodeSpec | undefined;
  selectedSeg: PipingSegmentSpec | undefined;
  selectedSegLenM: number | null;
  selection: PipingPickHit | null;
  gridVisible: boolean;
  canUndo: boolean;
  canRedo: boolean;
  notice: string | null;
  leftOpen: boolean;
  rightOpen: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onSelectMode: (m: IsoCanvasMode) => void;
  onSelectFittingTool: (t: IsoPlacementTool) => void;
  onSelectPreset: (p: IsoViewPreset) => void;
  onFitView: () => void;
  onToggleGrid: () => void;
  onSetAxisLock: (ax: IsoAxisLock) => void;
  onCycleStepM: () => void;
  onToggleAutoElbow: () => void;
  onToggleElbowRatio: () => void;
  onSetDraftPlane: (pl: IsoDraftPlane) => void;
  onAddAxisLeg: (lengthM: number, endKind: PipingNodeKind) => void;
  onAddXyzTarget: (rawXyz: string, unit: "m" | "mm") => void;
  onPlaceOnSegment: (
    kind: "valve" | "flange" | "reducer",
    station: InlineStationPreset,
    opts?: { withFlanges?: boolean; minorNps?: string }
  ) => void;
  onMateFlangeAtValve: (valveId: string, side: "auto" | "upstream" | "downstream") => void;
  onPromoteNode: (nodeId: string, kind: "elbow" | "tee" | "free", elbowType?: "LR_1_5D" | "SR_1_0D") => void;
  onBranchTee: (segId: string, station: InlineStationPreset, dir: Vec3, legM: number) => void;
  onAssignSupport: (nodeId: string, family: IsoSupportFamily, gapMm?: number) => void;
  onDeleteSelected: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSwitchTo3dSolid: () => void;
}

const FITTING_BUTTONS: ReadonlyArray<{ id: IsoPlacementTool; label: string }> = [
  { id: "PIPE", label: "Pipe" },
  { id: "ELBOW", label: "Elbow" },
  { id: "TEE", label: "Tee" },
  { id: "REDUCER", label: "Red" },
  { id: "VALVE", label: "Valve" },
  { id: "FLANGE", label: "Flange" },
];

export function IsoDrawToolbar(p: Props) {
  return (
    <section className="iso-strip" data-iso-strip>
      <div className="iso-strip-row" role="toolbar" aria-label="3D Iso Draw toolbar">
        <div className="iso-tool-group">
          <button type="button" className="seg-btn" aria-pressed={p.leftOpen} onClick={p.onToggleLeft} title="Toggle Left Property Explorer" aria-label="Toggle Left Property Explorer">
            ◧
          </button>
          <button type="button" className="seg-btn" aria-pressed={p.canvasMode === "select"} onClick={() => p.onSelectMode("select")}>
            Select
          </button>
          <button type="button" className="seg-btn" aria-pressed={p.canvasMode === "extend"} disabled={!p.editAllowed} onClick={() => p.onSelectMode("extend")}>
            Extend
          </button>
          <button type="button" className="seg-btn" aria-pressed={p.canvasMode === "support"} disabled={!p.editAllowed} onClick={() => p.onSelectMode("support")}>
            Support
          </button>
        </div>

        <div className="iso-tool-group" role="group" aria-label="Fittings">
          {FITTING_BUTTONS.map((btn) => (
            <button
              key={btn.id}
              type="button"
              className="seg-btn"
              data-iso-comp={btn.id}
              aria-pressed={p.activeTool === btn.id}
              disabled={!p.editAllowed}
              onClick={() => p.onSelectFittingTool(btn.id)}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="iso-tool-group" role="group" aria-label="View & Edit">
          <select
            className="iso-view-select"
            aria-label="Camera projection"
            value={p.viewPreset}
            onChange={(e) => p.onSelectPreset(e.target.value as IsoViewPreset)}
          >
            {(Object.keys(ISO_VIEW_PRESETS) as IsoViewPreset[]).map((k) => (
              <option key={k} value={k}>{ISO_VIEW_PRESETS[k].label}</option>
            ))}
          </select>
          <button type="button" className="seg-btn" onClick={p.onFitView}>Fit</button>
          <button type="button" className="seg-btn" aria-pressed={p.gridVisible} onClick={p.onToggleGrid}>Grid</button>
          <button type="button" className="seg-btn" aria-pressed={p.autoElbow} onClick={p.onToggleAutoElbow}>
            {p.autoElbow ? `${p.elbowRatioD}D` : "Miter"}
          </button>
          <button type="button" className="seg-btn" onClick={p.onCycleStepM} title="Drag grid step">
            {p.stepM}m
          </button>
          <button type="button" className="seg-btn" onClick={p.onUndo} disabled={!p.canUndo}>↶</button>
          <button type="button" className="seg-btn" onClick={p.onRedo} disabled={!p.canRedo}>↷</button>
          <button type="button" className="seg-btn iso-danger-btn" disabled={!p.editAllowed || !p.selection} onClick={p.onDeleteSelected}>
            Del
          </button>
          <button type="button" className="seg-btn iso-accent-btn" onClick={p.onSwitchTo3dSolid}>
            3D Solid
          </button>
          <button type="button" className="seg-btn" aria-pressed={p.rightOpen} onClick={p.onToggleRight} title="Toggle Right Waterfall Inspector" aria-label="Toggle Right Waterfall Inspector">
            ◨
          </button>
        </div>
      </div>
    </section>
  );
}

export function IsoBottomHudBar(p: Props) {
  const [entryMode, setEntryMode] = useState<"axis" | "xyz">("axis");
  const [lenInput, setLenInput] = useState("2.5");
  const [lenUnit, setLenUnit] = useState<"m" | "mm">("m");
  const [xyzInput, setXyzInput] = useState("4, 0.8, 0");
  const [station, setStation] = useState<InlineStationPreset>("centre");

  const isValveNode = p.activeNode && (p.activeNode.kind === "valve" || p.activeNode.kind === "psv");
  const isInlineTool = p.activeTool === "VALVE" || p.activeTool === "FLANGE" || p.activeTool === "REDUCER" || p.activeTool === "TEE";
  const nodeGeom = p.activeNode ? inspectNodeTurnGeometry(p.net, p.activeNode.id) : null;
  const redNps = resolveDefaultReducerNps(p.selectedSeg);

  return (
    <section className="iso-bottom-hud" data-iso-bottom-hud aria-label="Drawing actions">
      <div className="iso-hud-body">
        {p.canvasMode === "support" && p.activeNode ? (
          <div className="iso-hud-row">
            <div className="iso-range-inputs">
              <strong className="iso-route-origin">Support @ {p.activeNode.label}</strong>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onAssignSupport(p.activeNode!.id, "ANCHOR")}>Anchor</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onAssignSupport(p.activeNode!.id, "GUIDE")}>Guide</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onAssignSupport(p.activeNode!.id, "REST")}>Rest</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onAssignSupport(p.activeNode!.id, "LINE_STOP")}>Line Stop</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onAssignSupport(p.activeNode!.id, "SPRING_CAN")}>Spring</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onAssignSupport(p.activeNode!.id, "FREE")}>Free</button>
            </div>
          </div>
        ) : p.activeTool === "ELBOW" ? (
          <div className="iso-hud-row">
            <div className="iso-range-inputs">
              <strong className="iso-route-origin">Elbow Tool{p.activeNode ? ` · ${p.activeNode.label}` : ""}</strong>
              {p.activeNode && nodeGeom?.isCorner ? (
                <>
                  <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(p.activeNode!.id, "elbow", "LR_1_5D")}>Fit 1.5D LR Elbow</button>
                  <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(p.activeNode!.id, "elbow", "SR_1_0D")}>Fit 1.0D SR Elbow</button>
                  {p.activeNode.kind === "elbow" && (
                    <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(p.activeNode!.id, "free")}>Remove</button>
                  )}
                </>
              ) : (
                <span className="iso-muted">Click any 2-pipe corner node on the canvas or in Explorer to add/edit an Elbow.</span>
              )}
            </div>
          </div>
        ) : p.activeTool === "TEE" && p.activeNode && nodeGeom?.degree === 3 ? (
          <div className="iso-hud-row">
            <div className="iso-range-inputs">
              <strong className="iso-route-origin">3-Pipe Junction {p.activeNode.label}</strong>
              <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(p.activeNode!.id, "tee")}>Add ASME B16.9 Tee</button>
              {p.activeNode.kind === "tee" && (
                <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(p.activeNode!.id, "free")}>Remove Tee</button>
              )}
            </div>
          </div>
        ) : isValveNode && p.activeTool === "FLANGE" ? (
          <div className="iso-hud-row">
            <div className="iso-range-inputs">
              <strong className="iso-route-origin">Valve {p.activeNode!.label} · Class {p.ratingClass}# Flange</strong>
              <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onMateFlangeAtValve(p.activeNode!.id, "upstream")}>+ Inlet Flange</button>
              <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onMateFlangeAtValve(p.activeNode!.id, "downstream")}>+ Outlet Flange</button>
            </div>
          </div>
        ) : p.selectedSeg && isInlineTool ? (
          <div className="iso-hud-row">
            <div className="iso-range-inputs">
              <strong className="iso-route-origin">
                Place {p.activeTool} on {p.selectedSeg.label} ({p.selectedSegLenM?.toFixed(2)}m)
              </strong>
              {(["start", "centre", "end"] as InlineStationPreset[]).map((st) => (
                <button key={st} type="button" className={`iso-ax-btn ${station === st ? "active" : ""}`} onClick={() => setStation(st)}>
                  {st === "start" ? "Start" : st === "centre" ? "Centre" : "End"}
                </button>
              ))}
              {p.activeTool === "VALVE" && (
                <>
                  <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("valve", station)}>Place Valve</button>
                  <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("valve", station, { withFlanges: true })}>+ Flanged Assembly</button>
                </>
              )}
              {p.activeTool === "FLANGE" && (
                <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("flange", station)}>Place Flange Pair</button>
              )}
              {p.activeTool === "REDUCER" && (
                <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("reducer", station, { minorNps: redNps })}>Place Reducer ({redNps}")</button>
              )}
              {p.activeTool === "TEE" && (
                (["+X", "-X", "+Y", "-Y", "+Z", "-Z"] as IsoSignedAxis[]).map((ax) => (
                  <button key={ax} type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onBranchTee(p.selectedSeg!.id, station, ISO_AXIS_META[ax].dir, 2)}>
                    Tee {ax}
                  </button>
                ))
              )}
            </div>
          </div>
        ) : p.selectedSeg ? (
          <div className="iso-hud-row">
            <div className="iso-range-inputs">
              <strong className="iso-route-origin">
                {p.selectedSeg.label} · {p.selectedSegLenM?.toFixed(3)} m ({p.selectedSeg.npsLabel} Sch {p.selectedSeg.schedule})
              </strong>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("valve", "centre")}>+ Valve</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("valve", "centre", { withFlanges: true })}>+ Flanged Valve</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("flange", "centre")}>+ Flange</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("reducer", "centre", { minorNps: redNps })}>+ Reducer</button>
              <button type="button" className="iso-mini-btn" onClick={() => p.onSelectMode("extend")}>Extend</button>
            </div>
          </div>
        ) : (
          <div className="iso-hud-row">
            <div className="iso-range-inputs">
              <strong className="iso-route-origin">From {p.activeNode?.label ?? "Origin"}</strong>
              <div className="iso-axis-pills">
                <button type="button" className={`iso-ax-btn ${entryMode === "axis" ? "active" : ""}`} onClick={() => setEntryMode("axis")}>Axis</button>
                <button type="button" className={`iso-ax-btn ${entryMode === "xyz" ? "active" : ""}`} onClick={() => setEntryMode("xyz")}>XYZ</button>
              </div>
              {entryMode === "axis" ? (
                <form
                  className="iso-inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = Number(lenInput);
                    if (Number.isFinite(v) && v > 0) p.onAddAxisLeg(lenUnit === "mm" ? v * 0.001 : v, "free");
                  }}
                >
                  <select value={p.axisLock} onChange={(e) => p.onSetAxisLock(e.target.value as IsoAxisLock)} aria-label="Route axis">
                    <option value="AUTO">Auto ({ISO_AXIS_META[p.autoAxis].label})</option>
                    {(["+X", "-X", "+Y", "-Y", "+Z", "-Z"] as IsoSignedAxis[]).map((ax) => (
                      <option key={ax} value={ax}>{ISO_AXIS_META[ax].label}</option>
                    ))}
                  </select>
                  <input value={lenInput} onChange={(e) => setLenInput(e.target.value)} aria-label="Run distance" data-iso-len-input />
                  <select value={lenUnit} onChange={(e) => setLenUnit(e.target.value as "m" | "mm")} aria-label="Distance unit">
                    <option value="m">m</option>
                    <option value="mm">mm</option>
                  </select>
                  <button type="submit" className="iso-apply-btn" disabled={!p.editAllowed} data-iso-add-btn>+ Add Pipe</button>
                  <div className="iso-axis-pills">
                    {[1, 2, 3, 5].map((mVal) => (
                      <button key={mVal} type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onAddAxisLeg(mVal, "free")}>
                        +{mVal}m
                      </button>
                    ))}
                  </div>
                </form>
              ) : (
                <form
                  className="iso-inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    p.onAddXyzTarget(xyzInput, lenUnit);
                  }}
                >
                  <div className="iso-axis-pills">
                    {(["3D", "XZ", "XY", "YZ"] as IsoDraftPlane[]).map((pl) => (
                      <button key={pl} type="button" className={`iso-ax-btn ${p.draftPlane === pl ? "active" : ""}`} onClick={() => p.onSetDraftPlane(pl)}>
                        {pl}
                      </button>
                    ))}
                  </div>
                  <input className="iso-xyz-input" value={xyzInput} onChange={(e) => setXyzInput(e.target.value)} placeholder="X, Y, Z" aria-label="Target XYZ coordinates" data-iso-xyz-input />
                  <select value={lenUnit} onChange={(e) => setLenUnit(e.target.value as "m" | "mm")} aria-label="XYZ unit">
                    <option value="m">m</option>
                    <option value="mm">mm</option>
                  </select>
                  <button type="submit" className="iso-apply-btn" disabled={!p.editAllowed} data-iso-xyz-btn>Route XYZ</button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>

      {p.notice && (
        <div className="iso-hud-notices">
          <div className={`iso-banner ${/short|wrong|different|error|already|unable/i.test(p.notice) ? "is-err" : "is-info"}`}>{p.notice}</div>
        </div>
      )}
    </section>
  );
}
