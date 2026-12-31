import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
type Settings=NonNullable<OpenFoamCaseSpec["stratifiedSlugControl"]>;
export const WASP_SLUG_EXAMPLE:Settings={
 lengthM:8,diameterM:.078,axialCells:160,sectionCells:6,radialCells:4,superficialLiquidMs:.611,
 superficialGasMs:4.64,gasDensityKgM3:1.18,gasNuM2s:1.83e-5/1.18,surfaceTensionNm:.037,
 durationS:8,maxDtS:.002,perturbationMs:0,
};
export const WASP_SLUG_SETTINGS={stratifiedSlugControl:WASP_SLUG_EXAMPLE,solver:"interFoam",turbulence:"kOmegaSST",
 inletVelocityMs:[5.251,0,0],kinematicViscosityM2s:.00098/997.1,fluidDensityKgM3:997.1} satisfies Partial<OpenFoamCaseSpec>;
const fields=[
 ["lengthM","Slug test length (m)"],["diameterM","Slug test ID (m)"],["axialCells","Slug axial cells"],
 ["sectionCells","Slug section cells (even)"],["radialCells","Slug radial cells"],
 ["superficialLiquidMs","Liquid superficial velocity (m/s)"],["superficialGasMs","Gas superficial velocity (m/s)"],
 ["gasDensityKgM3","Gas density (kg/m³)"],["gasNuM2s","Gas kinematic viscosity (m²/s)"],
 ["surfaceTensionNm","Interface surface tension (N/m)"],["durationS","Slug duration (s)"],
 ["maxDtS","Slug maximum step (s)"],["perturbationMs","Optional initial transverse velocity seed (m/s)"],
] as const;
export function StratifiedSlugControlFields({value,onChange}:{value:Settings;onChange:(v:Settings)=>void}){
 return <section aria-label="Natural stratified slug generation candidate" className="col-span-2 space-y-2 border border-slate-700 p-2">
 <p>Full circular 3D interFoam RANS/VOF. Water enters the lower half; air enters the upper half. Gravity, surface tension, separate phase velocity and flat initial layers, no prescribed plug. Optional seed changes velocity only.</p>
 <p className="text-amber-300">WASP source: 78 mm ID, 37 m, 300 s observations. This bounded case is a numerical candidate; physical onset/frequency, force and fatigue are HOLD. Export-only: run blockMesh, checkMesh, setFields, then interFoam using Allrun. Live daemon held.</p>
 <p className="text-slate-400">Use the phase controls below; generic inlet speed, snappy/prism, pressure and maximum-iteration controls are not used by this case. Fluid density and viscosity describe water.</p>
 <a href="https://doi.org/10.25560/25748" target="_blank" rel="noreferrer" className="underline">WASP independent source, Lu (2015), Ch.3</a>
 <div className="grid grid-cols-2 gap-1">{fields.map(([k,l])=><label key={k}>{l}<input aria-label={l} type="number" step="any" value={value[k]} onChange={e=>onChange({...value,[k]:Number(e.target.value)})} className="block w-full bg-slate-950 rounded p-1"/></label>)}</div>
 </section>;
}
