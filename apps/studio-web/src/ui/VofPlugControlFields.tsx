import type {OpenFoamCaseSpec} from "@g3d/core-contracts";
type Vof=NonNullable<OpenFoamCaseSpec["vofPlugControl"]>;
export const VOF_PLUG_EXAMPLE:Vof={lengthM:.4,widthM:.04,nx:80,crossCells:4,startM:.1,endM:.2,dtS:.01,gasDensityKgM3:1.2,gasNuM2s:1.5e-5};
const fields=[["lengthM","Plug domain length (m)"],["widthM","Square cross-section (m)"],["nx","VOF axial cells"],["crossCells","VOF cells per cross-axis"],["startM","Plug start (m)"],["endM","Plug end (m)"],["dtS","VOF fixed step (s)"],["gasDensityKgM3","Gas density (kg/m³)"],["gasNuM2s","Gas viscosity (m²/s)"]] as const;
export function VofPlugControlFields({value,onChange}:{value:Vof;onChange:(v:Vof)=>void}){
 return <section aria-label="Prescribed 3D VOF plug control" className="col-span-2 space-y-1 border border-slate-700 p-2">
 <p>Periodic 3D box, slip walls, zero gravity/surface tension, explicit two-fluid plug advection. Reference control only; no physical slug formation or phase change. Set velocity, liquid properties and fixed step count below.</p>
 <div className="grid grid-cols-2 gap-1">{fields.map(([k,l])=><label key={k}>{l}<input aria-label={l} type="number" step="any" value={value[k]} onChange={e=>onChange({...value,[k]:Number(e.target.value)})} className="block w-full rounded bg-slate-950 p-1"/></label>)}</div>
 </section>;
}
