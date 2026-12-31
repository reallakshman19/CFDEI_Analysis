import { useRef, useState } from "react";
import type { EmpiricalFieldMap, EmpiricalFieldProvenance, EmpiricalTemplateRecord, EmpiricalWorkspaceTabId } from "@g3d/core-contracts";
import { EMPIRICAL_METHODS } from "./empiricalFieldDefs";
import { fitUsUnits, PARAM_BOUNDS, SizeField } from "./parametric2dCore";
import { WORKSPACE_CATALOG } from "./empiricalWorkspaceCatalog";

type MethodKey = Exclude<EmpiricalWorkspaceTabId, "benchmarks">;

export interface EmpiricalTemplatesPanelProps {
  tab: MethodKey;
  inputs: EmpiricalFieldMap;
  provenance: Record<string, EmpiricalFieldProvenance>;
  overrides: Record<string, boolean>;
  templates: EmpiricalTemplateRecord[];
  activeTemplateId?: string;
  linked: boolean;
  canUndoOpen: boolean;
  onSelectTemplate: (id: string) => void;
  onStartBlank: () => void;
  onMakeMyOwn: () => void;
  onSave: () => void;
  onSaveAsNew: (name: string) => void;
  onDuplicate: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onUndoOpen: () => void;
  onImportJson: (raw: string, fileName: string) => void;
  onExportActive: () => void;
  onExportLibrary: () => void;
  onChangeField: (key: string, value: number | string | boolean) => void;
  onResetOverride?: (key: string) => void;
}

const MECHANISM_EXTRA_FIELDS: Record<"mechanical" | "multiphase_slug", Array<{ key: string; label: string; kind: "number" | "select"; options?: string[] }>> = {
  mechanical: [
    { key: "span_m", label: "Span L (m)", kind: "number" },
    { key: "od_m", label: "Outer Dia (m)", kind: "number" },
    { key: "wall_m", label: "Wall Thickness (m)", kind: "number" },
    { key: "boundary", label: "End Support", kind: "select", options: ["cantilever", "pinned_pinned", "fixed_fixed"] },
    { key: "young_pa", label: "Young's E (Pa)", kind: "number" },
    { key: "density_kg_m3", label: "Metal Density (kg/m3)", kind: "number" },
    { key: "contents_kg_m3", label: "Contents Density (kg/m3)", kind: "number" },
    { key: "lagging_kg_m", label: "Insulation Mass (kg/m)", kind: "number" },
    { key: "pressure_bar", label: "Design Pressure (bar)", kind: "number" },
    { key: "load_n", label: "Point Tip/Mid Force (N)", kind: "number" },
    { key: "allowable_mpa", label: "ASME Sh Allowable (MPa)", kind: "number" },
  ],
  multiphase_slug: [
    { key: "span_m", label: "Upstream Run L (m)", kind: "number" },
    { key: "od_m", label: "Pipe OD (m)", kind: "number" },
    { key: "wall_m", label: "Wall Thickness (m)", kind: "number" },
    { key: "bend_angle_deg", label: "Elbow Angle (deg)", kind: "number" },
    { key: "liquid_density_kg_m3", label: "Liquid Density (kg/m3)", kind: "number" },
    { key: "gas_density_kg_m3", label: "Gas Density (kg/m3)", kind: "number" },
    { key: "v_sl_m_s", label: "Superficial Liquid vSL (m/s)", kind: "number" },
    { key: "v_sg_m_s", label: "Superficial Gas vSG (m/s)", kind: "number" },
    { key: "holdup", label: "Liquid Holdup (0..1)", kind: "number" },
    { key: "slug_factor", label: "Dynamic Slug Multiplier", kind: "number" },
  ],
};

