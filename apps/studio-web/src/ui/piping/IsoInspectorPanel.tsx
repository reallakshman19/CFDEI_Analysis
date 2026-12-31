import type {
  AsmeFlangeClass,
  FluidPhase,
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingSegmentSpec,
  PipingSupportClass,
  Vec3,
} from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import { useState } from "react";
import type { InlineStationPreset } from "./isoDrawFittingOps";
import type { IsoRouteProcessDefaults } from "./isoDrawActions";
import { IsoSpecDrawer, type IsoPlacementTool } from "./IsoSpecDrawer";
import type { ValveStyle } from "./pipingSpecCatalog";
import { ValidateFixPanel } from "./ValidateFixPanel";

export type IsoInspectorTab = "spec" | "edit" | "process" | "support" | "validate";

interface Props {
  net: PipingNetworkSpec;
  editAllowed: boolean;
  tab: IsoInspectorTab;
  activeTool: IsoPlacementTool;
  selection: PipingPickHit | null;
  activeNode: PipingNodeSpec | undefined;
  selectedSeg: PipingSegmentSpec | undefined;
  selectedSegLenM: number | null;
  defaults: IsoRouteProcessDefaults;
  cascadeDownstream: boolean;
  onSelectTab: (tab: IsoInspectorTab) => void;
  onToggleCascade: () => void;
  onApplySection: (sec: { nps: string; schedule: string; odMm: number; wallMm: number; source: string }) => void;
  onSetRatingAndStyle: (patch: { ratingClass?: AsmeFlangeClass; valveStyle?: ValveStyle }) => void;
  onPlaceOnSegment: (
    kind: "valve" | "flange" | "reducer",
    station: InlineStationPreset,
    opts?: { withFlanges?: boolean; minorNps?: string }
  ) => void;
  onMateFlangeAtValve: (valveId: string, side: "auto" | "upstream" | "downstream") => void;
  onPromoteNode: (nodeId: string, kind: "elbow" | "tee") => void;
  onStretchSpan: (lenM: number) => void;
  onCreateJog: (axis: "X" | "Y" | "Z", offsetM: number) => void;
  onMoveNode: (nodeId: string, pos: Vec3) => void;
  onSetSupportKind: (nodeId: string, kind: "free" | "anchor" | "guide") => void;
  onUpdateProcess: (
    segmentId: string,
    patch: Partial<Pick<PipingSegmentSpec, "fluidPhase" | "fluidDensityKgM3" | "fluidVelocityMs" | "speedOfSoundMs" | "operatingPressurePa" | "supportClass">>
  ) => void;
  onDeleteSelected: () => void;
  onCommitNet: (nextNet: PipingNetworkSpec, label: string) => void;
  onFocusEntity: (kind: "node" | "segment", id: string) => void;
}

