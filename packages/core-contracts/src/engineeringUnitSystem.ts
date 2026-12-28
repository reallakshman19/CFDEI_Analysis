export type EngineeringUnitSystem = "SI_MPA" | "METRIC_BAR" | "US_CUSTOMARY";

export interface EngineeringUnitLabels {
  systemName: string;
  lengthSmall: string;
  lengthLarge: string;
  pressure: string;
  stress: string;
  modulus: string;
  temperature: string;
  deltaTemp: string;
  force: string;
  moment: string;
  velocity: string;
  density: string;
  massFlow: string;
  volFlow: string;
  alpha: string;
}

const LABELS: Record<EngineeringUnitSystem, EngineeringUnitLabels> = {
  SI_MPA: {
    systemName: "SI (mm, MPa, °C, kN)",
    lengthSmall: "mm",
    lengthLarge: "m",
    pressure: "MPa",
    stress: "MPa",
    modulus: "GPa",
    temperature: "°C",
    deltaTemp: "Δ°C",
    force: "kN",
    moment: "kN·m",
    velocity: "m/s",
    density: "kg/m³",
    massFlow: "kg/s",
    volFlow: "m³/s",
    alpha: "µm/m·°C",
  },
  METRIC_BAR: {
    systemName: "Process Metric (mm, bar, MPa, °C, kN)",
    lengthSmall: "mm",
    lengthLarge: "m",
    pressure: "bar",
    stress: "MPa",
    modulus: "GPa",
    temperature: "°C",
    deltaTemp: "Δ°C",
    force: "kN",
    moment: "kN·m",
    velocity: "m/s",
    density: "kg/m³",
    massFlow: "kg/s",
    volFlow: "m³/s",
    alpha: "µm/m·°C",
  },
  US_CUSTOMARY: {
    systemName: "US Customary (in, psi, ksi, °F, lbf)",
    lengthSmall: "in",
    lengthLarge: "ft",
    pressure: "psi",
    stress: "ksi",
    modulus: "Msi",
    temperature: "°F",
    deltaTemp: "Δ°F",
    force: "lbf",
    moment: "ft·lbf",
    velocity: "ft/s",
    density: "lb/ft³",
    massFlow: "lb/hr",
    volFlow: "gpm",
    alpha: "µin/in·°F",
  },
};

export function getUnitLabels(sys: EngineeringUnitSystem): EngineeringUnitLabels {
  return LABELS[sys];
}

// --- Conversions: SI canonical (m, Pa, C, N, N*m, m/s, kg/m^3, kg/s, m^3/s, 1/K) <-> Display ---

export function lengthMToDisplaySmall(m: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? m / 0.0254 : m * 1000;
}
export function displaySmallToLengthM(val: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? val * 0.0254 : val * 0.001;
}

export function lengthMToDisplayLarge(m: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? m / 0.3048 : m;
}
export function displayLargeToLengthM(val: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? val * 0.3048 : val;
}

export function pressurePaToDisplay(pa: number, sys: EngineeringUnitSystem): number {
  if (sys === "US_CUSTOMARY") return pa / 6894.757293168;
  if (sys === "METRIC_BAR") return pa / 1e5;
  return pa / 1e6;
}
export function displayToPressurePa(val: number, sys: EngineeringUnitSystem): number {
  if (sys === "US_CUSTOMARY") return val * 6894.757293168;
  if (sys === "METRIC_BAR") return val * 1e5;
  return val * 1e6;
}

export function stressPaToDisplay(pa: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? pa / 6.894757293168e6 : pa / 1e6;
}
export function displayToStressPa(val: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? val * 6.894757293168e6 : val * 1e6;
}

export function modulusPaToDisplay(pa: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? pa / 6.894757293168e9 : pa / 1e9;
}

export function tempCToDisplay(c: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? c * 1.8 + 32 : c;
}
export function displayToTempC(val: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? (val - 32) / 1.8 : val;
}

export function deltaTempCToDisplay(dC: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? dC * 1.8 : dC;
}
export function displayToDeltaTempC(val: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? val / 1.8 : val;
}

export function forceNToDisplay(n: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? n / 4.4482216152605 : n / 1000;
}
export function displayToForceN(val: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? val * 4.4482216152605 : val * 1000;
}

export function momentNmToDisplay(nm: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? nm / 1.3558179483314 : nm / 1000;
}

export function velocityMsToDisplay(ms: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? ms / 0.3048 : ms;
}

export function densityKgM3ToDisplay(kgM3: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? kgM3 / 16.01846337 : kgM3;
}

export function massFlowKgSToDisplay(kgS: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? kgS * 7936.64143866 : kgS;
}

export function alphaPerCToDisplay(alphaPerC: number, sys: EngineeringUnitSystem): number {
  return sys === "US_CUSTOMARY" ? (alphaPerC / 1.8) * 1e6 : alphaPerC * 1e6;
}

// --- Formatted String Helpers ---

export function fmtPressure(pa: number, sys: EngineeringUnitSystem, decimals = 2): string {
  return `${pressurePaToDisplay(pa, sys).toFixed(decimals)} ${LABELS[sys].pressure}`;
}
export function fmtStress(pa: number, sys: EngineeringUnitSystem, decimals = 1): string {
  return `${stressPaToDisplay(pa, sys).toFixed(decimals)} ${LABELS[sys].stress}`;
}
export function fmtForce(n: number, sys: EngineeringUnitSystem, decimals = 1): string {
  return `${forceNToDisplay(n, sys).toFixed(decimals)} ${LABELS[sys].force}`;
}
export function fmtMoment(nm: number, sys: EngineeringUnitSystem, decimals = 2): string {
  return `${momentNmToDisplay(nm, sys).toFixed(decimals)} ${LABELS[sys].moment}`;
}
export function fmtTemp(c: number, sys: EngineeringUnitSystem, decimals = 1): string {
  return `${tempCToDisplay(c, sys).toFixed(decimals)} ${LABELS[sys].temperature}`;
}
export function fmtLengthSmall(m: number, sys: EngineeringUnitSystem, decimals = 2): string {
  return `${lengthMToDisplaySmall(m, sys).toFixed(decimals)} ${LABELS[sys].lengthSmall}`;
}
export function fmtModulus(pa: number, sys: EngineeringUnitSystem, decimals = 1): string {
  return `${modulusPaToDisplay(pa, sys).toFixed(decimals)} ${LABELS[sys].modulus}`;
}
