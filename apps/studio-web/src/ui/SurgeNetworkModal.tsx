import type { SurgeNetworkPort, SurgeNetworkResult, SurgeNetworkSpec } from "@g3d/core-contracts";
import { useMemo, useState } from "react";
import {SurgeNetworkEditor,emptySurgeNetwork} from "./SurgeNetworkEditor";
import {initialSurgeAudit} from "./surgeInitialAudit";
import {EngineeringTopology,exportEngineeringJson} from "./EngineeringDraftFields";
import { BendThrustBars, SurgeEnvelopeHistorySvg, VaporCavityAndPumpSvg } from "./SurgeNetworkCharts";

export interface SurgeNetworkModalProps {
  open: boolean;
  surgePort?: SurgeNetworkPort;
  onPushThrustsToPipeStress?: (spec: SurgeNetworkSpec, res: SurgeNetworkResult) => void;
  onClose: () => void;
}

type SurgePresetId = "pump_trip_vessel" | "branched_tee_slam" | "looped_check_slam";

function buildSurgePreset(
  preset: SurgePresetId,
  vesselVolM3: number,
  pumpInertia: number,
  valveCloseS: number,
  enableDvcm: boolean,
  flowM3s: number,
  useSuter4Q: boolean,
  useAirValve: boolean,
  useReliefValve: boolean
): SurgeNetworkSpec {
  if (preset === "pump_trip_vessel") {
    return {
      fluidDensityKgM3: 1000,
      fluidBulkModulusPa: 2.15e9,
      pipeYoungsModulusPa: 200e9,
      vaporPressurePa: 2339,
      initialRefPressurePa: 10e5,
      simulationTimeS: 4.5,
      minReachesShortestPipe: 6,
      enableDvcm,
      nodes: [
        {
          id: "Pump_P101", positionM: [0, 0, 0], kind: "pump_trip",
          pump: {
            suctionPressurePa: 2e5, ratedHeadM: 95, shutoffHeadM: 120,
            ratedFlowM3s: flowM3s, ratedRpm: 1480, inertiaKgM2: pumpInertia, tripTimeS: 0.1, hasCheckValve: !useSuter4Q, useSuter4Quadrant: useSuter4Q,
          },
        },
        {
          id: "Vessel_V1", positionM: [80, 12, 0],
          kind: vesselVolM3 > 0 ? "surge_vessel" : "junction",
          surgeVessel: vesselVolM3 > 0 ? { initialGasVolumeM3: vesselVolM3, polytropicExponent: 1.2, orificeLossCoeff: 22 } : undefined,
        },
        { id: "High_Elbow", positionM: [300, 62, 0], kind: useAirValve ? "air_valve" : "junction", airValve: useAirValve ? { inflowOrificeMm: 80, outflowOrificeMm: 15, cd: 0.65 } : undefined },
        { id: "Tank_T201", positionM: [550, 75, 0], kind: "reservoir", reservoirPressurePa: 1.5e5 },
      ],
      pipes: [
        { id: "Disch_Spool", startNode: 0, endNode: 1, innerDiameterMm: 254, wallThicknessMm: 9.27, lengthOverrideM: Math.hypot(80,12), darcyFriction: 0.016, initialFlowM3s: flowM3s },
        { id: "Rising_Main", startNode: 1, endNode: 2, innerDiameterMm: 254, wallThicknessMm: 9.27, lengthOverrideM: Math.hypot(220,50), darcyFriction: 0.016, initialFlowM3s: flowM3s },
        { id: "Upper_Run", startNode: 2, endNode: 3, innerDiameterMm: 254, wallThicknessMm: 9.27, lengthOverrideM: Math.hypot(250,13), darcyFriction: 0.016, initialFlowM3s: flowM3s },
      ],
    };
  }

  if (preset === "looped_check_slam") {
    return {
      fluidDensityKgM3: 1000,
      fluidBulkModulusPa: 2.15e9,
      pipeYoungsModulusPa: 200e9,
      vaporPressurePa: 2339,
      initialRefPressurePa: 6e5,
      simulationTimeS: 3.0,
      minReachesShortestPipe: 6,
      enableDvcm,
      nodes: [
        { id: "Supply_Res", positionM: [0, 0, 0], kind: "reservoir", reservoirPressurePa: 6e5 },
        { id: "Split_Tee", positionM: [150, 0, 0], kind: "junction" },
        { id: "Merge_Tee", positionM: [350, 0, 0], kind: vesselVolM3 > 0 ? "surge_vessel" : "junction", surgeVessel: vesselVolM3 > 0 ? { initialGasVolumeM3: vesselVolM3, polytropicExponent: 1.2, orificeLossCoeff: 25 } : undefined },
        { id: "ESD_Valve", positionM: [450, 0, 0], kind: "valve", valve: { downstreamPressurePa: 0, closeStartS: 0.05, closeDurationS: valveCloseS, closureExponent: 1.0 } },
      ],
      pipes: [
        { id: "Header_In", startNode: 0, endNode: 1, innerDiameterMm: 300, wallThicknessMm: 10.3, lengthOverrideM: 150, darcyFriction: 0.015, initialFlowM3s: flowM3s },
        { id: "Loop_A_CV", startNode: 1, endNode: 2, innerDiameterMm: 200, wallThicknessMm: 8.2, lengthOverrideM: 200, darcyFriction: 0.016, initialFlowM3s: flowM3s * 0.5, hasCheckValve: true, checkValveSlamVelMs: 0.15 },
        { id: "Loop_B", startNode: 1, endNode: 2, innerDiameterMm: 200, wallThicknessMm: 8.2, lengthOverrideM: 200, darcyFriction: 0.016, initialFlowM3s: flowM3s * 0.5 },
        { id: "Valve_Run", startNode: 2, endNode: 3, innerDiameterMm: 300, wallThicknessMm: 10.3, lengthOverrideM: 100, darcyFriction: 0.015, initialFlowM3s: flowM3s },
      ],
    };
  }

  // branched_tee_slam: 3-way manifold with rapid valve slam on branch A & dead-end pressure doubling on branch B
  return {
    fluidDensityKgM3: 1000,
    fluidBulkModulusPa: 2.15e9,
    pipeYoungsModulusPa: 200e9,
    vaporPressurePa: 2339,
    initialRefPressurePa: 4e5,
    simulationTimeS: 3.0,
    minReachesShortestPipe: 6,
    enableDvcm,
    nodes: [
      { id: "Supply_Tank", positionM: [0, 0, 0], kind: "reservoir", reservoirPressurePa: 4e5 },
      { id: "Header_Tee", positionM: [200, 0, 0], kind: vesselVolM3 > 0 ? "surge_vessel" : useReliefValve ? "relief_valve" : useAirValve ? "air_valve" : "junction", surgeVessel: vesselVolM3 > 0 ? { initialGasVolumeM3: vesselVolM3, polytropicExponent: 1.2, orificeLossCoeff: 25 } : undefined, reliefValve: useReliefValve && vesselVolM3 <= 0 ? { setPressurePa: 11e5, fullOpenPressurePa: 13e5, fullOpenFlowM3s: 0.12 } : undefined, airValve: useAirValve && !useReliefValve && vesselVolM3 <= 0 ? { inflowOrificeMm: 80, outflowOrificeMm: 15, cd: 0.65 } : undefined },
      { id: "Valve_BrA", positionM: [320, 0, 0], kind: "valve", valve: { downstreamPressurePa: 0, closeStartS: 0.05, closeDurationS: valveCloseS, closureExponent: 1.0 } },
      { id: "DeadEnd_BrB", positionM: [200, 0, 120], kind: "dead_end" },
    ],
    pipes: [
      { id: "Main_250", startNode: 0, endNode: 1, innerDiameterMm: 250, wallThicknessMm: 9.5, lengthOverrideM: 200, darcyFriction: 0.016, initialFlowM3s: flowM3s },
      { id: "BranchA_Val", startNode: 1, endNode: 2, innerDiameterMm: 250, wallThicknessMm: 9.5, lengthOverrideM: 120, darcyFriction: 0.016, initialFlowM3s: flowM3s },
      { id: "BranchB_Stub", startNode: 1, endNode: 3, innerDiameterMm: 200, wallThicknessMm: 8.2, lengthOverrideM: 120, darcyFriction: 0.016, initialFlowM3s: 0.0 },
    ],
  };
}