export function IsoInspectorPanel(p: Props) {
  const [stretchVal, setStretchVal] = useState("");
  const [jogAxis, setJogAxis] = useState<"X" | "Y" | "Z">("Y");
  const [jogOff, setJogOff] = useState("0.8");
  const [xyzCoord, setXyzCoord] = useState<{ x: string; y: string; z: string }>({ x: "", y: "", z: "" });

  const pieceTag = p.selectedSeg ? p.selectedSeg.label : p.activeNode?.label;
  const issueCount = p.net.nodes.filter(
    (n) => ["elbow", "tee", "valve", "flange", "reducer"].includes(n.kind) && !n.installed
  ).length;

  const curSeg = p.selectedSeg;
  const curNode = p.activeNode;
  const deg = curNode
    ? p.net.segments.filter((s) => s.startNodeId === curNode.id || s.endNodeId === curNode.id).length
    : 0;

  return (
    <aside className="iso-side-col" aria-label="Drawing inspector" data-iso-inspector>
      <div className="iso-drawer-tabs" role="tablist" aria-label="Inspector tabs">
        <button type="button" className={`iso-dtab ${p.tab === "spec" ? "active" : ""}`} onClick={() => p.onSelectTab("spec")}>
          Properties{pieceTag ? ` (${pieceTag})` : ""}
        </button>
        <button type="button" className={`iso-dtab ${p.tab === "edit" ? "active" : ""}`} onClick={() => p.onSelectTab("edit")}>
          Edit
        </button>
        <button type="button" className={`iso-dtab ${p.tab === "process" ? "active" : ""}`} onClick={() => p.onSelectTab("process")}>
          Process
        </button>
        <button type="button" className={`iso-dtab ${p.tab === "support" ? "active" : ""}`} onClick={() => p.onSelectTab("support")}>
          Supports
        </button>
        <button
          type="button"
          className={`iso-dtab ${p.tab === "validate" ? "active" : ""} ${issueCount ? "is-warn" : ""}`}
          onClick={() => p.onSelectTab("validate")}
        >
          Check{issueCount ? ` (${issueCount}!)` : ""}
        </button>
      </div>

      <div className="iso-drawer-host" data-iso-drawer-host>
        {p.tab === "spec" && (
          <IsoSpecDrawer
            net={p.net}
            editAllowed={p.editAllowed}
            activeTool={p.activeTool}
            activeNode={p.activeNode}
            selectedSeg={p.selectedSeg}
            defaults={p.defaults}
            cascadeDownstream={p.cascadeDownstream}
            onToggleCascade={p.onToggleCascade}
            onApplySection={p.onApplySection}
            onSetRatingAndStyle={p.onSetRatingAndStyle}
            onPlaceOnSegment={p.onPlaceOnSegment}
            onMateFlangeAtValve={p.onMateFlangeAtValve}
            onPromoteNode={p.onPromoteNode}
          />
        )}

        {p.tab === "edit" && (
          <div className="iso-sheet" data-iso-edit-drawer>
            <div className="iso-drawer-head">
              <strong>Geometry &amp; Topology</strong>
              <span className="iso-pill">{p.net.nodes.length} nodes · {p.net.segments.length} spans</span>
            </div>

            {curSeg ? (
              <>
                <div className="iso-edit-sec">
                  <div className="iso-edit-title">{curSeg.label} · {p.selectedSegLenM?.toFixed(3)} m</div>
                  <div className="iso-manual-row">
                    <label>
                      Length (m)
                      <input
                        type="number"
                        step="0.05"
                        value={stretchVal || (p.selectedSegLenM?.toFixed(3) ?? "")}
                        onChange={(e) => setStretchVal(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="iso-apply-btn"
                      disabled={!p.editAllowed}
                      onClick={() => {
                        const v = Number(stretchVal || p.selectedSegLenM);
                        if (Number.isFinite(v) && v >= 0.05) { p.onStretchSpan(v); setStretchVal(""); }
                      }}
                    >
                      Resize Span
                    </button>
                  </div>
                </div>

                <div className="iso-edit-sec">
                  <div className="iso-edit-title">5-Leg Expansion Jog / Reroute</div>
                  <div className="iso-form-grid">
                    <label>
                      Axis
                      <select value={jogAxis} onChange={(e) => setJogAxis(e.target.value as "X" | "Y" | "Z")}>
                        <option value="X">X</option>
                        <option value="Y">Y (Up)</option>
                        <option value="Z">Z</option>
                      </select>
                    </label>
                    <label>
                      Offset (m)
                      <input type="number" step="0.1" value={jogOff} onChange={(e) => setJogOff(e.target.value)} />
                    </label>
                  </div>
                  <button
                    type="button"
                    className="iso-apply-btn"
                    disabled={!p.editAllowed}
                    onClick={() => {
                      const o = Number(jogOff);
                      if (Number.isFinite(o) && Math.abs(o) >= 0.1) p.onCreateJog(jogAxis, o);
                    }}
                  >
                    Apply 5-Leg Jog
                  </button>
                </div>
              </>
            ) : (
              <div className="iso-drawer-empty">Choose a pipe span to adjust length or add a 5-leg expansion loop.</div>
            )}

            {curNode && (
              <div className="iso-edit-sec">
                <div className="iso-edit-title">Node {curNode.label} · {deg} link(s)</div>
                <div className="iso-form-grid">
                  {(["x", "y", "z"] as const).map((ax, i) => (
                    <label key={ax}>
                      {ax.toUpperCase()} (m)
                      <input
                        type="number"
                        step="0.05"
                        value={xyzCoord[ax] || curNode.positionM[i]}
                        onChange={(e) => setXyzCoord((c) => ({ ...c, [ax]: e.target.value }))}
                      />
                    </label>
                  ))}
                </div>
                <div className="iso-head-actions">
                  <button
                    type="button"
                    className="iso-apply-btn"
                    disabled={!p.editAllowed}
                    onClick={() => {
                      const nx = Number(xyzCoord.x || curNode.positionM[0]);
                      const ny = Number(xyzCoord.y || curNode.positionM[1]);
                      const nz = Number(xyzCoord.z || curNode.positionM[2]);
                      if ([nx, ny, nz].every(Number.isFinite)) {
                        p.onMoveNode(curNode.id, [nx, ny, nz]);
                        setXyzCoord({ x: "", y: "", z: "" });
                      }
                    }}
                  >
                    Move Coordinates
                  </button>
                  {deg === 2 && (
                    <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(curNode.id, "elbow")}>
                      Fit Elbow
                    </button>
                  )}
                  {deg === 3 && (
                    <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(curNode.id, "tee")}>
                      Fit Tee
                    </button>
                  )}
                </div>
              </div>
            )}

            {p.selection && (
              <button type="button" className="iso-mini-btn iso-danger-btn" disabled={!p.editAllowed} onClick={p.onDeleteSelected}>
                Delete Selected
              </button>
            )}
          </div>
        )}

        {p.tab === "process" && (
          <div className="iso-sheet" data-iso-process-drawer>
            <div className="iso-drawer-head">
              <strong>Process Basis</strong>
              <span className="iso-pill">{curSeg ? curSeg.label : "Select a span"}</span>
            </div>
            {curSeg ? (
              <div className="iso-form-grid">
                <label>
                  Pressure (bar)
                  <input
                    type="number"
                    step="0.5"
                    defaultValue={Number((curSeg.operatingPressurePa / 1e5).toFixed(2))}
                    onBlur={(e) => {
                      const bar = Number(e.target.value);
                      if (Number.isFinite(bar) && bar >= 0) p.onUpdateProcess(curSeg.id, { operatingPressurePa: bar * 1e5 });
                    }}
                  />
                </label>
                <label>
                  Density (kg/m3)
                  <input
                    type="number"
                    step="1"
                    defaultValue={curSeg.fluidDensityKgM3}
                    onBlur={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v > 0) p.onUpdateProcess(curSeg.id, { fluidDensityKgM3: v });
                    }}
                  />
                </label>
                <label>
                  Velocity (m/s)
                  <input
                    type="number"
                    step="0.5"
                    defaultValue={curSeg.fluidVelocityMs}
                    onBlur={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 0) p.onUpdateProcess(curSeg.id, { fluidVelocityMs: v });
                    }}
                  />
                </label>
                <label>
                  Phase
                  <select
                    value={curSeg.fluidPhase}
                    onChange={(e) => p.onUpdateProcess(curSeg.id, { fluidPhase: e.target.value as FluidPhase })}
                  >
                    <option value="gas">Gas</option>
                    <option value="liquid">Liquid</option>
                    <option value="two_phase">Two-Phase</option>
                  </select>
                </label>
                <label>
                  Support Class
                  <select
                    value={curSeg.supportClass}
                    onChange={(e) => p.onUpdateProcess(curSeg.id, { supportClass: e.target.value as PipingSupportClass })}
                  >
                    <option value="stiff">Stiff</option>
                    <option value="medium_stiff">Medium Stiff</option>
                    <option value="medium">Medium</option>
                    <option value="flexible">Flexible</option>
                  </select>
                </label>
              </div>
            ) : (
              <div className="iso-drawer-empty">Click any pipe span to inspect or edit operating pressure, density, velocity, and support stiffness class.</div>
            )}
          </div>
        )}

        {p.tab === "support" && (
          <div className="iso-sheet" data-iso-support-drawer>
            <div className="iso-drawer-head">
              <strong>Supports &amp; Restraints</strong>
              <span className="iso-pill">{curNode ? `${curNode.label} · ${curNode.kind}` : "Select node"}</span>
            </div>
            {curNode ? (
              <div className="iso-support-choices">
                {(["free", "anchor", "guide"] as const).map((sk) => (
                  <button
                    key={sk}
                    type="button"
                    className={`iso-catalog-chip ${curNode.kind === sk ? "is-active" : ""}`}
                    disabled={!p.editAllowed}
                    onClick={() => p.onSetSupportKind(curNode.id, sk)}
                  >
                    <span>{sk === "free" ? "Free (Unrestrained)" : sk === "anchor" ? "Fixed Anchor (All 6 DOF)" : "Lateral Guide Restraint"}</span>
                    <small>{sk === "anchor" ? "Stiff restraint law" : sk === "guide" ? "Guided lateral support" : "No restraint"}</small>
                  </button>
                ))}
              </div>
            ) : (
              <div className="iso-drawer-empty">Choose a node on the isometric canvas to assign or remove structural supports.</div>
            )}
          </div>
        )}

        {p.tab === "validate" && (
          <div className="iso-sheet" data-iso-validate-drawer>
            <ValidateFixPanel net={p.net} commit={p.onCommitNet} focus={p.onFocusEntity} compact />
          </div>
        )}
      </div>
    </aside>
  );
}
