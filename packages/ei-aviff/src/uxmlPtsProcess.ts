import type { FluidPhase, PipingSupportClass, UxmlDiagnostic } from "@g3d/core-contracts";
import { numOrNull, rec, strVal, type RawRecord } from "./uxmlModel";

export const PTS_SCREENING_UNRESOLVED = "PIPETOOLS_SCREENING_INPUTS_UNRESOLVED";
export const isPtsSourceAdapter = (c: RawRecord) => rec(c.rawAttributes).SOURCE === "pipetools-iso3d";

// NaN is an explicitly unknown display quantity (JSON null), not a physical zero.
// Source evidence retains the actual value/absence; EI screening must not consume it.
export function ptsProcessProjection(values: {
  phase: unknown; density: unknown; velocity: unknown; sound: unknown; pressurePa: unknown;
  viscosity?: unknown; supportClass?: unknown;
}, diagnostics: UxmlDiagnostic[], id: string) {
  const n = (raw: unknown, strictlyPositive = false) => {
    const value = numOrNull(raw);
    return value !== null && (strictlyPositive ? value > 0 : value >= 0) ? value : NaN;
  };
  const phase = strVal(values.phase).toLowerCase();
  const fluidPhase: FluidPhase = ["gas", "liquid", "two_phase"].includes(phase) ? phase as FluidPhase : "unknown";
  const fluidDensityKgM3 = n(values.density);
  const fluidVelocityMs = n(values.velocity);
  const speedOfSoundMs = n(values.sound, true);
  const operatingPressurePa = n(values.pressurePa);
  const unknown = [
    ...(fluidPhase === "unknown" ? ["phase"] : []),
    ...[["density",fluidDensityKgM3],["velocity",fluidVelocityMs],["sound speed",speedOfSoundMs],["pressure",operatingPressurePa]].filter(([,v])=>!Number.isFinite(v)).map(([k])=>k),
    ...(fluidDensityKgM3 === 0 ? ["dry contents: EI fluid screening not applicable"] : []),
  ];
  if (unknown.length) diagnostics.push({severity:"warning",code:PTS_SCREENING_UNRESOLVED,recordId:id,
    message:`${id}: retained explicit source process; ${unknown.join(", ")} unresolved/not applicable. Geometry and original data available; EI screening not evaluated.`});
  const sc = strVal(values.supportClass).toLowerCase() as PipingSupportClass;
  const explicitSupport = ["stiff","medium_stiff","medium","flexible"].includes(sc) ? sc : null;
  const mu = n(values.viscosity,true);
  return {fluidPhase,fluidDensityKgM3,fluidVelocityMs,speedOfSoundMs,operatingPressurePa,
    fluidViscosityPaS:Number.isFinite(mu)?mu:undefined,explicitSupport};
}
