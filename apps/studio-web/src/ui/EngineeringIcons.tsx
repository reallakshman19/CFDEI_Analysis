import type { EmpiricalWorkspaceTabId } from "@g3d/core-contracts";

export type CadIconId =
  | "pipe" | "elbow" | "tee" | "dead_leg" | "reducer" | "slug"
  | "flange" | "valve" | "thermowell" | "sbc" | "weld" | "support"
  | "split" | "dims" | "snap" | "iso" | "flow" | "link"
  | "insert" | "copy" | "run" | "ok" | "warn" | "bench";

const PATHS: Record<CadIconId, string> = {
  pipe: "M3 12h18M5 8v8M19 8v8M7 9.5h10M7 14.5h10",
  elbow: "M5 19v-7a7 7 0 0 1 7-7h7M9 19v-7a3 3 0 0 1 3-3h7",
  tee: "M3 9h18M3 15h6v6M15 21v-6h6M9 15h6",
  dead_leg: "M3 9h18M3 14h6v5h6v-5h6M9 19h6",
  reducer: "M4 6v12l7-3h9V9h-9L4 6z",
  slug: "M4 17h6l4-5 3 2 3-7M19 7a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  flange: "M3 9h5v6H3M16 9h5v6h-5M8 6v12M11 6v12M13 6v12M16 6v12",
  valve: "M4 7l8 5-8 5V7zm16 0l-8 5 8 5V7zM12 12V6m-4 0h8",
  thermowell: "M5 4h14v4H5zM9 8l2 12h2l2-12M12 12v5",
  sbc: "M4 16h16M9 16V7h6v9M15 10l4-4",
  weld: "M3 16h18M9 16V5h6v11M9 16l-3-3v3M15 16l3-3v3",
  support: "M5 10h14M12 10v6M6 16h12M8 16l-2 4m6-4l-2 4m6-4l-2 4",
  split: "M3 4h18v16H3zM12 4v16M5 9h5M5 13h5M15 10l3-2v6l-3 2v-6z",
  dims: "M4 7v10M20 7v10M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3",
  snap: "M4 8h16M4 16h16M8 4v16M16 4v16M15 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  iso: "M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM12 12l8-4.5M12 12v9M12 12L4 7.5",
  flow: "M4 12h14M14 7l5 5-5 5M4 8h6M4 16h6",
  link: "M10 14l4-4M8 10a4 4 0 0 1 6 0l1 1M16 14a4 4 0 0 1-6 0l-1-1",
  insert: "M3 3h18v18H3zM12 7v10M7 12h10",
  copy: "M8 8h12v12H8zM16 8V5H4v12h3",
  run: "M6 4l14 8-14 8V4z",
  ok: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM8.5 12.5l2.5 2.5 5-5",
  warn: "M12 4L3 19h18L12 4zM12 10v4M12 17h.01",
  bench: "M4 18h16M6 14l4-4 3 3 5-6",
};

export function CadIcon({ id, size = 14, className = "" }: { id: CadIconId; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d={PATHS[id]} />
    </svg>
  );
}

export const METHOD_ICON: Record<EmpiricalWorkspaceTabId, CadIconId> = {
  fit: "pipe",
  aiv_t27: "tee",
  fip_t26: "dead_leg",
  cavitation: "valve",
  transient: "flow",
  sbc: "sbc",
  thermowell_ei_t4: "thermowell",
  thermowell_ptc193: "thermowell",
  b313_elbow: "elbow",
  bs7608_fatigue: "weld",
  mechanical: "support",
  multiphase_slug: "slug",
  benchmarks: "bench",
};
