import type { BooleanKind, DisplayUnit, FeaAnalysisType } from "@g3d/core-contracts";
import { DEMO_PRESET_META, type DemoPresetId } from "./demoModels";

export type PrimitiveCreateKind = "box" | "cylinder" | "sphere" | "cone" | "torus";
export type ModifierCreateKind = "fillet" | "chamfer" | "shell" | "mirror" | "linearPattern";
export type StudioWorkspaceMode = "model" | "simulate" | "piping" | "empirical";

export interface StudioRibbonProps {
  appName: string;
  onStudioPiping?: () => void;
  workspace: StudioWorkspaceMode;
  displayUnit: DisplayUnit;
  dirty: boolean;
  canBoolean: boolean;
  hasSelection: boolean;
  analysisType: FeaAnalysisType;
  simRunning: boolean;
  hasMesh: boolean;
  meshCached?: boolean;
  diagnosticsOpen: boolean;
  onSwitchWorkspace: (next: StudioWorkspaceMode) => void;
  onChangeUnit: (unit: DisplayUnit) => void;
  onCreatePrimitive: (kind: PrimitiveCreateKind) => void;
  onCreateBoolean: (op: BooleanKind) => void;
  onAddModifier: (kind: ModifierCreateKind) => void;
  onLoadDemo: (id: DemoPresetId) => void;
  onOpenSketcher?: () => void;
  onOpenSbcAnalyzer?: () => void;
  onOpenFluidDynamics?: () => void;
  onOpenShellPsd?: () => void;
  onOpenCfdLbm?: () => void;
  onOpenTeeSubmodel?: () => void;
  onOpenPlasticity?: () => void;
  onOpenContactMpc?: () => void;
  onOpenAcousticNet?: () => void;
  onOpenSurgeNet?: () => void;
  onOpenPipeStress?: () => void;
  onOpenFoamDaemon?: () => void;
  onOpenStandardsDossier?: () => void;
  onNewBlankPiping?: () => void;
  onTriggerImport?: () => void;
  onChangeAnalysisType: (type: FeaAnalysisType) => void;
  onPreviewMesh?: () => void;
  onRunSimulation: () => void;
  onCancelSimulation: () => void;
  onExportStep: () => void;
  onExportInp: () => void;
  onExportVtu: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onToggleDiagnostics: () => void;
  onOpenLicences: () => void;
}

const BTN = "rounded px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-35";

