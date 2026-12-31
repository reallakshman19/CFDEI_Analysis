import type { PipingNodeKind, PipingSegmentSpec } from "@g3d/core-contracts";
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
import { ASME_PIPE_SCHEDULES_CATALOG } from "./pipingSpecCatalog";

export type IsoToolMode = "select" | "route" | "split_fitting";

interface Props {
  editAllowed: boolean;
  toolMode: IsoToolMode;
  viewPreset: IsoViewPreset;
  axisLock: IsoAxisLock;
  autoAxis: IsoSignedAxis;
  stepM: number;
  autoElbow: boolean;
  elbowRatioD: 1.5 | 1.0;
  draftPlane: IsoDraftPlane;
  activeNodeLabel: string;
  selectedSeg: PipingSegmentSpec | undefined;
  selectedSegLenM: number | null;
  selection: PipingPickHit | null;
  gridVisible: boolean;
  canUndo: boolean;
  canRedo: boolean;
  notice: string | null;
  onSetToolMode: (m: IsoToolMode) => void;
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
  onSpliceInline: (kind: Exclude<PipingNodeKind, "free">, minorNps?: string) => void;
  onCreateJog: (axis: "X" | "Y" | "Z", offsetM: number) => void;
  onStretchSpan: (lengthM: number) => void;
  onDeleteSelected: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSwitchTo3dSolid: () => void;
}

const END_KINDS: ReadonlyArray<{ kind: PipingNodeKind; label: string }> = [
  { kind: "free", label: "Pipe End" },
  { kind: "anchor", label: "Anchor" },
  { kind: "guide", label: "Guide" },
];

