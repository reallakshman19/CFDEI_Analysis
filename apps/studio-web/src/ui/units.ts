import type { DisplayUnit } from "@g3d/core-contracts";

const METERS_PER_UNIT: Record<DisplayUnit, number> = {
  m: 1,
  cm: 0.01,
  mm: 0.001,
  in: 0.0254,
};

export function metersToDisplay(meters: number, unit: DisplayUnit): number {
  return meters / METERS_PER_UNIT[unit];
}

export function displayToMeters(val: number, unit: DisplayUnit): number {
  return val * METERS_PER_UNIT[unit];
}

export function formatLength(meters: number, unit: DisplayUnit, decimals = 2): string {
  return `${metersToDisplay(meters, unit).toFixed(decimals)} ${unit}`;
}

export function unitStepMeters(unit: DisplayUnit): number {
  if (unit === "mm") return 0.001;
  if (unit === "cm") return 0.01;
  if (unit === "in") return 0.00635; // 1/4 inch
  return 0.1;
}
