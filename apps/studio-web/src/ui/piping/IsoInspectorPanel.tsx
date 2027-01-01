import type {
  AsmeFlangeClass,
  PipingNetworkSpec,
  PipingNodeSpec,
  PipingSegmentSpec,
  Vec3,
} from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import { useEffect, useState } from "react";
import type { InlineStationPreset } from "./isoDrawFittingOps";
import type {RestraintPatch} from "./isoRestraintEdit";
import type { IsoSupportFamily } from "./isoDrawOpsExtra";
import type { IsoRouteProcessDefaults } from "./isoDrawActions";
import { IsoPropertyWaterfall, type IsoPlacementTool } from "./IsoPropertyWaterfall";
import type { ValveStyle } from "./pipingSpecCatalog";
import { ValidateFixPanel } from "./ValidateFixPanel";

export type IsoInspectorTab = "spec" | "edit" | "validate";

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
  onSelect: (hit: PipingPickHit) => void;
  onToggleCascade: () => void;
  onApplySection: (sec: { nps: string; schedule: string; odMm: number; wallMm: number; source: string }) => void;
  onCascadeLineClass: (patch: Partial<NonNullable<PipingNetworkSpec["lineClass"]>>) => void;
  onSetRatingAndStyle: (patch: { ratingClass?: AsmeFlangeClass; valveStyle?: ValveStyle }) => void;
  onUpdateValve: (nodeId: string, opts: { valveStyle?: ValveStyle; ratingClass?: AsmeFlangeClass; endPrep?: "FLANGED" | "BUTTWELD"; flipFlow?: boolean }) => void;
  onPlaceOnSegment: (kind: "valve" | "flange" | "reducer", station: InlineStationPreset, opts?: { withFlanges?: boolean; minorNps?: string }) => void;
  onMateFlangeAtValve: (valveId: string, side: "auto" | "upstream" | "downstream") => void;
  onPromoteNode: (nodeId: string, kind: "elbow" | "tee" | "free", elbowType?: "LR_1_5D" | "SR_1_0D") => void;
  onBranchTee: (segId: string, station: InlineStationPreset, dir: Vec3, legM: number) => void;
  onEditRestraint: (nodeId:string,id:string,patch:RestraintPatch)=>void;
  onAssignSupport: (nodeId: string, family: IsoSupportFamily, gapMm?: number) => void;
  onStretchSpan: (lenM: number) => void;
  onCreateJog: (axis: "X" | "Y" | "Z", offsetM: number) => void;
  onMoveNode: (nodeId: string, pos: Vec3) => void;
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

  const issueCount = p.net.nodes.filter(
    (n) => ["elbow", "tee", "valve", "flange", "reducer"].includes(n.kind) && !n.installed
  ).length;
  const curSeg = p.selectedSeg;
  const curNode = p.activeNode;
  useEffect(() => setStretchVal(""), [curSeg?.id, p.selectedSegLenM]);
  useEffect(() => setXyzCoord({x:"",y:"",z:""}), [curNode?.id, curNode?.positionM.join(",")]);
  const deg = curNode
    ? p.net.segments.filter((s) => s.startNodeId === curNode.id || s.endNodeId === curNode.id).length
    : 0;

  return (
    <aside className="iso-side-col" aria-label="Waterfall inspector" data-iso-inspector>
      <div className="iso-drawer-tabs" role="tablist" aria-label="Inspector tabs">
        <button type="button" className={`iso-dtab ${p.tab === "spec" ? "active" : ""}`} onClick={() => p.onSelectTab("spec")}>
          Waterfall Props
        </button>
        <button type="button" className={`iso-dtab ${p.tab === "edit" ? "active" : ""}`} onClick={() => p.onSelectTab("edit")}>
          Geometry / Jog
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
          <IsoPropertyWaterfall
            net={p.net}
            editAllowed={p.editAllowed}
            activeTool={p.activeTool}
            activeNode={p.activeNode}
            selectedSeg={p.selectedSeg}
            selectedSegLenM={p.selectedSegLenM}
            defaults={p.defaults}
            cascadeDownstream={p.cascadeDownstream}
            onToggleCascade={p.onToggleCascade}
            onSelect={p.onSelect}
            onApplySection={p.onApplySection}
            onCascadeLineClass={p.onCascadeLineClass}
            onSetRatingAndStyle={p.onSetRatingAndStyle}
            onUpdateValve={p.onUpdateValve}
            onPlaceOnSegment={p.onPlaceOnSegment}
            onMateFlangeAtValve={p.onMateFlangeAtValve}
            onPromoteNode={p.onPromoteNode}
            onBranchTee={p.onBranchTee}
            onAssignSupport={p.onAssignSupport}
            onEditRestraint={p.onEditRestraint}
            onUpdateProcess={p.onUpdateProcess}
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
                      <input type="number" step="0.05" value={stretchVal || (p.selectedSegLenM?.toFixed(3) ?? "")} onChange={(e) => setStretchVal(e.target.value)} />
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
                      Stretch
                    </button>
                  </div>
                </div>

                <div className="iso-edit-sec">
                  <div className="iso-edit-title">5-Leg Expansion Jog</div>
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
              <div className="iso-drawer-empty">Pick a pipe span to stretch length or insert a 5-leg expansion loop.</div>
            )}

            {curNode && (
              <div className="iso-edit-sec">
                <div className="iso-edit-title">Node {curNode.label} · {deg} link(s)</div>
                <div className="iso-form-grid">
                  {(["x", "y", "z"] as const).map((ax, i) => (
                    <label key={ax}>
                      {ax.toUpperCase()} (m)
                      <input type="number" step="0.05" value={xyzCoord[ax] || curNode.positionM[i]} onChange={(e) => setXyzCoord((c) => ({ ...c, [ax]: e.target.value }))} />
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
                  {deg === 2 && <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(curNode.id, "elbow")}>Fit Elbow</button>}
                  {deg === 3 && <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(curNode.id, "tee")}>Fit Tee</button>}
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

        {p.tab === "validate" && (
          <div className="iso-sheet" data-iso-validate-drawer>
            <ValidateFixPanel net={p.net} commit={p.onCommitNet} focus={p.onFocusEntity} compact />
          </div>
        )}
      </div>
    </aside>
  );
}