export function IsoDrawToolbar(p: Props) {
  const [entryMode, setEntryMode] = useState<"axis" | "xyz">("axis");
  const [lenInput, setLenInput] = useState("2.5");
  const [lenUnit, setLenUnit] = useState<"m" | "mm">("m");
  const [endKind, setEndKind] = useState<PipingNodeKind>("free");
  const [xyzInput, setXyzInput] = useState("3, 0.8, 0");
  const [jogAxis, setJogAxis] = useState<"X" | "Y" | "Z">("Y");
  const [jogOffset, setJogOffset] = useState("0.8");
  const [minorNps, setMinorNps] = useState("6");
  const [stretchVal, setStretchVal] = useState("");

  const effectiveSegLen = stretchVal || (p.selectedSegLenM !== null ? p.selectedSegLenM.toFixed(3) : "");

  return (
    <>
      {/* Top ISO Draw Command Ribbon */}
      <div className="iso-top-bar">
        <div className="iso-pill-group">
          <button type="button" data-iso-tool="select" aria-pressed={p.toolMode === "select"} onClick={() => p.onSetToolMode("select")}>
            Select
          </button>
          <button
            type="button"
            data-iso-tool="route"
            aria-pressed={p.toolMode === "route"}
            disabled={!p.editAllowed}
            onClick={() => p.onSetToolMode("route")}
          >
            + ISO Route
          </button>
          <button
            type="button"
            data-iso-tool="split_fitting"
            aria-pressed={p.toolMode === "split_fitting"}
            disabled={!p.editAllowed}
            onClick={() => p.onSetToolMode("split_fitting")}
            title="Click a pipe segment to splice Valve, Flange, or Reducer"
          >
            Inline Fitting
          </button>
        </div>

        <div className="iso-pill-group">
          {(["iso-ne", "iso-nw", "plan", "front", "side"] as IsoViewPreset[]).map((preset) => (
            <button key={preset} type="button" aria-pressed={p.viewPreset === preset} onClick={() => p.onSelectPreset(preset)}>
              {ISO_VIEW_PRESETS[preset].label}
            </button>
          ))}
          <button type="button" onClick={p.onFitView}>Fit</button>
          <button type="button" aria-pressed={p.gridVisible} onClick={p.onToggleGrid}>Grid</button>
        </div>

        <div className="iso-pill-group">
          <button type="button" aria-pressed={p.autoElbow} onClick={p.onToggleAutoElbow} title="Automatically place dimensioned elbows at route turns">
            {p.autoElbow ? `Auto ${p.elbowRatioD}D` : "Miter"}
          </button>
          {p.autoElbow && (
            <button type="button" onClick={p.onToggleElbowRatio} title="Switch 1.5D LR vs 1.0D SR elbow ratio">
              {p.elbowRatioD}D
            </button>
          )}
          <button type="button" onClick={p.onCycleStepM} title="Drag grid snap increment">
            Step {p.stepM}m
          </button>
          <button type="button" onClick={p.onUndo} disabled={!p.canUndo}>Undo</button>
          <button type="button" onClick={p.onRedo} disabled={!p.canRedo}>Redo</button>
          {p.selection && (
            <button type="button" className="iso-danger-btn" disabled={!p.editAllowed} onClick={p.onDeleteSelected}>
              Del
            </button>
          )}
          <button type="button" className="iso-accent-btn" onClick={p.onSwitchTo3dSolid}>
            3D Solid
          </button>
        </div>
      </div>

      {/* Bottom Interactive Route Console */}
      <div className="iso-bottom-dock">
        {p.notice && <div className="iso-notice-pill">{p.notice}</div>}

        {p.selectedSeg ? (
          <div className="iso-console-row">
            <strong className="iso-origin-tag">
              Span {p.selectedSeg.label} · {p.selectedSegLenM?.toFixed(3)} m
            </strong>
            <div className="iso-pill-group">
              <button type="button" disabled={!p.editAllowed} onClick={() => p.onSpliceInline("valve")}>+ Valve</button>
              <button type="button" disabled={!p.editAllowed} onClick={() => p.onSpliceInline("flange")}>+ Flange</button>
              <button type="button" disabled={!p.editAllowed} onClick={() => p.onSpliceInline("anchor")}>+ Anchor</button>
              <button type="button" disabled={!p.editAllowed} onClick={() => p.onSpliceInline("guide")}>+ Guide</button>
              <select aria-label="Reducer outlet NPS" value={minorNps} onChange={(e) => setMinorNps(e.target.value)}>
                {ASME_PIPE_SCHEDULES_CATALOG.map((r) => (
                  <option key={r.nps} value={r.nps}>{r.nps}"</option>
                ))}
              </select>
              <button type="button" disabled={!p.editAllowed} onClick={() => p.onSpliceInline("reducer", minorNps)}>+ Reducer</button>
            </div>
            <form
              className="iso-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                const val = Number(effectiveSegLen);
                if (Number.isFinite(val) && val >= 0.05) {
                  p.onStretchSpan(val);
                  setStretchVal("");
                }
              }}
            >
              <span>Stretch m:</span>
              <input value={effectiveSegLen} onChange={(e) => setStretchVal(e.target.value)} aria-label="Segment length metres" />
              <button type="submit" disabled={!p.editAllowed}>Apply</button>
            </form>
            <form
              className="iso-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                const off = Number(jogOffset);
                if (Number.isFinite(off) && Math.abs(off) >= 0.1) p.onCreateJog(jogAxis, off);
              }}
            >
              <span>5-Leg Jog:</span>
              <select value={jogAxis} onChange={(e) => setJogAxis(e.target.value as "X" | "Y" | "Z")} aria-label="Jog offset axis">
                <option value="X">X</option>
                <option value="Y">Y (Elev)</option>
                <option value="Z">Z</option>
              </select>
              <input value={jogOffset} onChange={(e) => setJogOffset(e.target.value)} aria-label="Jog offset metres" />
              <button type="submit" disabled={!p.editAllowed}>Jog</button>
            </form>
          </div>
        ) : (
          <div className="iso-console-row">
            <strong className="iso-origin-tag">From {p.activeNodeLabel}</strong>

            <div className="iso-pill-group">
              <button type="button" aria-pressed={entryMode === "axis"} onClick={() => setEntryMode("axis")}>Axis</button>
              <button type="button" aria-pressed={entryMode === "xyz"} onClick={() => setEntryMode("xyz")}>XYZ</button>
            </div>

            {entryMode === "axis" ? (
              <form
                className="iso-inline-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const num = Number(lenInput);
                  if (!Number.isFinite(num) || num <= 0) return;
                  p.onAddAxisLeg(lenUnit === "mm" ? num * 0.001 : num, endKind);
                }}
              >
                <select value={p.axisLock} onChange={(e) => p.onSetAxisLock(e.target.value as IsoAxisLock)} aria-label="Route axis">
                  <option value="AUTO">Auto ({ISO_AXIS_META[p.autoAxis].label})</option>
                  {(["+X", "-X", "+Y", "-Y", "+Z", "-Z"] as IsoSignedAxis[]).map((ax) => (
                    <option key={ax} value={ax}>{ISO_AXIS_META[ax].label}</option>
                  ))}
                </select>
                <input
                  value={lenInput}
                  onChange={(e) => setLenInput(e.target.value)}
                  aria-label="Run distance"
                  data-iso-len-input
                />
                <select value={lenUnit} onChange={(e) => setLenUnit(e.target.value as "m" | "mm")} aria-label="Distance unit">
                  <option value="m">m</option>
                  <option value="mm">mm</option>
                </select>
                <select value={endKind} onChange={(e) => setEndKind(e.target.value as PipingNodeKind)} aria-label="End fitting">
                  {END_KINDS.map((k) => (
                    <option key={k.kind} value={k.kind}>{k.label}</option>
                  ))}
                </select>
                <button type="submit" className="iso-primary-btn" disabled={!p.editAllowed} data-iso-add-btn>
                  + Add Pipe
                </button>
                <div className="iso-detents">
                  {[1, 2, 3, 5].map((mVal) => (
                    <button
                      key={mVal}
                      type="button"
                      disabled={!p.editAllowed}
                      onClick={() => p.onAddAxisLeg(mVal, endKind)}
                    >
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
                <div className="iso-pill-group">
                  {(["3D", "XZ", "XY", "YZ"] as IsoDraftPlane[]).map((pl) => (
                    <button key={pl} type="button" aria-pressed={p.draftPlane === pl} onClick={() => p.onSetDraftPlane(pl)}>
                      {pl}
                    </button>
                  ))}
                </div>
                <input
                  className="iso-xyz-input"
                  value={xyzInput}
                  onChange={(e) => setXyzInput(e.target.value)}
                  placeholder="X, Y, Z"
                  aria-label="Target XYZ coordinates"
                  data-iso-xyz-input
                />
                <select value={lenUnit} onChange={(e) => setLenUnit(e.target.value as "m" | "mm")} aria-label="XYZ unit">
                  <option value="m">m</option>
                  <option value="mm">mm</option>
                </select>
                <button type="submit" className="iso-primary-btn" disabled={!p.editAllowed} data-iso-xyz-btn>
                  Route XYZ
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </>
  );
}
