import type {WetStraightPipeSettings,WetStraightPipeReceipt} from "@g3d/core-contracts";
export function prepareWetStraightPipe(s:WetStraightPipeSettings){
 const {lengthM:L,innerDiameterM:di,thicknessM:t,youngsModulusPa:E,poissonsRatio:nu,steelDensityKgM3:rho,fluidDensityKgM3:rf,axialElements:n,circumferentialElements:m}=s;
 if(!s.reviewConfirmed||!s.massEvidenceRef?.trim()||![L,di,t,E,rho,rf].every(v=>Number.isFinite(v)&&v>0)||!Number.isFinite(nu)||nu<0||nu>=.5||!Number.isInteger(n)||n<16||n>96||!Number.isInteger(m)||m<16||m>48||m%4!==0||(n+1)*m>2200||t/(di+t)>.05||L/(di+2*t)<20)throw Error("Review fully filled thin, slender straight cantilever mass; use 16–96 axial and 16–48 circumferential elements, at most 2200 nodes.");
 const D=di+2*t,R=(di+t)/2,A=Math.PI*(D*D-di*di)/4,Af=Math.PI*di*di/4,I=Math.PI*(D**4-di**4)/64;
 const steelMassKg=rho*A*L,fluidMassKg=rf*Af*L,equivalentDensityKgM3=rho+rf*Af/A;
 const handDryHz=1.875104068711961**2/(2*Math.PI*L**2)*Math.sqrt(E*I/(rho*A)),handWetHz=handDryHz*Math.sqrt(steelMassKg/(steelMassKg+fluidMassKg));
 const node_coords:number[]=[],quad_conn:number[]=[],supports:{node_index:number;fixed_dofs:boolean[]}[]=[];
 for(let i=0;i<=n;i++)for(let j=0;j<m;j++){const a=2*Math.PI*j/m;node_coords.push(i*L/n,R*Math.cos(a),R*Math.sin(a));if(i===0)supports.push({node_index:j,fixed_dofs:[true,true,true,true,true,true]});}
 // Circumferential tangent × axial tangent points outward.
 for(let i=0;i<n;i++)for(let j=0;j<m;j++){const k=(j+1)%m;quad_conn.push(i*m+j,i*m+k,(i+1)*m+k,(i+1)*m+j);}
 const dry={node_coords,quad_conn,thickness_m:t,youngs_modulus_pa:E,poissons_ratio:nu,density_kg_m3:rho,supports,num_modes:2,max_iterations:140,rel_tol:s.candidateFormulation?1e-8:1e-12};
 const bn=s.candidateFormulation?n:Math.min(n,40),beamDry={nodes_m:Array.from({length:bn+1},(_,i)=>[L*i/bn,0,0]),segments:Array.from({length:bn},(_,i)=>({start_node:i,end_node:i+1,outer_diameter_mm:D*1000,wall_thickness_mm:t*1000,bend_radius_m:null})),supports:[{node_index:0,fixed_dofs:[true,true,true,true,true,true]}],youngs_modulus_pa:E,poissons_ratio:nu,metal_density_kg_m3:rho,fluid_density_kg_m3:0,num_modes:2};
 return {beamDry,beamWet:{...beamDry,fluid_density_kg_m3:rf},dry,wet:{...dry,density_kg_m3:equivalentDensityKgM3},steelMassKg,fluidMassKg,equivalentDensityKgM3,handDryHz,handWetHz};
}
type Mode={frequency_hz:number;residual_norm:number};type Summary={modes:Mode[];converged:boolean;total_mass_kg:number};
function run(config:unknown,beam=false,candidate=false):Promise<Summary>{
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL("./dynamicShellModalWorker.ts",import.meta.url),{type:"module"}),timer=setTimeout(()=>{w.terminate();reject(Error("Wet modal timeout"));},120000);
  w.onerror=e=>{clearTimeout(timer);w.terminate();reject(Error(e.message))};
  w.onmessage=e=>{clearTimeout(timer);w.terminate();if(e.data.error)reject(Error(e.data.error));else resolve(e.data.result as Summary)};w.postMessage(beam?{wetBeamConfig:config,candidate}:{wetShellConfig:config,candidate});
 });
}
export function assembleWetStraightPipeReceipt(s:WetStraightPipeSettings,p:ReturnType<typeof prepareWetStraightPipe>,a:Summary,b:Summary,ba:Summary,bb:Summary):WetStraightPipeReceipt{
 for(const r of [a,b])if(!Number.isFinite(r.total_mass_kg)||r.total_mass_kg<=0||r.modes.length!==2||r.modes.some(m=>!Number.isFinite(m.frequency_hz)||m.frequency_hz<=0||!Number.isFinite(m.residual_norm)||m.residual_norm<0))throw Error("Invalid wet/dry modal result");
 for(const r of [ba,bb])if(!Number.isFinite(r.total_mass_kg)||r.total_mass_kg<=0||r.modes.length!==2||r.modes.some(m=>!Number.isFinite(m.frequency_hz)||m.frequency_hz<=0))throw Error("Invalid beam control result");
 const {steelMassKg,fluidMassKg,equivalentDensityKgM3,handDryHz,handWetHz}=p;
 const err=(f:number,ref:number)=>100*Math.abs(f-ref)/ref,bd=err(ba.modes[0].frequency_hz,handDryHz),bw=err(bb.modes[0].frequency_hz,handWetHz);
 const allBeam=[...ba.modes.map(m=>err(m.frequency_hz,handDryHz)),...bb.modes.map(m=>err(m.frequency_hz,handWetHz)),err(ba.total_mass_kg,steelMassKg),err(bb.total_mass_kg,steelMassKg+fluidMassKg)];
 const beam:WetStraightPipeReceipt["beam"]={method:s.candidateFormulation?"TIMOSHENKO_COMPLIANCE_LOW_MODE_CANDIDATE":"TIMOSHENKO_3D_BEAM_FEA",elements:p.beamDry.segments.length,dryModesHz:ba.modes.map(m=>m.frequency_hz),wetModesHz:bb.modes.map(m=>m.frequency_hz),dryMassKg:ba.total_mass_kg,wetMassKg:bb.total_mass_kg,dryErrorPct:bd,wetErrorPct:bw,status:Math.max(...allBeam)<=5?"WITHIN_ANALYTIC_CONTROL":"HOLD_BEAM_DIFFERENCE"};
 return {beam,shellStatus:Math.max(...a.modes.map(m=>err(m.frequency_hz,handDryHz)),...b.modes.map(m=>err(m.frequency_hz,handWetHz)))<=5&&a.converged&&b.converged&&Math.max(err(a.total_mass_kg,steelMassKg),err(b.total_mass_kg,steelMassKg+fluidMassKg))<=1&&Math.max(...a.modes.map(m=>m.residual_norm),...b.modes.map(m=>m.residual_norm))<=1e-6?"WITHIN_ANALYTIC_CONTROL":"HOLD_SHELL_DIFFERENCE",method:s.candidateFormulation?"MITC4_OBJECTIVE_DRILLING_EQUIVALENT_FLUID_MASS":"MITC4_EQUIVALENT_DISTRIBUTED_FLUID_MASS",status:"HOLD_GENERAL_FSI_AND_PHYSICAL_DAMPING",settings:s,steelMassKg,fluidMassKg,equivalentDensityKgM3,handDryHz,handWetHz,dryShellMassKg:a.total_mass_kg,wetShellMassKg:b.total_mass_kg,dryModesHz:a.modes.map(m=>m.frequency_hz),wetModesHz:b.modes.map(m=>m.frequency_hz),dryConverged:a.converged,wetConverged:b.converged,maxResidual:Math.max(...a.modes.map(m=>m.residual_norm),...b.modes.map(m=>m.residual_norm)),firstWetVsHandPct:100*Math.abs(b.modes[0].frequency_hz-handWetHz)/handWetHz,firstDryVsHandPct:100*Math.abs(a.modes[0].frequency_hz-handDryHz)/handDryHz,limitations:["Equivalent isotropic shell density adds fluid translational mass and approximates rotary inertia; exact annular/filled mass hand reference, polygonal shell mesh.","Straight slender fully filled cantilever first bending control only; not applied to imported curved pipe, partially filled flow or acoustic modes.","No measured damping, fluid slosh, pressure coupling, general FSI or design qualification."]};
}
export async function solveWetStraightPipeModal(s:WetStraightPipeSettings){const p=prepareWetStraightPipe(s);return assembleWetStraightPipeReceipt(s,p,await run(p.dry,false,s.candidateFormulation),await run(p.wet,false,s.candidateFormulation),await run(p.beamDry,true,s.candidateFormulation),await run(p.beamWet,true,s.candidateFormulation));}
