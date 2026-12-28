import {
  SBC_BRANCH_LENGTH_SCORES,
  SBC_FITTING_SCORES,
  SBC_LOCATION_SCORES,
  SBC_MIN_DIA_SCORES,
  SBC_PARENT_SCHEDULE_SCORES,
  SBC_VALVE_COUNT_SCORES,
  type PipingNodeSpec,
  type PipingSegmentSpec,
  type PipingSupportRecordSpec,
} from "@g3d/core-contracts";
import { CommittedNumInput } from "./CommittedNumInput";

const SUPPORT_FAMILIES = [
  "ANCHOR",
  "REST",
  "HOLDDOWN",
  "GUIDE",
  "LINE_STOP",
  "LIMIT_STOP",
  "SPRING_CAN",
  "SPRING_HANGER",
] as const;

const VALVE_SUBTYPES = ["GATE", "GLOBE", "BALL", "PLUG", "CHECK", "BUTTERFLY", "CONTROL", "PSV"] as const;
const FLANGE_SUBTYPES = ["WN", "SO", "PAIR", "BLIND"] as const;

export interface PipingNodeAttachmentsProps {
  node: PipingNodeSpec;
  incidentSegments: PipingSegmentSpec[];
  onUpdateNode: (next: PipingNodeSpec) => void;
}

