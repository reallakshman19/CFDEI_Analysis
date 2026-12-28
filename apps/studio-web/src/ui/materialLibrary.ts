import type { MaterialSpec } from "@g3d/core-contracts";

export const MATERIAL_PRESETS: ReadonlyArray<MaterialSpec> = [
  {
    id: "mat_al_6061_t6", name: "6061-T6 Aluminum", baseColorHex: "#9aa5b1", metallic: 0.72, roughness: 0.34, opacity: 1,
    engineering: { youngsModulusPa: 68.9e9, poissonsRatio: 0.33, densityKgM3: 2700, yieldStrengthPa: 276e6, thermalConductivityWmK: 167, thermalExpansionCoeff: 23.1e-6 },
  },
  {
    id: "mat_steel_a36", name: "A36 Mild Steel", baseColorHex: "#6f7782", metallic: 0.8, roughness: 0.42, opacity: 1,
    engineering: { youngsModulusPa: 200e9, poissonsRatio: 0.26, densityKgM3: 7850, yieldStrengthPa: 250e6, thermalConductivityWmK: 50, thermalExpansionCoeff: 12.0e-6 },
  },
  {
    id: "mat_ss_304", name: "304 Stainless Steel", baseColorHex: "#b7c0c8", metallic: 0.85, roughness: 0.28, opacity: 1,
    engineering: { youngsModulusPa: 193e9, poissonsRatio: 0.29, densityKgM3: 8000, yieldStrengthPa: 215e6, thermalConductivityWmK: 16.2, thermalExpansionCoeff: 17.3e-6 },
  },
  {
    id: "mat_pla_fdm", name: "PLA (FDM Printed)", baseColorHex: "#38bdf8", metallic: 0.05, roughness: 0.52, opacity: 1,
    engineering: { youngsModulusPa: 3.1e9, poissonsRatio: 0.36, densityKgM3: 1240, yieldStrengthPa: 50e6, thermalConductivityWmK: 0.13, thermalExpansionCoeff: 68e-6, isAnisotropicFdm: true, zAxisStrengthFactor: 0.6 },
  },
  {
    id: "mat_petg_fdm", name: "PETG (FDM Printed)", baseColorHex: "#f59e0b", metallic: 0.05, roughness: 0.4, opacity: 1,
    engineering: { youngsModulusPa: 2.1e9, poissonsRatio: 0.38, densityKgM3: 1270, yieldStrengthPa: 45e6, thermalConductivityWmK: 0.19, thermalExpansionCoeff: 60e-6, isAnisotropicFdm: true, zAxisStrengthFactor: 0.7 },
  },
  {
    id: "mat_abs_fdm", name: "ABS (FDM Printed)", baseColorHex: "#cbd5e1", metallic: 0.05, roughness: 0.48, opacity: 1,
    engineering: { youngsModulusPa: 2.2e9, poissonsRatio: 0.35, densityKgM3: 1040, yieldStrengthPa: 40e6, thermalConductivityWmK: 0.17, thermalExpansionCoeff: 74e-6, isAnisotropicFdm: true, zAxisStrengthFactor: 0.62 },
  },
  {
    id: "mat_pa12_sls", name: "Nylon PA12 (SLS)", baseColorHex: "#e2e8f0", metallic: 0.02, roughness: 0.65, opacity: 1,
    engineering: { youngsModulusPa: 1.7e9, poissonsRatio: 0.39, densityKgM3: 1010, yieldStrengthPa: 48e6, thermalConductivityWmK: 0.24, thermalExpansionCoeff: 95e-6 },
  },
];

export function findMaterialPreset(id: string): MaterialSpec | undefined {
  return MATERIAL_PRESETS.find((m) => m.id === id);
}
