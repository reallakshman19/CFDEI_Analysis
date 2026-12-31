import type { AsmeFlangeClass, PipingNetworkSpec, PipingNodeSpec, PipingSegmentSpec } from "@g3d/core-contracts";
import { useState } from "react";
import type { InlineStationPreset } from "./isoDrawFittingOps";
import type { IsoRouteProcessDefaults } from "./isoDrawActions";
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
  defaults: IsoRouteProcessDefaults;
  cascadeDownstream: boolean;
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
}

const CLASSES: ReadonlyArray<AsmeFlangeClass> = [150, 300, 600, 900];
const VALVE_STYLES: ReadonlyArray<{ id: ValveStyle; label: string }> = [
  { id: "globe_control", label: "Globe / Control" },
  { id: "gate", label: "Gate" },
  { id: "ball", label: "Ball" },
  { id: "check", label: "Check" },
];

export function IsoSpecDrawer(p: Props) {
  const [station, setStation] = useState<InlineStationPreset>("centre");
  const [minorNps, setMinorNps] = useState("6");
  const [odIn, setOdIn] = useState("");
  const [wallIn, setWallIn] = useState("");
  const [schIn, setSchIn] = useState("");

  const seg = p.selectedSeg;
  const node = p.activeNode;
  const rating: AsmeFlangeClass = p.defaults.ratingClass ?? p.net.lineClass?.ratingClass ?? 300;
  const vStyle: ValveStyle = p.defaults.valveStyle ?? "globe_control";
  const matchedNps = seg ? matchCatalogNps(seg.outerDiameterMm, seg.npsLabel) : p.defaults.nps;
  const schedRow = ASME_PIPE_SCHEDULES_CATALOG.find((r) => r.nps === matchedNps);
  const specCheck = seg ? checkSpecAdequacy(seg, p.net.lineClass) : null;
  const isValveNode = node && (node.kind === "valve" || node.kind === "psv");

  const showValveTool = p.activeTool === "VALVE";
  const showFlangeTool = p.activeTool === "FLANGE";
  const showReducerTool = p.activeTool === "REDUCER";

  const valvePreview = lookupAsmeB1610Valve(matchedNps, rating, vStyle);
  const flangePreview = lookupCatalogFlange(matchedNps, rating);

  return (
    <div className="iso-spec-drawer" data-iso-spec-drawer>
      {/* Contextual Component Placement Preview (matches PipingTools_Analysis isoPlacementControls + isoSpecPickerDrawer) */}
      {(showValveTool || showFlangeTool || showReducerTool || isValveNode) && (
        <div className="iso-placement" data-iso-placement>
          <div className="iso-drawer-head">
            <strong>
              {showFlangeTool || isValveNode
                ? `Flange · Class ${rating}# (${matchedNps}")`
                : showValveTool
                  ? `Valve · ${valvePreview.reference}`
                  : `Reducer · ${matchedNps}" x ${minorNps}"`}
            </strong>
          </div>

          {!showReducerTool && (
            <div className="iso-spec-pills" role="group" aria-label="ASME Rating Class">
              {CLASSES.map((cls) => (
                <button
                  key={cls}
                  type="button"
                  className={`iso-mini-btn ${rating === cls ? "is-on" : ""}`}
                  onClick={() => p.onSetRatingAndStyle({ ratingClass: cls })}
                >
                  CL {cls}#
                </button>
              ))}
            </div>
          )}

          {showValveTool && (
            <div className="iso-spec-pills" role="group" aria-label="Valve Style">
              {VALVE_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`iso-mini-btn ${vStyle === st.id ? "is-on" : ""}`}
                  onClick={() => p.onSetRatingAndStyle({ valveStyle: st.id })}
                >
                  {st.label}
                </button>
              ))}
            </div>
          )}

          {isValveNode && (
            <div className="iso-placement-facts">
              <span>Selected Valve {node.label} ({node.installed?.sizeMm ?? valvePreview.faceToFaceMm} mm F2F)</span>
              <div className="iso-head-actions">
                <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onMateFlangeAtValve(node.id, "upstream")}>
                  + Inlet Flange
                </button>
                <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onMateFlangeAtValve(node.id, "downstream")}>
                  + Outlet Flange
                </button>
              </div>
            </div>
          )}

          {seg && (
            <>
              <div className="iso-spec-pills" role="group" aria-label="Inline station">
                {(["start", "centre", "end"] as InlineStationPreset[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`iso-mini-btn ${station === st ? "is-on" : ""}`}
                    onClick={() => setStation(st)}
                  >
                    {st === "start" ? "Start" : st === "centre" ? "Centre" : "End"}
                  </button>
                ))}
              </div>

              {showValveTool && (
                <div className="iso-placement-facts">
                  <small>F2F {valvePreview.faceToFaceMm} mm · Body OD {valvePreview.bodyOdMm} mm · Est {valvePreview.estMassKg} kg</small>
                  <div className="iso-head-actions">
                    <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("valve", station)}>
                      Place Valve ({station})
                    </button>
                    <button
                      type="button"
                      className="iso-apply-btn"
                      disabled={!p.editAllowed}
                      title="Inserts Valve with upstream & downstream ASME B16.5 flanges"
                      onClick={() => p.onPlaceOnSegment("valve", station, { withFlanges: true })}
                    >
                      + Flanged Assembly
                    </button>
                  </div>
                </div>
              )}

              {showFlangeTool && (
                <div className="iso-placement-facts">
                  <small>ASME B16.5 O={flangePreview.flangeOdMm} mm · thk={flangePreview.flangeThicknessMm} mm · {flangePreview.numBolts} bolts</small>
                  <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("flange", station)}>
                    Place Flange Pair ({station})
                  </button>
                </div>
              )}

              {showReducerTool && (
                <div className="iso-placement-facts">
                  <label>
                    Outlet NPS
                    <select value={minorNps} onChange={(e) => setMinorNps(e.target.value)}>
                      {ASME_PIPE_SCHEDULES_CATALOG.map((r) => (
                        <option key={r.nps} value={r.nps}>{r.nps}" ({r.odMm} mm)</option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPlaceOnSegment("reducer", station, { minorNps })}>
                    Place Reducer ({station})
                  </button>
                </div>
              )}
            </>
          )}

          {!seg && !isValveNode && (
            <p className="iso-muted">Click any pipe span to place at Start / Centre / End, or click a Valve port to mate a flange.</p>
          )}
        </div>
      )}

      {/* Selected Span / Node Identity & ASME B36.10M Catalog Rows */}
      <div className="iso-drawer-head">
        <div>
          <strong>{seg ? `${seg.label} · PIPE` : node ? `${node.label} · ${node.kind.toUpperCase()}` : "PipeSpec Catalogue"}</strong>
          {seg && <span className="iso-pill">{seg.outerDiameterMm} x {seg.wallThicknessMm} mm (Sch {seg.schedule})</span>}
          {specCheck && (
            <span className={`iso-pill ${specCheck.ratingOk && specCheck.wallOk ? "is-ok" : "is-err"}`}>
              CL {specCheck.ratingClass}# · {specCheck.wallOk ? "Wall OK" : "Wall Thin"}
            </span>
          )}
        </div>
        {seg && (
          <button
            type="button"
            className={`iso-mini-btn ${p.cascadeDownstream ? "is-on" : ""}`}
            aria-pressed={p.cascadeDownstream}
            onClick={p.onToggleCascade}
          >
            {p.cascadeDownstream ? "Cascade On*" : "Selected Only"}
          </button>
        )}
      </div>

      {seg && (
        <div className="iso-manual-row">
          <label>
            OD (mm)
            <input type="number" step="0.1" value={odIn || seg.outerDiameterMm} onChange={(e) => setOdIn(e.target.value)} />
          </label>
          <label>
            Wall (mm)
            <input type="number" step="0.01" value={wallIn || seg.wallThicknessMm} onChange={(e) => setWallIn(e.target.value)} />
          </label>
          <label>
            Sch
            <input type="text" value={schIn || seg.schedule} onChange={(e) => setSchIn(e.target.value)} />
          </label>
          <button
            type="button"
            className="iso-apply-btn"
            disabled={!p.editAllowed}
            onClick={() => {
              const odMm = Number(odIn || seg.outerDiameterMm);
              const wallMm = Number(wallIn || seg.wallThicknessMm);
              const schedule = (schIn || seg.schedule).trim() || "40";
              if (odMm > 2 * wallMm) {
                p.onApplySection({ nps: matchCatalogNps(odMm, seg.npsLabel), schedule, odMm, wallMm, source: "Manual section override" });
              }
            }}
          >
            Set
          </button>
        </div>
      )}

      <div className="iso-catalog-picker" aria-label="ASME B36.10M PipeSpec">
        <div className="iso-match-count">ASME B36.10M · {matchedNps}" Schedules &amp; Sizes</div>
        <div className="iso-spec-rows">
          {Object.entries(schedRow?.wallsMm ?? {}).map(([schKey, wall]) => {
            const active = seg?.schedule === schKey && Math.abs((seg?.outerDiameterMm ?? 0) - (schedRow?.odMm ?? 0)) < 0.2;
            return (
              <button
                key={schKey}
                type="button"
                className={`iso-catalog-chip ${active ? "is-active" : ""}`}
                disabled={!p.editAllowed || !seg}
                onClick={() =>
                  schedRow &&
                  p.onApplySection({
                    nps: schedRow.nps,
                    schedule: schKey,
                    odMm: schedRow.odMm,
                    wallMm: wall,
                    source: `ASME B36.10M ${schedRow.nps}" Sch ${schKey}`,
                  })
                }
              >
                <span>{matchedNps}" Sch {schKey}</span>
                <small>{schedRow?.odMm} x {wall} mm</small>
              </button>
            );
          })}
          {ASME_PIPE_SCHEDULES_CATALOG.map((row) => {
            const cat = lookupPipeCatalogSection(row.nps, p.defaults.schedule) ?? lookupPipeCatalogSection(row.nps, Object.keys(row.wallsMm)[0]);
            if (!cat) return null;
            const active = matchedNps === row.nps;
            return (
              <button
                key={row.nps}
                type="button"
                className={`iso-catalog-chip ${active ? "is-active" : ""}`}
                disabled={!p.editAllowed || !seg}
                onClick={() =>
                  p.onApplySection({
                    nps: cat.nps,
                    schedule: cat.schedule,
                    odMm: cat.outerDiameterMm,
                    wallMm: cat.wallThicknessMm,
                    source: cat.sectionSource,
                  })
                }
              >
                <span>NPS {cat.nps}" · Sch {cat.schedule}</span>
                <small>OD {cat.outerDiameterMm} x t {cat.wallThicknessMm} mm</small>
              </button>
            );
          })}
        </div>
      </div>

      {node && (p.activeTool === "ELBOW" || p.activeTool === "TEE") && (
        <div className="iso-edit-sec">
          <div className="iso-drawer-head"><strong>Junction Fitting @ {node.label}</strong></div>
          <div className="iso-head-actions">
            <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(node.id, "elbow")}>
              Fit 1.5D Elbow
            </button>
            <button type="button" className="iso-apply-btn" disabled={!p.editAllowed} onClick={() => p.onPromoteNode(node.id, "tee")}>
              Fit ASME B16.9 Tee
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