export function PipingNodeAttachments({ node, incidentSegments, onUpdateNode }: PipingNodeAttachmentsProps) {
  const showSupportBox = node.kind === "anchor" || node.kind === "guide" || (node.supports && node.supports.length > 0);
  const primarySupport: PipingSupportRecordSpec | null = showSupportBox
    ? node.supports?.[0] ?? {
        id: `${node.id}_sup`,
        family: node.kind === "anchor" ? "ANCHOR" : "GUIDE",
      }
    : null;
  const showValveOrFlange = node.kind === "valve" || node.kind === "psv" || node.kind === "flange";

  const hostSelector = (curHostId: string | undefined, onChangeId: (id: string | undefined) => void) => {
    if (incidentSegments.length <= 1) return null;
    return (
      <label className="col-span-2 flex items-center justify-between gap-2 text-[10px]">
        <span className="text-slate-400">Host Segment</span>
        <select value={curHostId ?? ""} onChange={(e) => onChangeId(e.target.value || undefined)}
          className="flex-1 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px]">
          <option value="">Auto (Largest OD)</option>
          {incidentSegments.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
    );
  };

  return (
    <>
      {primarySupport && (
        <div className="grid grid-cols-2 gap-1.5 rounded border border-slate-800 bg-slate-950/70 p-2 text-[10px]">
          <label>Support Symbol
            <select
              value={primarySupport.family}
              onChange={(e) => {
                const fam = e.target.value;
                const rest = (node.supports ?? []).slice(1);
                const nextSup: PipingSupportRecordSpec = { ...primarySupport, family: fam };
                onUpdateNode({ ...node, kind: fam === "ANCHOR" ? "anchor" : "guide", supports: [nextSup, ...rest] });
              }}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono"
            >
              {SUPPORT_FAMILIES.map((f) => <option key={f} value={f}>{f}</option>)}
              {!SUPPORT_FAMILIES.includes(primarySupport.family as typeof SUPPORT_FAMILIES[number]) && (
                <option value={primarySupport.family}>{primarySupport.family}</option>
              )}
            </select>
          </label>
          <label>Gap (mm)
            <CommittedNumInput
              syncKey={`${node.id}:sgap`}
              value={primarySupport.gapMm ?? 0}
              min={0}
              onCommit={(v) => {
                const rest = (node.supports ?? []).slice(1);
                const nextSup: PipingSupportRecordSpec = { ...primarySupport, gapMm: v > 0 ? v : undefined };
                onUpdateNode({ ...node, supports: [nextSup, ...rest] });
              }}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono"
            />
          </label>
          {(node.supports?.length ?? 0) > 1 && (
            <div className="col-span-2 font-mono text-[9px] text-cyan-300">
              Multi-restraint: {node.supports!.map((s) => `${s.family}${s.gapMm ? `(${s.gapMm}mm)` : ""}`).join(" + ")}
            </div>
          )}
        </div>
      )}

      {showValveOrFlange && (
        <div className="grid grid-cols-2 gap-1.5 rounded border border-slate-800 bg-slate-950/70 p-2 text-[10px]">
          <label className="col-span-2">{node.kind === "flange" ? "Flange Graphic Style" : "Valve Graphic Subtype"}
            <select
              value={node.componentGraphic?.subtype ?? (node.kind === "flange" ? "PAIR" : node.kind === "psv" ? "PSV" : "GATE")}
              onChange={(e) => onUpdateNode({ ...node, componentGraphic: { ...node.componentGraphic, subtype: e.target.value } })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono"
            >
              {(node.kind === "flange" ? FLANGE_SUBTYPES : VALVE_SUBTYPES).map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {node.acousticSource && (
        <div className="grid grid-cols-2 gap-1.5 rounded border border-slate-800 bg-slate-950/70 p-2 text-[10px]">
          {hostSelector(node.acousticSource.hostSegmentId, (id) =>
            onUpdateNode({ ...node, acousticSource: { ...node.acousticSource!, hostSegmentId: id } })
          )}
          <label>P1 (bar) <CommittedNumInput syncKey={`${node.id}:p1`} value={Number((node.acousticSource.p1Pa / 1e5).toFixed(4))} min={0.01} onCommit={(v) => onUpdateNode({ ...node, acousticSource: { ...node.acousticSource!, p1Pa: v * 1e5 } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>P2 (bar) <CommittedNumInput syncKey={`${node.id}:p2`} value={Number((node.acousticSource.p2Pa / 1e5).toFixed(4))} min={0.01} onCommit={(v) => onUpdateNode({ ...node, acousticSource: { ...node.acousticSource!, p2Pa: v * 1e5 } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>Flow (kg/s) <CommittedNumInput syncKey={`${node.id}:mf`} value={node.acousticSource.massFlowKgS} min={0} onCommit={(v) => onUpdateNode({ ...node, acousticSource: { ...node.acousticSource!, massFlowKgS: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>Temp (K) <CommittedNumInput syncKey={`${node.id}:tk`} value={node.acousticSource.tempK} min={50} onCommit={(v) => onUpdateNode({ ...node, acousticSource: { ...node.acousticSource!, tempK: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>MW (kg/kmol) <CommittedNumInput syncKey={`${node.id}:mw`} value={node.acousticSource.molecularWeight} min={2} onCommit={(v) => onUpdateNode({ ...node, acousticSource: { ...node.acousticSource!, molecularWeight: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>Trim LNT (dB) <CommittedNumInput syncKey={`${node.id}:lnt`} value={node.acousticSource.lowNoiseTrimDb ?? 0} min={0} onCommit={(v) => onUpdateNode({ ...node, acousticSource: { ...node.acousticSource!, lowNoiseTrimDb: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>Valve FL <CommittedNumInput syncKey={`${node.id}:fl`} value={node.acousticSource.flFactor ?? 0.72} min={0.2} onCommit={(v) => onUpdateNode({ ...node, acousticSource: { ...node.acousticSource!, flFactor: Math.min(0.98, v) } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>Vapor Pv (bar) <CommittedNumInput syncKey={`${node.id}:pv`} value={Number(((node.acousticSource.vaporPressurePa ?? 25000) / 1e5).toFixed(4))} min={0} onCommit={(v) => onUpdateNode({ ...node, acousticSource: { ...node.acousticSource!, vaporPressurePa: v * 1e5 } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
        </div>
      )}

      {node.sbc && (
        <div className="grid grid-cols-2 gap-1.5 rounded border border-slate-800 bg-slate-950/70 p-2 text-[10px]">
          {hostSelector(node.sbc.hostSegmentId, (id) =>
            onUpdateNode({ ...node, sbc: { ...node.sbc!, hostSegmentId: id } })
          )}
          <label className="col-span-2 flex items-center justify-between gap-2 text-[10px]">
            <span className="text-slate-400">SBC Screening Mode</span>
            <select value={node.sbc.mode ?? "cantilever"} onChange={(e) => {
              const mode = e.target.value as "cantilever" | "ei_matrix";
              onUpdateNode({
                ...node,
                sbc: {
                  ...node.sbc!,
                  mode,
                  fittingType: node.sbc!.fittingType ?? "Weldolet",
                  branchLengthBand: node.sbc!.branchLengthBand ?? "400 to < 600 mm",
                  valveCount: node.sbc!.valveCount ?? "1",
                  parentScheduleSbc: node.sbc!.parentScheduleSbc ?? "80",
                  sbcNominalDia: node.sbc!.sbcNominalDia ?? "1.0 in (DN 25)",
                  locationOnParent: node.sbc!.locationOnParent ?? "Mid Span",
                  mainLofOverride: node.sbc!.mainLofOverride ?? 1.0,
                },
              });
            }} className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono">
              <option value="cantilever">Cantilever Beam</option>
              <option value="ei_matrix">EI Type-1 Matrix</option>
            </select>
          </label>
          {node.sbc.mode === "ei_matrix" ? (
            <>
              <label>Fitting <select value={node.sbc.fittingType ?? "Weldolet"} onChange={(e) => onUpdateNode({ ...node, sbc: { ...node.sbc!, fittingType: e.target.value } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5">
                {Object.keys(SBC_FITTING_SCORES).map((k) => <option key={k} value={k}>{k}</option>)}
              </select></label>
              <label>Branch Len <select value={node.sbc.branchLengthBand ?? "400 to < 600 mm"} onChange={(e) => onUpdateNode({ ...node, sbc: { ...node.sbc!, branchLengthBand: e.target.value } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5">
                {Object.keys(SBC_BRANCH_LENGTH_SCORES).map((k) => <option key={k} value={k}>{k}</option>)}
              </select></label>
              <label>Valves <select value={node.sbc.valveCount ?? "1"} onChange={(e) => onUpdateNode({ ...node, sbc: { ...node.sbc!, valveCount: e.target.value } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5">
                {Object.keys(SBC_VALVE_COUNT_SCORES).map((k) => <option key={k} value={k}>{k}</option>)}
              </select></label>
              <label>Parent Sch <select value={node.sbc.parentScheduleSbc ?? "80"} onChange={(e) => onUpdateNode({ ...node, sbc: { ...node.sbc!, parentScheduleSbc: e.target.value } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5">
                {Object.keys(SBC_PARENT_SCHEDULE_SCORES).map((k) => <option key={k} value={k}>{k}</option>)}
              </select></label>
              <label>Nominal Dia <select value={node.sbc.sbcNominalDia ?? "1.0 in (DN 25)"} onChange={(e) => onUpdateNode({ ...node, sbc: { ...node.sbc!, sbcNominalDia: e.target.value } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5">
                {Object.keys(SBC_MIN_DIA_SCORES).map((k) => <option key={k} value={k}>{k}</option>)}
              </select></label>
              <label>Location <select value={node.sbc.locationOnParent ?? "Mid Span"} onChange={(e) => onUpdateNode({ ...node, sbc: { ...node.sbc!, locationOnParent: e.target.value } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5">
                {Object.keys(SBC_LOCATION_SCORES).map((k) => <option key={k} value={k}>{k}</option>)}
              </select></label>
              <label className="col-span-2">Main Line LOF Override <CommittedNumInput syncKey={`${node.id}:mlof`} value={node.sbc.mainLofOverride ?? 1.0} min={0.01} onCommit={(v) => onUpdateNode({ ...node, sbc: { ...node.sbc!, mainLofOverride: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
            </>
          ) : (
            <>
              <label className="col-span-2 flex items-center gap-2 text-[11px]"><input type="checkbox" checked={node.sbc.bracedTwoPlanes} onChange={(e) => onUpdateNode({ ...node, sbc: { ...node.sbc!, bracedTwoPlanes: e.target.checked } })} /> 2-Plane Diagonal SBC Brace</label>
              <label>Overhang (m) <CommittedNumInput syncKey={`${node.id}:oh`} value={node.sbc.overhangLengthM} min={0.05} onCommit={(v) => onUpdateNode({ ...node, sbc: { ...node.sbc!, overhangLengthM: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
              <label>Tip Mass (kg) <CommittedNumInput syncKey={`${node.id}:tm`} value={node.sbc.cantileverMassKg} min={0.1} onCommit={(v) => onUpdateNode({ ...node, sbc: { ...node.sbc!, cantileverMassKg: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
              <label>Branch OD (mm) <CommittedNumInput syncKey={`${node.id}:bod`} value={node.sbc.branchOdMm} min={10} onCommit={(v) => onUpdateNode({ ...node, sbc: { ...node.sbc!, branchOdMm: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
              <label>Branch t (mm) <CommittedNumInput syncKey={`${node.id}:bt`} value={node.sbc.branchWallMm} min={1} onCommit={(v) => onUpdateNode({ ...node, sbc: { ...node.sbc!, branchWallMm: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
            </>
          )}
        </div>
      )}

      {node.deadLeg && (
        <div className="grid grid-cols-2 gap-1.5 rounded border border-slate-800 bg-slate-950/70 p-2 text-[10px]">
          {hostSelector(node.deadLeg.hostSegmentId, (id) =>
            onUpdateNode({ ...node, deadLeg: { ...node.deadLeg!, hostSegmentId: id } })
          )}
          <label>Dead-Leg L (m) <CommittedNumInput syncKey={`${node.id}:dll`} value={node.deadLeg.lengthM} min={0.05} onCommit={(v) => onUpdateNode({ ...node, deadLeg: { ...node.deadLeg!, lengthM: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>Branch ID d (mm) <CommittedNumInput syncKey={`${node.id}:dld`} value={node.deadLeg.branchIdMm} min={10} onCommit={(v) => onUpdateNode({ ...node, deadLeg: { ...node.deadLeg!, branchIdMm: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label className="col-span-2 flex items-center gap-2 text-[11px]"><input type="checkbox" checked={Boolean(node.deadLeg.chamferedEntrance)} onChange={(e) => onUpdateNode({ ...node, deadLeg: { ...node.deadLeg!, chamferedEntrance: e.target.checked } })} /> Chamfered Tee Entrance</label>
        </div>
      )}

      {node.thermowell && (
        <div className="grid grid-cols-2 gap-1.5 rounded border border-slate-800 bg-slate-950/70 p-2 text-[10px]">
          {hostSelector(node.thermowell.hostSegmentId, (id) =>
            onUpdateNode({ ...node, thermowell: { ...node.thermowell!, hostSegmentId: id } })
          )}
          <label>TW Shape <select value={node.thermowell.shape} onChange={(e) => onUpdateNode({ ...node, thermowell: { ...node.thermowell!, shape: e.target.value as "straight" | "tapered" | "stepped" } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5">
            <option value="tapered">Tapered</option><option value="straight">Straight</option><option value="stepped">Stepped</option>
          </select></label>
          <label>Length L (mm) <CommittedNumInput syncKey={`${node.id}:twl`} value={node.thermowell.lengthMm} min={20} onCommit={(v) => onUpdateNode({ ...node, thermowell: { ...node.thermowell!, lengthMm: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>Root A (mm) <CommittedNumInput syncKey={`${node.id}:twa`} value={node.thermowell.rootOdMm} min={8} onCommit={(v) => onUpdateNode({ ...node, thermowell: { ...node.thermowell!, rootOdMm: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>Tip B (mm) <CommittedNumInput syncKey={`${node.id}:twb`} value={node.thermowell.tipOdMm} min={6} onCommit={(v) => onUpdateNode({ ...node, thermowell: { ...node.thermowell!, tipOdMm: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>Bore d (mm) <CommittedNumInput syncKey={`${node.id}:twd`} value={node.thermowell.boreMm} min={2} onCommit={(v) => onUpdateNode({ ...node, thermowell: { ...node.thermowell!, boreMm: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
          <label>TW Vel (m/s) <CommittedNumInput syncKey={`${node.id}:twv`} value={node.thermowell.designVelocityMs ?? 7.26} min={0} onCommit={(v) => onUpdateNode({ ...node, thermowell: { ...node.thermowell!, designVelocityMs: v } })} className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono" /></label>
        </div>
      )}
    </>
  );
}
