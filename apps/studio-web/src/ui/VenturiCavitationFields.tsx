import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
type Venturi=NonNullable<OpenFoamCaseSpec["cavitationVenturi"]>;
export const VENTURI_EXAMPLE:Venturi={regime:"bubbly",sectionCells:4,radialCells:2,axialCells:96,durationS:.06,maxDtS:.000025,vapourPressurePa:2339};
export const VENTURI_SPEC:Partial<OpenFoamCaseSpec>={cavitationVenturi:VENTURI_EXAMPLE,solver:"interPhaseChangeFoam",turbulence:"kOmegaSST",fluidDensityKgM3:997,kinematicViscosityM2s:1.004e-6,inletVelocityMs:[13.7*(.01667/.05)**2,0,0]};
const fields=[["sectionCells","O-grid section cells"],["radialCells","O-grid radial cells"],["axialCells","Axial cell target"],["durationS","Duration (s)"],["maxDtS","Maximum dt (s)"],["vapourPressurePa","Absolute vapour pressure (Pa)"]] as const;
export function VenturiCavitationFields({value,onChange}:{value:Venturi;onChange:(v:Venturi)=>void}){
 return <section aria-label="3D venturi cavitation FVM" className="col-span-2 space-y-1 border border-slate-700 p-2">
 <p>Isothermal incompressible Schnerr–Sauer cavitation: explicit 360° O-grid, liquid inlet, absolute outlet pressure. The solver generates vapour; no imposed cavity. Export only. Acoustic collapse, thermal flashing and inception validation remain held.</p>
 <label>Source case<select aria-label="Venturi source case" value={value.regime} onChange={e=>onChange({...value,regime:e.target.value as Venturi["regime"]})}><option value="bubbly">Jahangir σ≈0.4 — 13.7 m/s, 40 kPa abs</option><option value="reentrant">Jahangir σ≈1 — 13.5 m/s, 90 kPa abs</option><option value="liquid">High-pressure numerical control — 300 kPa abs</option></select></label>
 <label>Alpha numerical method<select aria-label="Alpha numerical method" value={value.alphaNumericalMode??"SCALED_DEFAULT"} onChange={e=>onChange({...value,alphaNumericalMode:e.target.value as Venturi["alphaNumericalMode"]})}><option value="SCALED_DEFAULT">Scaled residual · existing default</option><option value="RAW_L1_LIMITER8">Raw L1 balance · 8 limiter iterations (candidate)</option></select></label>
 {value.alphaNumericalMode==="RAW_L1_LIMITER8"&&<p>Candidate: implicit corrected MULES; raw balance 1e−10 m³/s, no phase clipping, independent mesh-scaled residual and phase bounds must pass. Physical cavitation remains unqualified.</p>}
 <div className="grid grid-cols-2 gap-1">{fields.map(([k,l])=><label key={k}>{l}<input aria-label={l} type="number" step="any" value={value[k]} onChange={e=>onChange({...value,[k]:Number(e.target.value)})} className="block w-full rounded bg-slate-950 p-1"/></label>)}</div>
 <label><input type="checkbox" checked={value.pressureHistoryIntervalS!==undefined} onChange={e=>onChange({...value,pressureHistoryIntervalS:e.target.checked ? .001 : undefined})}/> Record signed wall pressure history (candidate, not measured forces)</label>
 {value.pressureHistoryIntervalS!==undefined&&<label>Wall history output interval (s)<input aria-label="Wall history output interval (s)" type="number" step="any" value={value.pressureHistoryIntervalS} onChange={e=>onChange({...value,pressureHistoryIntervalS:Number(e.target.value)})}/><span>Pressure referenced to outlet; not net operating pressure, no viscous traction.</span></label>}
 <p>Geometry: ID 50 mm, throat 16.67 mm, half-angles 18° / 8°. Explicit assumed water properties/nucleation and inlet profile; source comparison is not yet a qualification.</p>
 <a href="https://doi.org/10.4121/uuid:1c4fdb71-94ed-4e24-a80e-2fec718c78c1" target="_blank" rel="noreferrer">Measured CT reference</a>
 </section>;
}
