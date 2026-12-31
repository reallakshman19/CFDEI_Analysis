import type { EmpiricalWorkspaceTabId } from "@g3d/core-contracts";
import { WORKSPACE_CATALOG } from "./empiricalWorkspaceCatalog";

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
        onClick={() => onSelect(id)}
        className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] transition ${
          active ? "bg-sky-900/70 text-white ring-1 ring-sky-500/60" : "text-slate-300 hover:bg-slate-800/80"
        }`}
      >
        <div className="min-w-0">
          <div className="truncate font-medium">{meta.shortLabel}</div>
          <div className="truncate text-[9px] text-slate-400">{meta.code} · {meta.edition}</div>
        </div>
        <div className="ml-1 flex shrink-0 items-center gap-1">
          {isLinked && <span className="rounded bg-emerald-950 px-1 text-[9px] text-emerald-300">L</span>}
          {isStale && <span className="rounded bg-amber-950 px-1 text-[9px] text-amber-300">*</span>}
        </div>
      </button>
    );
  };

  return (
    <aside className="flex w-52 shrink-0 flex-col border-r border-slate-800 bg-slate-950 p-2 text-xs">
      <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        EI &amp; Code Screening (10)
      </div>
      <div className="space-y-0.5 overflow-y-auto">{CORE_IDS.map(renderBtn)}</div>

      <div className="mb-1 mt-3 border-t border-slate-800 pt-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
        Mechanism Workspaces (2)
      </div>
      <div className="space-y-0.5">{MECH_IDS.map(renderBtn)}</div>

      <div className="mt-auto border-t border-slate-800 pt-2">
        <button
          type="button"
          data-testid="emp-nav-benchmarks"
          onClick={() => onSelect("benchmarks")}
          className={`w-full rounded px-2 py-1.5 text-left text-[11px] font-medium ${
            activeMethod === "benchmarks" ? "bg-emerald-900/70 text-white ring-1 ring-emerald-500/60" : "text-slate-300 hover:bg-slate-800"
          }`}
        >
          Benchmarks (35 EI Cases)
        </button>
      </div>
    </aside>
  );
}