export function EmpiricalTemplatesPanel(p: EmpiricalTemplatesPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [newName, setNewName] = useState("");
  const [renameDraft, setRenameDraft] = useState("");
  const [renaming, setRenaming] = useState(false);

  const tabTemplates = p.templates.filter((t) => t.method === p.tab);
  const activeTpl = tabTemplates.find((t) => t.id === p.activeTemplateId) ?? tabTemplates[0];
  const isImmutable = Boolean(activeTpl?.immutable);
  const meta = WORKSPACE_CATALOG[p.tab];

  const baseFields = meta.isCoreEmpirical
    ? (EMPIRICAL_METHODS.find((m) => m.id === p.tab)?.fields ?? [])
    : MECHANISM_EXTRA_FIELDS[p.tab as "mechanical" | "multiphase_slug"];

  return (
    <div className="grid grid-cols-1 gap-4 p-3 text-xs lg:grid-cols-12">
      <div className="space-y-2.5 lg:col-span-5">
        <div className="rounded border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sky-300">Versioned Templates ({meta.shortLabel})</span>
            {activeTpl && (
              <span className={`rounded px-1.5 py-0.5 text-[10px] ${isImmutable ? "bg-indigo-950 text-indigo-300" : activeTpl.blank ? "bg-slate-800 text-slate-300" : "bg-emerald-950 text-emerald-300"}`}>
                {isImmutable ? "Immutable Preset" : activeTpl.blank ? "Blank Draft" : "Custom Template"}
              </span>
            )}
          </div>

          <select
            aria-label="Active Template"
            value={activeTpl?.id ?? ""}
            onChange={(e) => p.onSelectTemplate(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
          >
            {tabTemplates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} {t.immutable ? "[Starter]" : ""}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={p.onStartBlank} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] hover:bg-slate-700">
              Start Blank
            </button>
            {isImmutable ? (
              <button type="button" onClick={p.onMakeMyOwn} className="rounded bg-sky-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-sky-600">
                Make It My Own
              </button>
            ) : (
              <button type="button" onClick={p.onSave} className="rounded bg-emerald-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-600">
                Save
              </button>
            )}
            <button type="button" disabled={!activeTpl} onClick={() => activeTpl && p.onDuplicate(activeTpl.id)} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] hover:bg-slate-700">
              Copy
            </button>
            {!isImmutable && activeTpl && (
              <>
                <button type="button" onClick={() => { setRenameDraft(activeTpl.name); setRenaming((v) => !v); }} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px]">
                  Rename
                </button>
                <button type="button" onClick={() => p.onDelete(activeTpl.id)} className="rounded border border-rose-800 bg-rose-950/60 px-2 py-1 text-[11px] text-rose-200">
                  Delete
                </button>
              </>
            )}
            {p.canUndoOpen && (
              <button type="button" onClick={p.onUndoOpen} className="rounded border border-amber-800 bg-amber-950/50 px-2 py-1 text-[11px] text-amber-200">
                Undo Open
              </button>
            )}
          </div>

          {renaming && activeTpl && !isImmutable && (
            <div className="flex gap-1">
              <input aria-label="Rename template" value={renameDraft} onChange={(e) => setRenameDraft(e.target.value)} className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs" />
              <button type="button" onClick={() => { p.onRename(activeTpl.id, renameDraft); setRenaming(false); }} className="rounded bg-sky-700 px-2 py-0.5 text-[11px] text-white">Apply</button>
            </div>
          )}

          <div className="flex gap-1 border-t border-slate-800 pt-2">
            <input aria-label="New template name" placeholder="Save as new template name..." value={newName} onChange={(e) => setNewName(e.target.value)} className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]" />
            <button type="button" onClick={() => { p.onSaveAsNew(newName || `${meta.shortLabel} Custom`); setNewName(""); }} className="rounded bg-indigo-700 px-2.5 py-1 text-[11px] text-white hover:bg-indigo-600">
              Save As New
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 border-t border-slate-800 pt-2">
            <input data-testid="tpl-import-file" ref={fileRef} type="file" accept=".json" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              p.onImportJson(await f.text(), f.name);
              e.target.value = "";
            }} />
            <button type="button" onClick={() => fileRef.current?.click()} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-sky-300">
              Import JSON / Pack
            </button>
            <button type="button" onClick={p.onExportActive} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px]">
              Export Template JSON
            </button>
            <button type="button" onClick={p.onExportLibrary} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px]">
              Export Library
            </button>
          </div>
        </div>

        <div className="rounded border border-slate-800 bg-slate-900/50 p-2.5 text-[11px] text-slate-300 space-y-1">
          <div className="font-semibold text-slate-200">Geometry &amp; Route Coordinates (2D-Synced)</div>
          <div className="grid grid-cols-2 gap-2">
            {(meta.family === "route_branch") && (
              <>
                <SizeField label="Out-of-Plane Z" value={Number(p.inputs.route_z_m ?? 0)} bound={PARAM_BOUNDS.route_z_m} provenance={p.provenance.route_z_m} onCommit={(v) => p.onChangeField("route_z_m", v)} />
                <SizeField label="Elevation dY" value={Number(p.inputs.elev_y_m ?? 0)} bound={PARAM_BOUNDS.elev_y_m} provenance={p.provenance.elev_y_m} onCommit={(v) => p.onChangeField("elev_y_m", v)} />
              </>
            )}
            {p.tab === "b313_elbow" && (
              <SizeField label="Bend Angle" value={Number(p.inputs.bend_angle_deg)} bound={PARAM_BOUNDS.bend_angle_deg} provenance={p.provenance.bend_angle_deg} onCommit={(v) => p.onChangeField("bend_angle_deg", v)} />
            )}
          </div>
        </div>
      </div>

      <div className="rounded border border-slate-800 bg-slate-900/60 p-3 lg:col-span-7">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-semibold text-slate-200">Editable Engineering Properties &amp; Provenance</span>
          <span className="text-[10px] text-slate-400">Edits mark existing signed results STALE until Run Calculation</span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {baseFields.map((f: any) => {
            const key = f.key as string;
            const prov = p.provenance[key];
            const val = p.inputs[key];
            const us=p.tab==="fit"&&p.inputs.units==="US"&&fitUsUnits[key];
            const fKind = f.kind ?? f.type;
            if (fKind === "select" || Array.isArray(f.options)) {
              const opts: Array<string | { value: string; label: string }> = f.options ?? [];
              return (
                <div key={key} className="space-y-0.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">{f.label}</span>
                    {p.overrides[key] && p.onResetOverride && (
                      <button type="button" onClick={() => p.onResetOverride?.(key)} className="text-[9px] text-amber-300 underline">Reset to Model</button>
                    )}
                  </div>
                  <select data-testid={"input-"+key} aria-label={f.label} value={String(val ?? "")} onChange={(e) => p.onChangeField(key, e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-xs text-slate-100">
                    {!val&&<option value="">Select…</option>}
                    {opts.map((o) => {
                      const ov = typeof o === "string" ? o : o.value;
                      const ol = typeof o === "string" ? o : o.label;
                      return <option key={ov} value={ov}>{ol}</option>;
                    })}
                  </select>
                </div>
              );
            }
            if(fKind==="text")return <label key={key}>{f.label}<input className="w-full bg-slate-950 p-1" data-testid={"input-"+key} value={String(val??"")} onChange={e=>p.onChangeField(key,e.target.value)} /></label>;
            if (fKind === "boolean") {
              return (
                <label key={key} className="flex items-center justify-between rounded border border-slate-800 bg-slate-950/70 px-2 py-1.5">
                  <span className="text-slate-300">{f.label}</span>
                  <input data-testid={"input-"+key} aria-label={f.label} type="checkbox" checked={Boolean(val)} onChange={(e) => p.onChangeField(key, e.target.checked)} />
                </label>
              );
            }
            return (
              <div key={key} className="space-y-0.5">
                <SizeField
                  testId={"input-"+key}
                  onClear={()=>p.onChangeField(key,"")}
                  label={f.label}
                  value={typeof val === "number" ? val : undefined}
                  bound={us?undefined:PARAM_BOUNDS[key]}
                  unit={us||f.unit}
                  provenance={prov}
                  onCommit={(num) => p.onChangeField(key, num)}
                />
                {p.overrides[key] && p.onResetOverride && (
                  <button type="button" onClick={() => p.onResetOverride?.(key)} className="text-[9px] text-amber-300 underline">
                    Reset Override -&gt; Model
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