export function SurgeNetworkModal({ open, surgePort, onClose }: SurgeNetworkModalProps) {
  const [preset, setPreset] = useState<SurgePresetId|"custom">("pump_trip_vessel");
  const [customSpec,setCustomSpec]=useState(emptySurgeNetwork);
  const [vesselVolM3, setVesselVolM3] = useState(0.0);
  const [pumpInertia, setPumpInertia] = useState(3.5);
  const [valveCloseS, setValveCloseS] = useState(0.12);
  const [flowM3s, setFlowM3s] = useState(0.12);
  const [enableDvcm, setEnableDvcm] = useState(true);
  const [useSuter4Q, setUseSuter4Q] = useState(false);
  const [useAirValve, setUseAirValve] = useState(false);
  const [useReliefValve, setUseReliefValve] = useState(false);

  const [wasmRes, setWasmRes] = useState<SurgeNetworkResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [errText, setErrText] = useState<string | null>(null);

  const netSpec = useMemo(
    () => preset==="custom"?customSpec:buildSurgePreset(preset, vesselVolM3, pumpInertia, valveCloseS, enableDvcm, flowM3s, useSuter4Q, useAirValve, useReliefValve),
    [preset, customSpec, vesselVolM3, pumpInertia, valveCloseS, enableDvcm, flowM3s, useSuter4Q, useAirValve, useReliefValve]
  );

  const preview=useMemo(()=>{try{return {result:surgePort?.solveSurgeNetworkFastTs(netSpec)??null,error:null};}catch(e){return {result:null,error:String(e)};}},[surgePort,netSpec]);
  const liveRes=preview.result;

  const shown = wasmRes ?? liveRes;
  const initialAudit=shown?initialSurgeAudit(netSpec,shown):null;
  if (!open) return null;

  const handleVerifyWasm = async () => {
    if (!surgePort) return;
    setBusy(true); setErrText(null);
    try { setWasmRes(await surgePort.solveSurgeNetworkWasm(netSpec)); }
    catch (err) { setErrText(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Vertical 1 V1.2 Branched 3D Liquid Surge Network MOC"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
          <div>
            <span className="font-semibold text-white">Vertical 1 (V1.2): Branched 3D Surge Network MOC + DVCM</span>
            <span className="ml-2 rounded bg-sky-950 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
              Surge screening · pressure-traction diagnostics
            </span>
          </div>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700">Close</button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 text-xs md:grid-cols-12 md:overflow-hidden">
          <div className="min-h-0 space-y-2.5 md:col-span-5 md:overflow-y-auto md:pr-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">Surge Network Scenario</div>
            <select aria-label="Surge network preset" disabled={busy} value={preset} onChange={(e) => { setPreset(e.target.value as SurgePresetId|"custom"); setWasmRes(null); }}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs">
              <option value="custom">Custom network from blank</option>
              <option value="pump_trip_vessel">Pump Trip on Rising Main + Gas Surge Vessel</option>
              <option value="branched_tee_slam">Branched 3-Way Tee ESD Valve Slam + Dead-End</option>
              <option value="looped_check_slam">Looped Transfer Header + Check-Valve Slam</option>
            </select>

            {preset==="custom"?<SurgeNetworkEditor spec={customSpec} locked={busy} change={s=>{setCustomSpec(s);setWasmRes(null);setErrText(null);}}/>:<fieldset disabled={busy} className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5"><span className="text-slate-400">Flow Q0 (m³/s)</span>
                <input type="number" step={0.01} value={flowM3s} onChange={(e) => { setFlowM3s(Math.max(0.01, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5"><span className="text-slate-400">Surge Vessel (m³)</span>
                <input type="number" step={0.2} value={vesselVolM3} onChange={(e) => { setVesselVolM3(Math.max(0, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              {preset === "pump_trip_vessel" ? (
                <label className="space-y-0.5"><span className="text-slate-400">Pump Inertia (kg·m²)</span>
                  <input type="number" step={1} value={pumpInertia} onChange={(e) => { setPumpInertia(Math.max(0.2, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              ) : (
                <label className="space-y-0.5"><span className="text-slate-400">Valve Close tc (s)</span>
                  <input type="number" step={0.04} value={valveCloseS} onChange={(e) => { setValveCloseS(Math.max(0.02, Number(e.target.value))); setWasmRes(null); }} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono" /></label>
              )}
            </div>

            <div className="space-y-1">
              <label className="flex items-center gap-2 text-slate-300"><input type="checkbox" checked={useSuter4Q} onChange={(e) => { setUseSuter4Q(e.target.checked); setWasmRes(null); }} />4-Quadrant Suter Pump (Unchecked Runaway)</label>
              <label className="flex items-center gap-2 text-emerald-300"><input type="checkbox" checked={useAirValve} onChange={(e) => { setUseAirValve(e.target.checked); setWasmRes(null); }} />Air Vacuum-Breaker Valve (High-Point Protection)</label>
              <label className="flex items-center gap-2 text-amber-300"><input type="checkbox" checked={useReliefValve} onChange={(e) => { setUseReliefValve(e.target.checked); setWasmRes(null); }} />Surge Relief Valve PRV (Set 11 bar g)</label>
            </div>
            <label className="flex items-center gap-2 text-slate-300">
              <input type="checkbox" checked={enableDvcm} onChange={(e) => { setEnableDvcm(e.target.checked); setWasmRes(null); }} />
              Enable DVCM Discrete Vapor Cavity Model
            </label>

            <div className="rounded border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px] text-slate-400">
              Tip: Increase <strong className="text-sky-300">Surge Vessel</strong> from 0 to 1.2 m³ (or increase Pump Inertia) to watch DVCM column separation vanish and peak surge pressure drop in real time.
            </div>

            </fieldset>}
            <p className="rounded border border-amber-700 p-2 text-amber-200">Gauge pressure at 101325 Pa absolute atmosphere; vapor pressure is absolute. Suter pump, relief, cavity and vessel models are screening only. Automatic structural transfer HELD: pressure traction is not a complete fitting force.</p>
            {wasmRes&&<button type="button" className="w-full rounded bg-teal-700 px-2 py-1.5" onClick={()=>exportEngineeringJson({schema:"surge-signed-history-v1",authority:"pressure-only diagnostic; not structural load transfer",spec:netSpec,result:wasmRes,initialAudit:initialSurgeAudit(netSpec,wasmRes)},"surge-signed-history.json")}>Export native signed surge history</button>}
            {preview.error&&<div role="alert" className="text-amber-200">{preview.error}</div>}
            <button type="button" disabled={busy} onClick={() => void handleVerifyWasm()}
              className="w-full rounded bg-sky-600 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-40">
              {busy ? "Solving Branched MOC in Rust WASM..." : "Verify Full Network in Rust WASM"}
            </button>
            {errText && <div className="rounded border border-rose-800 bg-rose-950/60 p-2 font-mono text-[10px] text-rose-200">{errText}</div>}
          </div>

          <div className="min-h-0 space-y-2.5 md:col-span-7 md:overflow-y-auto md:pr-2">
            <EngineeringTopology nodes={netSpec.nodes.map(n=>({id:n.id,position:n.positionM,kind:n.kind}))} reaches={netSpec.pipes}/>
            {shown && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    Courant-1 Sync MOC ({shown.pipeCount} pipes · dt={(shown.dtS * 1000).toFixed(2)} ms · {shown.totalSteps} steps {wasmRes ? "· Rust WASM" : "· Live"})
                  </span>
                  <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${shown.cavitationOccurred ? "bg-rose-950 text-rose-300" : "bg-emerald-950 text-emerald-300"}`}>
                    {!netSpec.enableDvcm?"DVCM DISABLED":shown.cavitationOccurred ? `DVCM CAVITY (${shown.maxVaporCavityLiters.toFixed(1)} L)` : "NO CAVITY DETECTED IN MODEL"}
                  </span>
                </div>

                <p>Full uniform history: {shown.history.length} samples, actual {shown.history.at(-1)?.timeS.toFixed(4)} s. Max synchronized wave-speed change: {Math.max(...shown.reachEnvelopes.map(r=>Math.abs(r.waveSpeedAdjustmentPct))).toFixed(2)}%.</p>
                {initialAudit&&<p className="text-slate-300">Initial-state diagnostic: junction flow imbalance {initialAudit.maxJunctionFlowImbalanceM3s.toExponential(2)} m3/s; pipe head-loss mismatch {initialAudit.maxPipePressureMismatchPa.toFixed(1)} Pa. A nonzero mismatch is a transient initial-state assumption, not a verified steady solution.</p>}
                <SurgeEnvelopeHistorySvg history={shown.history} vaporGaugePa={netSpec.vaporPressurePa-101325} />
                <VaporCavityAndPumpSvg history={shown.history} />

                <div className="grid grid-cols-3 gap-2 rounded border border-slate-800 bg-slate-950/80 p-2.5 font-mono text-[10px]">
                  <div>Peak Surge: <span className="text-sky-300">{(shown.peakPressurePa / 1e5).toFixed(2)} bar g</span></div>
                  <div>Min Pressure: <span className="text-amber-300">{(shown.minPressurePa / 1e5).toFixed(2)} bar g</span></div>
                  <div>Peak pressure traction: <span className="text-rose-300">{(shown.peakBendThrustN / 1000).toFixed(1)} kN</span></div>
                </div>

                <BendThrustBars nodes={shown.nodeEnvelopes} />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