export function StudioRibbon(props: StudioRibbonProps) {
  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-1.5 text-xs select-none">
      <div className="flex items-center gap-2">
        <span className="font-semibold tracking-tight text-white">{props.appName}</span>
        <button className="rounded-md bg-teal-300 px-3 py-1.5 font-bold text-slate-950 hover:bg-teal-200" onClick={props.onStudioPiping}>3D Piping</button>
        <div className="flex overflow-hidden rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => props.onSwitchWorkspace("model")}
            className={`rounded px-2.5 py-0.5 font-medium ${props.workspace === "model" ? "bg-sky-600 text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            Model
          </button>
          <button
            type="button"
            onClick={() => props.onSwitchWorkspace("simulate")}
            className={`rounded px-2.5 py-0.5 font-medium ${props.workspace === "simulate" ? "bg-emerald-600 text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            Simulate
          </button>
          <button
            type="button"
            onClick={() => props.onSwitchWorkspace("piping")}
            className={`rounded px-2.5 py-0.5 font-medium ${props.workspace === "piping" ? "bg-amber-600 text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            Piping (EI)
          </button>
          <button
            type="button"
            onClick={() => props.onSwitchWorkspace("empirical")}
            className={`rounded px-2.5 py-0.5 font-medium ${props.workspace === "empirical" ? "bg-violet-600 text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            Empirical
          </button>
        </div>

        <div className="mx-0.5 h-4 w-px bg-slate-800" />
        <button type="button" onClick={props.onUndo} title="Undo (Ctrl+Z)" className={`${BTN} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Undo</button>
        <button type="button" onClick={props.onRedo} title="Redo (Ctrl+Y)" className={`${BTN} bg-slate-800 text-slate-200 hover:bg-slate-700`}>Redo</button>

        <select
          aria-label="Load demo model"
          defaultValue=""
          onChange={(e) => { if (e.target.value) { props.onLoadDemo(e.target.value as DemoPresetId); e.target.value = ""; } }}
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-sky-300"
        >
          <option value="" disabled>Load Demo...</option>
          {DEMO_PRESET_META.map((d) => (
            <option key={d.id} value={d.id}>{d.title}</option>
          ))}
        </select>
      </div>

      {props.workspace === "model" ? (
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" onClick={props.onOpenSketcher} className={`${BTN} bg-emerald-700/85 text-white hover:bg-emerald-600`}>2D Sketch</button>
          <button type="button" onClick={props.onTriggerImport} className={`${BTN} bg-slate-800 text-sky-300 hover:bg-slate-700`}>Import / Open .g3d</button>
          <span className="mx-1 h-4 w-px bg-slate-800" />
          <span className="mr-1 text-[10px] uppercase tracking-wider text-slate-500">Create</span>
          {(["box", "cylinder", "sphere", "cone", "torus"] as const).map((k) => (
            <button key={k} type="button" onClick={() => props.onCreatePrimitive(k)} className={`${BTN} bg-sky-700/80 text-white hover:bg-sky-600 capitalize`}>
              +{k}
            </button>
          ))}

          <span className="mx-1.5 h-4 w-px bg-slate-800" />
          <span className="mr-1 text-[10px] uppercase tracking-wider text-slate-500">Boolean</span>
          {(["union", "subtract", "intersect"] as const).map((op) => (
            <button key={op} type="button" disabled={!props.canBoolean} onClick={() => props.onCreateBoolean(op)}
              title="Select 2+ bodies in Feature Tree (Ctrl+Click)"
              className={`${BTN} bg-indigo-700/80 text-white hover:bg-indigo-600 capitalize`}>
              {op}
            </button>
          ))}

          <span className="mx-1.5 h-4 w-px bg-slate-800" />
          <span className="mr-1 text-[10px] uppercase tracking-wider text-slate-500">Modify</span>
          {(["fillet", "chamfer", "shell", "mirror", "linearPattern"] as const).map((m) => (
            <button key={m} type="button" disabled={!props.hasSelection} onClick={() => props.onAddModifier(m)}
              className={`${BTN} bg-slate-800 text-slate-200 hover:bg-slate-700`}>
              {m === "linearPattern" ? "Pattern" : m[0].toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
      ) : props.workspace === "piping" ? (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-amber-200">
          <span className="font-medium">Piping &amp; Vibration</span>
          <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-[10px] text-emerald-300">Low &lt;0.3</span>
          <span className="rounded bg-amber-950 px-1.5 py-0.5 text-[10px] text-amber-300">Med 0.3–0.5</span>
          <span className="rounded bg-rose-950 px-1.5 py-0.5 text-[10px] text-rose-300">High ≥0.5</span>
          {props.onNewBlankPiping && (
            <button type="button" onClick={props.onNewBlankPiping} className={`${BTN} bg-amber-600 text-white hover:bg-amber-500`}>+ Blank Model</button>
          )}
          <button type="button" onClick={props.onOpenPipeStress} className={`${BTN} bg-orange-700 text-white hover:bg-orange-600`}>Pipe Stress</button>
          <button type="button" onClick={props.onOpenStandardsDossier} className={`${BTN} bg-emerald-700 text-white hover:bg-emerald-600`}>ASME DB &amp; Report</button>
          <details className="relative">
            <summary className={`${BTN} cursor-pointer list-none bg-slate-800 text-slate-200 hover:bg-slate-700`}>Detailed Solvers ▾</summary>
            <div className="absolute right-0 top-full z-40 mt-1 grid w-64 grid-cols-2 gap-1 rounded-lg border border-slate-700 bg-slate-900 p-2 shadow-2xl">
              <button type="button" onClick={props.onOpenSbcAnalyzer} className={`${BTN} bg-slate-800 text-sky-200 hover:bg-slate-700 text-left`}>SBC / Thermowell</button>
              <button type="button" onClick={props.onOpenAcousticNet} className={`${BTN} bg-slate-800 text-purple-200 hover:bg-slate-700 text-left`}>Acoustic Network</button>
              <button type="button" onClick={props.onOpenSurgeNet} className={`${BTN} bg-slate-800 text-sky-200 hover:bg-slate-700 text-left`}>Surge Network</button>
              <button type="button" onClick={props.onOpenFluidDynamics} className={`${BTN} bg-slate-800 text-indigo-200 hover:bg-slate-700 text-left`}>Transient / TMM</button>
              <button type="button" onClick={props.onOpenShellPsd} className={`${BTN} bg-slate-800 text-rose-200 hover:bg-slate-700 text-left`}>Shell AIV PSD</button>
              <button type="button" onClick={props.onOpenTeeSubmodel} className={`${BTN} bg-slate-800 text-emerald-200 hover:bg-slate-700 text-left`}>3D Tee Shell</button>
              <button type="button" onClick={props.onOpenPlasticity} className={`${BTN} bg-slate-800 text-amber-200 hover:bg-slate-700 text-left`}>Plasticity Limit</button>
              <button type="button" onClick={props.onOpenContactMpc} className={`${BTN} bg-slate-800 text-teal-200 hover:bg-slate-700 text-left`}>Flange Bolts FEA</button>
              <button type="button" onClick={props.onOpenFoamDaemon} className={`${BTN} bg-slate-800 text-cyan-200 hover:bg-slate-700 text-left`}>OpenFOAM CFD</button>
              <button type="button" onClick={props.onOpenCfdLbm} className={`${BTN} bg-slate-800 text-cyan-200 hover:bg-slate-700 text-left`}>LBM Airflow</button>
            </div>
          </details>
        </div>
      ) : props.workspace === "empirical" ? (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-200">
          <span className="font-medium text-sky-200">2D-to-3D Component &amp; Screening Checks</span>
          <button type="button" onClick={props.onOpenPipeStress} className={`${BTN} bg-orange-700 text-white hover:bg-orange-600`}>Pipe Stress</button>
          <button type="button" onClick={props.onOpenStandardsDossier} className={`${BTN} bg-emerald-700 text-white hover:bg-emerald-600`}>ASME DB &amp; Report</button>
          <details className="relative">
            <summary className={`${BTN} cursor-pointer list-none bg-slate-800 text-slate-200 hover:bg-slate-700`}>Detailed Solvers ▾</summary>
            <div className="absolute right-0 top-full z-40 mt-1 grid w-60 grid-cols-2 gap-1 rounded-lg border border-slate-700 bg-slate-900 p-2 shadow-2xl">
              <button type="button" onClick={props.onOpenSbcAnalyzer} className={`${BTN} bg-slate-800 text-sky-200 hover:bg-slate-700 text-left`}>SBC / Thermowell</button>
              <button type="button" onClick={props.onOpenAcousticNet} className={`${BTN} bg-slate-800 text-purple-200 hover:bg-slate-700 text-left`}>Acoustic Network</button>
              <button type="button" onClick={props.onOpenSurgeNet} className={`${BTN} bg-slate-800 text-sky-200 hover:bg-slate-700 text-left`}>Surge Network</button>
              <button type="button" onClick={props.onOpenFluidDynamics} className={`${BTN} bg-slate-800 text-indigo-200 hover:bg-slate-700 text-left`}>Transient / TMM</button>
              <button type="button" onClick={props.onOpenFoamDaemon} className={`${BTN} bg-slate-800 text-cyan-200 hover:bg-slate-700 text-left`}>OpenFOAM CFD</button>
              <button type="button" onClick={props.onOpenCfdLbm} className={`${BTN} bg-slate-800 text-cyan-200 hover:bg-slate-700 text-left`}>LBM CFD</button>
            </div>
          </details>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-slate-500">Study</span>
          <select
            aria-label="Analysis study type"
            value={props.analysisType}
            onChange={(e) => props.onChangeAnalysisType(e.target.value as FeaAnalysisType)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-medium text-emerald-300"
          >
            <option value="linear_static">Linear Static Elasticity</option>
            <option value="modal">Modal (Natural Frequencies)</option>
            <option value="thermal_steady">Steady-State Thermal</option>
            <option value="coupled_thermal_static">Coupled Thermal-Stress</option>
          </select>

          {props.onPreviewMesh && (
            <button
              type="button"
              disabled={props.simRunning}
              onClick={props.onPreviewMesh}
              className={`${BTN} bg-sky-700 text-white hover:bg-sky-600`}
            >
              Mesh
            </button>
          )}
          <button
            type="button"
            disabled={props.simRunning}
            onClick={props.onRunSimulation}
            className={`${BTN} bg-emerald-600 px-3 text-white hover:bg-emerald-500`}
          >
            {props.simRunning ? "Solving..." : props.meshCached ? "Solve Mesh" : "Mesh & Solve"}
          </button>
          {props.simRunning && (
            <button type="button" onClick={props.onCancelSimulation} className={`${BTN} bg-rose-600 text-white hover:bg-rose-500`}>
              Cancel
            </button>
          )}

          <span className="mx-1 h-4 w-px bg-slate-800" />
          <button type="button" onClick={props.onOpenSbcAnalyzer} className={`${BTN} bg-sky-700/85 text-white hover:bg-sky-600`}>SBC / TW</button>
          <button type="button" onClick={props.onOpenFluidDynamics} className={`${BTN} bg-indigo-700/85 text-white hover:bg-indigo-600`}>Surge / TMM</button>
          <button type="button" onClick={props.onOpenShellPsd} className={`${BTN} bg-rose-700/85 text-white hover:bg-rose-600`}>AIV PSD</button>
          <button type="button" onClick={props.onOpenTeeSubmodel} className={`${BTN} bg-emerald-700/85 text-white hover:bg-emerald-600`}>3D Tee Shell</button>
          <button type="button" onClick={props.onOpenPlasticity} className={`${BTN} bg-amber-700/85 text-white hover:bg-amber-600`}>J2 Plasticity</button>
          <button type="button" onClick={props.onOpenContactMpc} className={`${BTN} bg-teal-700/85 text-white hover:bg-teal-600`}>Contact / Bolts</button>
          <button type="button" onClick={props.onOpenAcousticNet} className={`${BTN} bg-purple-700/85 text-white hover:bg-purple-600`}>Acoustic Net</button>
          <button type="button" onClick={props.onOpenSurgeNet} className={`${BTN} bg-sky-700/85 text-white hover:bg-sky-600`}>Surge Net</button>
          <button type="button" onClick={props.onOpenPipeStress} className={`${BTN} bg-orange-700/85 text-white hover:bg-orange-600`}>B31.3 Stress</button>
          <button type="button" onClick={props.onOpenFoamDaemon} className={`${BTN} bg-cyan-600/90 text-white hover:bg-cyan-500`}>Live CFD (V3)</button>
          <button type="button" onClick={props.onOpenStandardsDossier} className={`${BTN} bg-emerald-600/90 text-white hover:bg-emerald-500`}>ASME / Dossier</button>
          <button type="button" onClick={props.onOpenCfdLbm} className={`${BTN} bg-slate-800 text-cyan-300 hover:bg-slate-700`}>LBM</button>
          <button type="button" onClick={props.onExportStep} className={`${BTN} bg-slate-800 font-mono text-slate-200 hover:bg-slate-700`}>.STEP</button>
          <button type="button" disabled={!props.hasMesh} onClick={props.onExportInp} className={`${BTN} bg-slate-800 font-mono text-slate-200 hover:bg-slate-700`}>.INP</button>
          <button type="button" disabled={!props.hasMesh} onClick={props.onExportVtu} className={`${BTN} bg-slate-800 font-mono text-slate-200 hover:bg-slate-700`}>.VTU</button>
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <select
          aria-label="Display units"
          value={props.displayUnit}
          onChange={(e) => props.onChangeUnit(e.target.value as DisplayUnit)}
          className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px] text-slate-200"
        >
          <option value="mm">mm</option>
          <option value="cm">cm</option>
          <option value="m">m</option>
          <option value="in">in</option>
        </select>
        <button type="button" onClick={props.onSave} className={`${BTN} bg-slate-800 text-emerald-300 hover:bg-slate-700`}>
          {props.dirty ? "Save *" : "Saved"}
        </button>
        <button
          type="button"
          onClick={props.onToggleDiagnostics}
          className={`${BTN} ${props.diagnosticsOpen ? "bg-amber-700 text-white" : "bg-slate-800 text-slate-400 hover:bg-slate-700"}`}
        >
          Perf
        </button>
        <button type="button" onClick={props.onOpenLicences} className={`${BTN} bg-slate-800 text-slate-400 hover:bg-slate-700`}>
          Licences
        </button>
      </div>
    </header>
  );
}
