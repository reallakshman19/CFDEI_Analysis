import { useState } from "react";
import type { AsmeFlangeClass, EmpiricalWorkspaceTabId } from "@g3d/core-contracts";
import {
  ASME_PIPE_SCHEDULES_CATALOG,
  evaluateAsmePtRating,
  lookupAsmeB169Elbow,
  lookupPipeCatalogSection,
} from "../piping/pipingSpecCatalog";
import { CadIcon } from "../EngineeringIcons";

type Method = Exclude<EmpiricalWorkspaceTabId, "benchmarks">;

interface Props {
  method: Method;
  currentOdMm?: number;
  currentWallMm?: number;
  designTempC?: number;
  pressureBar?: number;
  onApplySpec: (patch: Record<string, string | number>, detail: string) => void;
}

const SPEC_SUPPORTED = new Set<Method>([
  "fit",
  "mechanical",
  "multiphase_slug",
  "b313_elbow",
  "bs7608_fatigue",
  "aiv_t27",
  "fip_t26",
  "cavitation",
  "transient",
]);

export function SpecBar({ method, currentOdMm, designTempC = 50, pressureBar, onApplySpec }: Props) {
  const nearest = currentOdMm
    ? ASME_PIPE_SCHEDULES_CATALOG.reduce((best, r) => Math.abs(r.odMm - currentOdMm) < Math.abs(best.odMm - currentOdMm) ? r : best, ASME_PIPE_SCHEDULES_CATALOG[0])
    : ASME_PIPE_SCHEDULES_CATALOG.find((r) => r.nps === "10")!;
  const [nps, setNps] = useState(nearest.nps);
  const row = ASME_PIPE_SCHEDULES_CATALOG.find((r) => r.nps === nps) ?? nearest;
  const schKeys = Object.keys(row.wallsMm);
  const [schedule, setSchedule] = useState(schKeys.includes("40") ? "40" : schKeys[0]);
  const [ratingClass, setRatingClass] = useState<AsmeFlangeClass>(300);

  if (!SPEC_SUPPORTED.has(method)) return null;

  const activeSch = row.wallsMm[schedule] ? schedule : schKeys[0];
  const sec = lookupPipeCatalogSection(row.nps, activeSch);
  const ratedBar = evaluateAsmePtRating(ratingClass, "carbon_steel", designTempC);
  const ratingOk = pressureBar!==undefined&&Number.isFinite(pressureBar)&&pressureBar <= ratedBar + 1e-6;

  const handleApply = () => {
    if (!sec) return;
    const odM = Number((sec.outerDiameterMm / 1000).toFixed(4));
    const wallM = Number((sec.wallThicknessMm / 1000).toFixed(5));
    const idM = Number(((sec.outerDiameterMm - 2 * sec.wallThicknessMm) / 1000).toFixed(4));
    const detail = `ASME B36.10M ${sec.nps}" Sch ${sec.schedule} · Cl.${ratingClass}#`;

    if (method === "b313_elbow") {
      const elb = lookupAsmeB169Elbow(sec.nps, "LR_1_5D");
      onApplySpec({ od_mm: sec.outerDiameterMm, wall_mm: sec.wallThicknessMm, bend_radius_m: Number((elb.radiusMm / 1000).toFixed(3)) }, detail);
    } else if (method === "bs7608_fatigue") {
      onApplySpec({ od_mm: sec.outerDiameterMm, wall_mm: sec.wallThicknessMm }, detail);
    } else if (method === "aiv_t27") {
      onApplySpec({ main_od_mm: sec.outerDiameterMm, main_wall_mm: sec.wallThicknessMm }, detail);
    } else if (method === "transient" || method === "cavitation") {
      onApplySpec({pipe_id_m:(sec.outerDiameterMm-2*sec.wallThicknessMm)/1000,wall_m:sec.wallThicknessMm/1000},detail);
    } else if (method === "fip_t26") {
      onApplySpec({ main_id_m: idM }, detail);
    } else {
      onApplySpec({ od_m: odM, wall_m: wallM, id_m: idM }, detail);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 bg-slate-900/80 px-3 py-1.5 text-[11px]">
      <span className="inline-flex items-center gap-1 font-semibold text-sky-300">
        <CadIcon id="flange" size={14} />
        Pipe Catalog
      </span>
      <select aria-label="Catalog NPS" value={row.nps} onChange={(e) => setNps(e.target.value)}
        className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-slate-100">
        {ASME_PIPE_SCHEDULES_CATALOG.map((r) => (
          <option key={r.nps} value={r.nps}>{r.nps}&quot; ({r.odMm} mm)</option>
        ))}
      </select>
      <select aria-label="Catalog schedule" value={activeSch} onChange={(e) => setSchedule(e.target.value)}
        className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-slate-100">
        {schKeys.map((s) => (
          <option key={s} value={s}>Sch {s} ({row.wallsMm[s]} mm)</option>
        ))}
      </select>
      <select aria-label="Catalog flange class" value={ratingClass} onChange={(e) => setRatingClass(Number(e.target.value) as AsmeFlangeClass)}
        className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-slate-100">
        <option value={150}>Class 150#</option><option value={300}>Class 300#</option>
        <option value={600}>Class 600#</option><option value={900}>Class 900#</option>
      </select>
      <button type="button" data-testid="apply-spec-db-btn" onClick={handleApply}
        className="rounded border border-sky-700 bg-sky-900/60 px-2 py-0.5 font-medium text-sky-200 hover:bg-sky-800/70">
        Load Size from DB
      </button>
      <span className={`ml-auto font-mono text-[10px] ${ratingOk ? "text-emerald-300" : "text-amber-300"}`}>
        Cl.{ratingClass}# rated {ratedBar} bar @ {designTempC}°C {pressureBar===undefined||!Number.isFinite(pressureBar)?"· gauge pressure not supplied":ratingOk?"✓":`(< ${pressureBar.toFixed(1)} bar)`}
      </span>
    </div>
  );
}
