import type { EmpiricalWorkspaceTabId } from "@g3d/core-contracts";
import { WORKSPACE_CATALOG } from "./empiricalWorkspaceCatalog";
import { CadIcon, METHOD_ICON } from "../EngineeringIcons";

export interface EmpiricalBrowserProps {
  activeMethod: EmpiricalWorkspaceTabId;
  linkedByTab?: Partial<Record<Exclude<EmpiricalWorkspaceTabId, "benchmarks">, boolean>>;
  staleByTab?: Partial<Record<Exclude<EmpiricalWorkspaceTabId, "benchmarks">, boolean>>;
  onSelect: (method: EmpiricalWorkspaceTabId) => void;
}

const CORE_IDS: Array<Exclude<EmpiricalWorkspaceTabId, "benchmarks">> = [
  "fit", "aiv_t27", "fip_t26", "cavitation", "transient",
  "sbc", "thermowell_ei_t4", "thermowell_ptc193", "b313_elbow", "bs7608_fatigue",
];

const MECH_IDS: Array<Exclude<EmpiricalWorkspaceTabId, "benchmarks">> = [
  "mechanical", "multiphase_slug",
];

export function EmpiricalBrowser({ activeMethod, linkedByTab, staleByTab, onSelect }: EmpiricalBrowserProps) {
  const renderBtn = (id: Exclude<EmpiricalWorkspaceTabId, "benchmarks">) => {
    const meta = WORKSPACE_CATALOG[id];
    const active = activeMethod === id;
    const isLinked = Boolean(linkedByTab?.[id]);
    const isStale = Boolean(staleByTab?.[id]);
    return (
      <button
        key={id}
        type="button"
        data-testid={`emp-nav-${id}`}
        title={`${meta.label} (${meta.standardRef} ${meta.edition})`}
        onClick={() => onSelect(id)}
        className={`flex w-full items-center justify-between gap-1.5 rounded px-2 py-1.5 text-left text-[11px] transition ${
          active ? "bg-sky-900/75 text-white ring-1 ring-sky-500/70" : "text-slate-300 hover:bg-slate-800/80"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className={active ? "text-sky-300" : "text-slate-400"}>
            <CadIcon id={METHOD_ICON[id]} size={15} />
          </span>
          <div className="min-w-0">
            <div className="truncate font-medium">{meta.shortLabel}</div>
            <div className="truncate text-[9px] text-slate-400">{meta.standardRef}</div>
          </div>
        </div>
        <div className="ml-1 flex shrink-0 items-center gap-1">
          {isLinked && <span title="Linked to 3D Pipe" className="rounded bg-emerald-950 px-1 text-[9px] text-emerald-300">L</span>}
          {isStale && <span title="Modified since last check" className="rounded bg-amber-950 px-1 text-[9px] text-amber-300">*</span>}
        </div>
      </button>
    );
  };

  return (
    <aside className="flex w-52 shrink-0 flex-col border-r border-slate-800 bg-slate-950 p-2 text-xs">
      <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Piping &amp; Component Checks
      </div>
      <div className="space-y-0.5 overflow-y-auto">{CORE_IDS.map(renderBtn)}</div>

      <div className="mb-1 mt-3 border-t border-slate-800 px-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
        Detailed Mechanics
      </div>
      <div className="space-y-0.5">{MECH_IDS.map(renderBtn)}</div>

      <div className="mt-auto border-t border-slate-800 pt-2">
        <button
          type="button"
          data-testid="emp-nav-benchmarks"
          onClick={() => onSelect("benchmarks")}
          className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] font-medium ${
            activeMethod === "benchmarks" ? "bg-emerald-900/70 text-white ring-1 ring-emerald-500/60" : "text-slate-300 hover:bg-slate-800"
          }`}
        >
          <CadIcon id="bench" size={14} />
          <span>Benchmarks (35 Verified)</span>
        </button>
      </div>
    </aside>
  );
}
