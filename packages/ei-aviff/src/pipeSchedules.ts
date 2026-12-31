export interface PipeScheduleEntry {
  nps: string;
  odMm: number;
  wallsMm: Record<string, number>;
}

/** Standard ASME B36.10M / B36.19M outer diameters and wall thicknesses (mm). */
export const ASME_PIPE_SCHEDULES: ReadonlyArray<PipeScheduleEntry> = [
  { nps: "0.75", odMm: 26.7,  wallsMm: { "10S": 2.11, "40": 2.87, "STD": 2.87, "80": 3.91, "160": 5.56 } },
  { nps: "1",    odMm: 33.4,  wallsMm: { "10S": 2.77, "40": 3.38, "STD": 3.38, "80": 4.55, "160": 6.35 } },
  { nps: "1.5",  odMm: 48.3,  wallsMm: { "10S": 2.77, "40": 3.68, "STD": 3.68, "80": 5.08, "160": 7.14 } },
  { nps: "2",    odMm: 60.3,  wallsMm: { "10S": 2.77, "40": 3.91, "STD": 3.91, "80": 5.54, "XS": 5.54, "160": 8.74 } },
  { nps: "3",    odMm: 88.9,  wallsMm: { "10S": 3.05, "40": 5.49, "STD": 5.49, "80": 7.62, "XS": 7.62, "160": 11.13 } },
  { nps: "4",    odMm: 114.3, wallsMm: { "10S": 3.05, "40": 6.02, "STD": 6.02, "80": 8.56, "XS": 8.56, "120": 11.13, "160": 13.49 } },
  { nps: "6",    odMm: 168.3, wallsMm: { "10S": 3.40, "40": 7.11, "STD": 7.11, "80": 10.97, "XS": 10.97, "120": 14.27, "160": 18.26 } },
  { nps: "8",    odMm: 219.1, wallsMm: { "10S": 3.76, "20": 6.35, "40": 8.18, "STD": 8.18, "80": 12.70, "XS": 12.70, "120": 18.26, "160": 23.01 } },
  { nps: "10",   odMm: 273.1, wallsMm: { "10S": 4.19, "20": 6.35, "40": 9.27, "STD": 9.27, "80": 15.09, "XS": 12.70, "160": 28.58 } },
  { nps: "12",   odMm: 323.9, wallsMm: { "10S": 4.57, "20": 6.35, "STD": 9.53, "40": 10.31, "XS": 12.70, "80": 17.48 } },
  { nps: "14",   odMm: 355.6, wallsMm: { "10": 6.35,  "20": 7.92, "STD": 9.53, "40": 11.13, "XS": 12.70, "80": 19.05 } },
  { nps: "16",   odMm: 406.4, wallsMm: { "10S": 4.78, "20": 7.92, "STD": 9.53, "40": 12.70, "XS": 12.70, "80": 21.44 } },
  { nps: "18",   odMm: 457.2, wallsMm: { "10": 6.35,  "20": 7.92, "STD": 9.53, "40": 14.27, "XS": 12.70, "80": 23.83 } },
  { nps: "20",   odMm: 508.0, wallsMm: { "10S": 5.54, "20": 9.53, "STD": 9.53, "40": 15.09, "XS": 12.70, "80": 26.19 } },
  { nps: "24",   odMm: 609.6, wallsMm: { "10S": 6.35, "20": 9.53, "STD": 9.53, "40": 17.48, "XS": 12.70, "80": 30.96 } },
  { nps: "30",   odMm: 762.0, wallsMm: { "10": 7.92,  "20": 12.70, "STD": 9.53, "XS": 12.70 } },
  { nps: "36",   odMm: 914.4, wallsMm: { "10": 7.92,  "20": 12.70, "STD": 9.53, "XS": 12.70, "40": 19.05 } },
  { nps: "42",   odMm: 1066.8, wallsMm: { "STD": 9.53, "XS": 12.70, "40": 19.05 } },
  { nps: "48",   odMm: 1219.2, wallsMm: { "STD": 9.53, "XS": 12.70, "40": 25.40 } },
];

export interface PipeSectionGeometry {
  odMm: number;
  wallMm: number;
  idMm: number;
  dOverT: number;
  flowAreaM2: number;
  metalAreaM2: number;
  momentOfInertiaM4: number;
}

export function lookupPipeSchedule(
  npsLabel: string,
  schedule: string
): { odMm: number; wallMm: number } | null {
  const cleanNps = npsLabel.replace(/[^0-9.]/g, "");
  const cleanSch = schedule.replace(/^sch\s*/i, "").trim().toUpperCase();
  const row = ASME_PIPE_SCHEDULES.find((r) => r.nps === cleanNps);
  if (!row) return null;
  const wall = row.wallsMm[cleanSch] ?? row.wallsMm["40"] ?? row.wallsMm["STD"];
  return wall ? { odMm: row.odMm, wallMm: wall } : null;
}

export function computePipeSection(odMm: number, wallMm: number): PipeSectionGeometry {
  const od = Math.max(1e-3, odMm);
  const t = Math.min(od * 0.45, Math.max(1e-3, wallMm));
  const id = Math.max(1e-3, od - 2 * t);
  const ro = (od * 0.001) * 0.5;
  const ri = (id * 0.001) * 0.5;
  return {
    odMm: od,
    wallMm: t,
    idMm: id,
    dOverT: od / t,
    flowAreaM2: Math.PI * ri * ri,
    metalAreaM2: Math.PI * (ro * ro - ri * ri),
    momentOfInertiaM4: (Math.PI / 4) * (Math.pow(ro, 4) - Math.pow(ri, 4)),
  };
}
