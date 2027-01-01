import {
  ASME_MATERIALS_DB,
  type AsmeFlangeClass,
  type FluidPhase,
  type PipingNetworkSpec,
  type PipingNodeSpec,
  type PipingSegmentSpec,
  type PipingSupportClass,
  type Vec3,
} from "@g3d/core-contracts";
import type { PipingPickHit } from "@g3d/viewport-gpu";
import { useState } from "react";
import { IsoSourceProperties } from "./IsoSourceProperties";
import { ISO_AXIS_META, type IsoSignedAxis } from "./isoDrawCore";
import type { InlineStationPreset } from "./isoDrawFittingOps";
import { inspectNodeTurnGeometry, resolveDefaultReducerNps, type IsoSupportFamily } from "./isoDrawOpsExtra";
import type { IsoActionResult, IsoRouteProcessDefaults } from "./isoDrawActions";
import {
  ASME_PIPE_SCHEDULES_CATALOG,
  checkSpecAdequacy,
  lookupAsmeB1610Valve,
  lookupCatalogFlange,
  lookupPipeCatalogSection,
  matchCatalogNps,
  type ValveStyle,
} from "./pipingSpecCatalog";

export type IsoPlacementTool = "PIPE" | "VALVE" | "FLANGE" | "REDUCER" | "ELBOW" | "TEE" | "SUPPORT";

interface Props {
  net: PipingNetworkSpec;
  editAllowed: boolean;
  activeTool: IsoPlacementTool;
  activeNode: PipingNodeSpec | undefined;
  selectedSeg: PipingSegmentSpec | undefined;
  selectedSegLenM: number | null;
  defaults: IsoRouteProcessDefaults;
  cascadeDownstream: boolean;
  onToggleCascade: () => void;
  onSelect: (hit: PipingPickHit) => void;
  onApplySection: (sec: { nps: string; schedule: string; odMm: number; wallMm: number; source: string }) => void;
  onCascadeLineClass: (patch: Partial<NonNullable<PipingNetworkSpec["lineClass"]>>) => void;
  onSetRatingAndStyle: (patch: { ratingClass?: AsmeFlangeClass; valveStyle?: ValveStyle }) => void;
  onUpdateValve: (nodeId: string, opts: { valveStyle?: ValveStyle; ratingClass?: AsmeFlangeClass; endPrep?: "FLANGED" | "BUTTWELD"; flipFlow?: boolean }) => void;
  onPlaceOnSegment: (kind: "valve" | "flange" | "reducer", station: InlineStationPreset, opts?: { withFlanges?: boolean; minorNps?: string }) => void;
  onMateFlangeAtValve: (valveId: string, side: "auto" | "upstream" | "downstream") => void;
  onPromoteNode: (nodeId: string, kind: "elbow" | "tee" | "free", elbowType?: "LR_1_5D" | "SR_1_0D") => void;
  onBranchTee: (segId: string, station: InlineStationPreset, dir: Vec3, legM: number) => void;
  onAssignSupport: (nodeId: string, family: IsoSupportFamily, gapMm?: number) => void;
  onUpdateProcess: (segId: string, patch: Partial<Pick<PipingSegmentSpec, "fluidPhase" | "fluidDensityKgM3" | "fluidVelocityMs" | "speedOfSoundMs" | "operatingPressurePa" | "supportClass">>) => void;
  onApplyResult?: (res: IsoActionResult | null) => void;
}

const CLASSES: ReadonlyArray<AsmeFlangeClass> = [150, 300, 600, 900];
const VALVE_STYLES: ReadonlyArray<{ id: ValveStyle; label: string }> = [
  { id: "gate", label: "Gate" },
  { id: "globe_control", label: "Control / Globe" },
  { id: "ball", label: "Ball" },
  { id: "check", label: "Check" },
];
const SUPPORT_OPTIONS: ReadonlyArray<{ id: IsoSupportFamily; label: string }> = [
  { id: "ANCHOR", label: "Anchor (6 DOF)" },
  { id: "GUIDE", label: "Lateral Guide" },
  { id: "REST", label: "Vertical Rest" },
  { id: "LINE_STOP", label: "Axial Stop" },
  { id: "SPRING_CAN", label: "Spring Hanger" },
  { id: "FREE", label: "Free (Unrestrained)" },
];

