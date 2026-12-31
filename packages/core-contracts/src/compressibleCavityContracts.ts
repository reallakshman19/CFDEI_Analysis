/** Bounded symmetry controls, not a venturi-cavitation or structural pressure-load model. */
export interface BarotropicCavityMaterial {
 liquidDensityKgM3:number; vaporDensityKgM3:number; vaporPressurePa:number;
 liquidSoundMs:number; mixtureSoundMs:number;
}
export interface RadialCollapseControlSpec {
 kind:"RADIAL_CAVITY"; material:BarotropicCavityMaterial;
 initialRadiusM:number; ambientPressurePa:number; cellsPerRadius:number; cfl:number;
}
export interface PlanarCondensationControlSpec {
 kind:"PLANAR_FRONT"; material:BarotropicCavityMaterial;
 lengthM:number; initialFrontM:number; preVoid:number; postVoid:number; cells:number; cfl:number;
}
export type CompressibleCavityControlSpec=RadialCollapseControlSpec|PlanarCondensationControlSpec;
export interface CompressibleCavityControlReceipt {
 method:"SYMMETRY_BAROTROPIC_CONSERVATIVE_FVM";
 status:"WITHIN_CONTROL_ONLY"|"HOLD_CONTROL_DISCREPANCY"|"EXPLORATORY_COLLAPSE_HOLD";
 source:CompressibleCavityControlSpec; cells:number; steps:number; maxCFL:number;
 massClosureRelative:number; momentumClosureRelative:number; probesM:number[];
 history:{timeS:number; absolutePressurePa:number[]; vaporFraction:number[]; radiusM:number|null; frontM:number|null}[];
 reference:{method:string; expected:number[]; calculated:number[]; errorPct:number[]; quantity:string};
 radiusComparison?:{timeS:number; rayleighRadiusM:number; calculatedRadiusM:number; errorPct:number}[];
 limitations:string[];
}