export function IsoPropertyWaterfall(p: Props) {
  const [station, setStation] = useState<InlineStationPreset>("centre");
  const [minorNps, setMinorNps] = useState("6");
  const [manualOd, setManualOd] = useState("");
  const [manualWt, setManualWt] = useState("");
  const [supGap, setSupGap] = useState("0");

  if(!p.editAllowed&&p.net.structuralSource)return <IsoSourceProperties net={p.net} node={p.activeNode} seg={p.selectedSeg} lengthM={p.selectedSegLenM} onSelect={p.onSelect}/>;

  const seg = p.selectedSeg;
  const node = p.activeNode;
  const rating: AsmeFlangeClass = p.defaults.ratingClass ?? p.net.lineClass?.ratingClass ?? 300;
  const vStyle: ValveStyle = p.defaults.valveStyle ?? "globe_control";
  const matchedNps = seg ? matchCatalogNps(seg.outerDiameterMm, seg.npsLabel) : p.defaults.nps;
  const schedRow = ASME_PIPE_SCHEDULES_CATALOG.find((r) => r.nps === matchedNps) ?? ASME_PIPE_SCHEDULES_CATALOG[7];
  const specCheck = seg ? checkSpecAdequacy(seg, p.net.lineClass) : null;
  const isValveNode = Boolean(node && (node.kind === "valve" || node.kind === "psv"));
  const nodeGeom = node ? inspectNodeTurnGeometry(p.net, node.id) : null;
  const showPlacement =
    isValveNode ||
    Boolean(nodeGeom?.isCorner || (nodeGeom?.degree === 3) || node?.kind === "elbow" || node?.kind === "tee") ||
    p.activeTool !== "PIPE";
  const effectiveMinorNps = minorNps === matchedNps ? resolveDefaultReducerNps(seg) : minorNps;
  const valvePreview = lookupAsmeB1610Valve(matchedNps, rating, vStyle);
  const flangePreview = lookupCatalogFlange(matchedNps, rating);

  const curSupFam = (node?.supports?.[0]?.family ?? (node?.kind === "anchor" ? "ANCHOR" : node?.kind === "guide" ? "GUIDE" : "FREE")).toUpperCase() as IsoSupportFamily;
  const prevSeg = node ? p.net.segments.find((s) => s.endNodeId === node.id) : seg ? p.net.segments.find((s) => s.endNodeId === seg.startNodeId) : undefined;
  const nextSeg = node ? p.net.segments.find((s) => s.startNodeId === node.id) : seg ? p.net.segments.find((s) => s.startNodeId === seg.endNodeId) : undefined;

  return (
    <div className="iso-waterfall" data-iso-waterfall>
      {/* Tier 1: Entity Identity & Upstream/Downstream Topology */}
      <section className="iso-wf-tier">
        <div className="iso-wf-head">
          <span className="iso-wf-step">1 · Selection</span>
          <div className="iso-head-actions">
            {prevSeg && <button type="button" className="iso-mini-btn" onClick={() => p.onSelect({ kind: "segment", id: prevSeg.id })}>◀ Prev</button>}
            {nextSeg && <button type="button" className="iso-mini-btn" onClick={() => p.onSelect({ kind: "segment", id: nextSeg.id })}>Next ▶</button>}
          </div>
        </div>
        <div className="iso-wf-identity">
          <strong>{seg ? `${seg.label} (Span)` : node ? `${node.label} (${node.kind.toUpperCase()})` : "No active selection"}</strong>
          <div className="iso-spec-pills">
            {seg && p.selectedSegLenM !== null && <span className="iso-pill">{p.selectedSegLenM.toFixed(3)} m</span>}
            {specCheck && (
              <span className={`iso-pill ${specCheck.ratingOk && specCheck.wallOk ? "is-ok" : "is-err"}`}>
                CL {specCheck.ratingClass}# · {specCheck.wallOk ? "Wall OK" : "Wall Thin"}
              </span>
            )}
            <span className="iso-pill">{seg?.sectionSource?.startsWith("Manual") ? "Override" : "Catalogued"}</span>
          </div>
        </div>
      </section>

      {/* Tier 2: Contextual Component Placement & Valve/Flange Controls */}
      {showPlacement && (
        <details open className="iso-wf-tier iso-wf-accent" data-iso-placement>
          <summary><span className="iso-wf-step">2 · Component Placement</span><small>ASME B16.5 / B16.10</small></summary>
          <div className="iso-spec-pills" role="group" aria-label="ASME Rating Class">
            {CLASSES.map((cls) => (
              <button
                key={cls}
                type="button"
                className={`iso-mini-btn ${rating === cls ? "is-on" : ""}`}
                onClick={() => {
                  p.onSetRatingAndStyle({ ratingClass: cls });
                  if (isValveNode && node) p.onUpdateValve(node.id, { ratingClass: cls });
                }}
              >
                CL {cls}#
              </button>
            ))}
          </div>

          {(p.activeTool === "VALVE" || isValveNode) && (
            <div className="iso-spec-pills" role="group" aria-label="Valve style">
              {VALVE_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`iso-mini-btn ${vStyle === st.id ? "is-on" : ""}`}
                  onClick={() => {
                    p.onSetRatingAndStyle({ valveStyle: st.id });
                    if (isValveNode && node) p.onUpdateValve(node.id, { valveStyle: st.id });
                  }}
                >
                  {st.label}
                </button>
              ))}
            </div>
          )}

          {isValveNode && node && (
            <div className="iso-placement-facts">
              <small>{node.installed?.reference ?? valvePreview.reference} · F2F {node.installed?.sizeMm ?? valvePreview.faceToFaceMm} mm</small>
              <div className="iso-head-actions">
                <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onMateFlangeAtValve(node.id, "upstream")}>+ Inlet Flange</button>
                <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onMateFlangeAtValve(node.id, "downstream")}>+ Outlet Flange</button>
                <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onUpdateValve(node.id, { flipFlow: true })}>Flip Flow</button>
              </div>
            </div>
          )}

          {seg && (
            <div className="iso-placement-facts">
              <div className="iso-spec-pills" role="group" aria-label="Station">
                {(["start", "centre", "end"] as InlineStationPreset[]).map((st) => (
                  <button key={st} type="button" className={`iso-mini-btn ${station === st ? "is-on" : ""}`} onClick={() => setStation(st)}>
                    {st === "start" ? "Start" : st === "centre" ? "Centre" : "End"}
                  </button>
                ))}
              </div>
              {p.activeTool === "VALVE" && (
                <div className="iso-head-actions">
                  <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("valve", station)}>Place Valve</button>
                  <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("valve", station, { withFlanges: true })}>+ Flanged Assembly</button>
                </div>
              )}
              {p.activeTool === "FLANGE" && (
                <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("flange", station)}>Place Flange Pair ({flangePreview.flangeOdMm} mm OD)</button>
              )}
              {p.activeTool === "REDUCER" && (
                <div className="iso-head-actions">
                  <select value={effectiveMinorNps} onChange={(e) => setMinorNps(e.target.value)} aria-label="Reducer outlet size">
                    {ASME_PIPE_SCHEDULES_CATALOG.map((r) => <option key={r.nps} value={r.nps}>{r.nps}"</option>)}
                  </select>
                  <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("reducer", station, { minorNps: effectiveMinorNps })}>Place Reducer</button>
                </div>
              )}
              {p.activeTool === "TEE" && (
                <div className="iso-spec-pills">
                  {(["+X", "-X", "+Y", "-Y", "+Z", "-Z"] as IsoSignedAxis[]).map((ax) => (
                    <button key={ax} type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onBranchTee(seg.id, station, ISO_AXIS_META[ax].dir, 2)}>
                      Tee {ax}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {node && (nodeGeom?.isCorner || node.kind === "elbow" || p.activeTool === "ELBOW") && (
            <div className="iso-head-actions">
              <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(node.id, "elbow", "LR_1_5D")}>Fit 1.5D Elbow</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(node.id, "elbow", "SR_1_0D")}>Fit 1.0D Elbow</button>
              {node.kind === "elbow" && <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(node.id, "free")}>Remove</button>}
            </div>
          )}
          {node && (nodeGeom?.degree === 3 || node.kind === "tee") && (
            <div className="iso-head-actions">
              <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(node.id, "tee")}>Fit ASME B16.9 Tee</button>
              {node.kind === "tee" && <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(node.id, "free")}>Remove</button>}
            </div>
          )}
        </details>
      )}

      {/* Tier 3: Cascading Line Class & ASME B36.10M Sizing */}
      <details open className="iso-wf-tier">
        <summary><span className="iso-wf-step">3 · Line Class &amp; Sizing</span><small>{matchedNps}" Sch {seg?.schedule ?? p.net.lineClass?.schedule ?? "40"}</small></summary>
        <div className="iso-form-grid">
          <label>
            Line Material
            <select
              value={p.net.lineClass?.grade ?? "SA_106_B"}
              onChange={(e) => p.onCascadeLineClass({ grade: e.target.value })}
            >
              {ASME_MATERIALS_DB.map((m) => <option key={m.id} value={m.id}>{m.commonName}</option>)}
            </select>
          </label>
          <label>
            Default Class
            <select
              value={p.net.lineClass?.ratingClass ?? 300}
              onChange={(e) => p.onCascadeLineClass({ ratingClass: Number(e.target.value) as AsmeFlangeClass })}
            >
              {CLASSES.map((c) => <option key={c} value={c}>Class {c}#</option>)}
            </select>
          </label>
          <label>
            Span NPS (B36.10M)
            <select
              aria-label="Span NPS"
              disabled={!p.editAllowed || !seg}
              value={matchedNps}
              onChange={(e) => {
                const row = ASME_PIPE_SCHEDULES_CATALOG.find((r) => r.nps === e.target.value);
                if (!row) return;
                const sch = row.wallsMm[seg?.schedule ?? "40"] ? (seg?.schedule ?? "40") : Object.keys(row.wallsMm)[0];
                const cat = lookupPipeCatalogSection(row.nps, sch);
                if (cat) p.onApplySection({ nps: cat.nps, schedule: cat.schedule, odMm: cat.outerDiameterMm, wallMm: cat.wallThicknessMm, source: cat.sectionSource });
              }}
            >
              {ASME_PIPE_SCHEDULES_CATALOG.map((r) => <option key={r.nps} value={r.nps}>{r.nps}" ({r.odMm} mm)</option>)}
            </select>
          </label>
          <label>
            Schedule
            <select
              aria-label="Span Schedule"
              disabled={!p.editAllowed || !seg}
              value={seg?.schedule ?? "40"}
              onChange={(e) => {
                const wall = schedRow.wallsMm[e.target.value];
                if (wall) p.onApplySection({ nps: schedRow.nps, schedule: e.target.value, odMm: schedRow.odMm, wallMm: wall, source: `ASME B36.10M ${schedRow.nps}" Sch ${e.target.value}` });
              }}
            >
              {Object.entries(schedRow.wallsMm).map(([sk, w]) => <option key={sk} value={sk}>Sch {sk} ({w} mm)</option>)}
            </select>
          </label>
        </div>

        <div className="iso-wf-bar">
          <button type="button" className={`iso-mini-btn ${p.cascadeDownstream ? "is-on" : ""}`} aria-pressed={p.cascadeDownstream} onClick={p.onToggleCascade}>
            {p.cascadeDownstream ? "Cascade Downstream: ON" : "Scope: Selected Only"}
          </button>
          {specCheck && <small className="iso-muted">Allow S: {specCheck.allowableStressMpa} MPa · Req t: {specCheck.requiredWallMm} mm</small>}
        </div>

        {seg && (
          <details className="iso-wf-sub">
            <summary>Manual OD / Wall Override</summary>
            <div className="iso-manual-row">
              <label>OD mm<input type="number" step="0.1" value={manualOd || seg.outerDiameterMm} onChange={(e) => setManualOd(e.target.value)} /></label>
              <label>Wall mm<input type="number" step="0.01" value={manualWt || seg.wallThicknessMm} onChange={(e) => setManualWt(e.target.value)} /></label>
              <button
                type="button"
                className="iso-apply-btn"
                disabled={!p.editAllowed}
                onClick={() => {
                  const odMm = Number(manualOd || seg.outerDiameterMm);
                  const wallMm = Number(manualWt || seg.wallThicknessMm);
                  if (odMm > 2 * wallMm) p.onApplySection({ nps: matchedNps, schedule: seg.schedule, odMm, wallMm, source: "Manual waterfall override" });
                }}
              >
                Apply
              </button>
            </div>
          </details>
        )}
      </details>

      {/* Tier 4: Hardware Dimensions & Citations */}
      {node && (node.installed || node.kind === "elbow" || node.kind === "tee") && (
        <details open className="iso-wf-tier">
          <summary><span className="iso-wf-step">4 · Hardware Dimensions</span><small>{node.kind.toUpperCase()}</small></summary>
          <div className="iso-placement-facts">
            <div>Reference: <strong>{node.installed?.reference ?? "Unassigned marker"}</strong></div>
            {node.installed && <div>Size: {node.installed.sizeMm} mm{node.installed.bodyOdMm ? ` · Body OD ${node.installed.bodyOdMm} mm` : ""}</div>}
            <div className="iso-head-actions">
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(node.id, "elbow")}>Fit 1.5D Elbow</button>
              <button type="button" className="iso-mini-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(node.id, "tee")}>Fit Tee</button>
            </div>
          </div>
        </details>
      )}

      {/* Tier 5: Process & Restraints Cascade */}
      <details open className="iso-wf-tier">
        <summary><span className="iso-wf-step">5 · Process &amp; Restraints</span><small>{curSupFam}</small></summary>
        {seg && (
          <div className="iso-form-grid">
            <label>
              Pressure (bar)
              <input type="number" step="0.5" key={seg.id + "_p"} defaultValue={Number((seg.operatingPressurePa / 1e5).toFixed(2))} onBlur={(e) => { const v = Number(e.target.value); if (v >= 0) p.onUpdateProcess(seg.id, { operatingPressurePa: v * 1e5 }); }} />
            </label>
            <label>
              Velocity (m/s)
              <input type="number" step="0.5" key={seg.id + "_v"} defaultValue={seg.fluidVelocityMs} onBlur={(e) => { const v = Number(e.target.value); if (v >= 0) p.onUpdateProcess(seg.id, { fluidVelocityMs: v }); }} />
            </label>
            <label>
              Phase
              <select value={seg.fluidPhase} onChange={(e) => p.onUpdateProcess(seg.id, { fluidPhase: e.target.value as FluidPhase })}>
                <option value="gas">Gas</option>
                <option value="liquid">Liquid</option>
                <option value="two_phase">Two-Phase</option>
              </select>
            </label>
            <label>
              Support Stiffness
              <select value={seg.supportClass} onChange={(e) => p.onUpdateProcess(seg.id, { supportClass: e.target.value as PipingSupportClass })}>
                <option value="stiff">Stiff</option>
                <option value="medium_stiff">Medium Stiff</option>
                <option value="medium">Medium</option>
                <option value="flexible">Flexible</option>
              </select>
            </label>
          </div>
        )}
        {node && (
          <div className="iso-form-grid">
            <label>
              Node Restraint ({node.label})
              <select
                aria-label="Node support restraint"
                disabled={!p.editAllowed}
                value={curSupFam}
                onChange={(e) => p.onAssignSupport(node.id, e.target.value as IsoSupportFamily, Number(supGap) || 0)}
              >
                {SUPPORT_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </label>
            <label>
              Gap (mm)
              <input type="number" step="0.5" min="0" value={supGap} onChange={(e) => setSupGap(e.target.value)} onBlur={() => curSupFam !== "FREE" && p.onAssignSupport(node.id, curSupFam, Number(supGap) || 0)} />
            </label>
          </div>
        )}
      </details>
    </div>
  );
}
