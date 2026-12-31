import type {DirectCylinderHarmonicSpec,DirectCylinderHarmonicResult} from "@g3d/core-contracts";
/** Parametric smooth cylinder control with explicit plane-strain axial restraint and
 * three compatible tangential conditions removing rigid in-plane motion. */
export function buildCylinderHarmonicMesh(s:DirectCylinderHarmonicSpec){
 const {outerDiameterMm:od,wallThicknessMm:t,lengthM:L,youngsModulusPa:E,poissonsRatio:nu,densityKgM3:rho,
  frequencyHz:f,lossFactor:eta,pressureRealPa:pr,pressureImagPa:pi,circumferentialOrder:order,circumferenceCells:nc,axialCells:nz}=s;
 if(!s.sourceId.trim()||!s.reviewConfirmed||![od,t,L,E,nu,rho,f,eta,pr,pi,nc,nz,order].every(Number.isFinite)||od<=2*t||t<=0||od/t<40||L<=0||E<=0||nu<0||nu>=.5||rho<=0||f<0||eta<0||eta>.5||
  ![0,2,4,6].includes(order)||!Number.isInteger(nc)||nc<24||nc>96||nc%4!==0||nc<12*order||!Number.isInteger(nz)||nz<2||nz>12||nc*(nz+1)>1600)
   throw Error("Reviewed thin smooth cylinder, explicit source/material, valid order and mesh required (≥12 cells per circumferential wave).");
 const r=(od-t)/2000,tM=t/1000,nodes:number[]=[],quads:number[]=[],supports:{node_index:number;fixed_dofs:boolean[]}[]=[],real:number[]=[],imag:number[]=[];
 for(let j=0;j<=nz;j++)for(let i=0;i<nc;i++){
  const a=2*Math.PI*i/nc,id=j*nc+i;nodes.push(r*Math.cos(a),r*Math.sin(a),L*j/nz);
  supports.push({node_index:id,fixed_dofs:[j===0&&i===nc/4,j===0&&(i===0||i===nc/2),true,false,false,false]});
  if(j<nz){const b=j*nc+(i+1)%nc;quads.push(id,b,b+nc,id+nc);const sc=Math.cos(order*2*Math.PI*(i+.5)/nc);real.push(pr*sc);imag.push(pi*sc);}
 }
 return {node_coords:nodes,quad_conn:quads,elem_thickness_m:real.map(()=>tM),youngs_modulus_pa:E,poissons_ratio:nu,density_kg_m3:rho,supports,
  frequency_hz:f,loss_factor:eta,pressure_real_pa:real,pressure_imag_pa:imag};
}
export function solveDirectCylinderHarmonic(s:DirectCylinderHarmonicSpec):Promise<DirectCylinderHarmonicResult>{
 const mesh=buildCylinderHarmonicMesh(s);
 return new Promise((resolve,reject)=>{
  if(typeof Worker==="undefined"){reject(Error("Browser shell candidate worker unavailable."));return;}
  const worker=new Worker(new URL("./shellHarmonicCandidateWorker.ts",import.meta.url),{type:"module"});
  const timeout=setTimeout(()=>{worker.terminate();reject(Error("Direct shell candidate timed out."));},90000);
  worker.onerror=(e)=>{clearTimeout(timeout);worker.terminate();reject(Error(e.message));};
  worker.onmessage=e=>{clearTimeout(timeout);worker.terminate();if(e.data.error){reject(Error(e.data.error));return;}
   const a=e.data.result,nc=s.circumferenceCells,nz=s.axialCells,r=(s.outerDiameterMm-s.wallThicknessMm)/2000,z=Math.floor(nz/2),nodes=mesh.node_coords;let rr=0,ii=0;
   for(let i=0;i<nc;i++){const id=z*nc+i,c=Math.cos(s.circumferentialOrder*2*Math.PI*i/nc)*(s.circumferentialOrder===0?1:2);
    rr+=c*(a.real_u[id*6]*nodes[id*3]+a.real_u[id*6+1]*nodes[id*3+1])/r/nc;ii+=c*(a.imag_u[id*6]*nodes[id*3]+a.imag_u[id*6+1]*nodes[id*3+1])/r/nc;}
   if(![rr,ii,a.relative_equation_residual].every(Number.isFinite)||a.relative_equation_residual>1e-6){reject(Error("Direct shell result failed residual control."));return;}
   resolve({method:a.method,status:a.status,runtime:"ISOLATED_RUST_WASM",source:structuredClone(s),nodeCoordsM:nodes,quads:mesh.quad_conn,
    realU:a.real_u,imagU:a.imag_u,realTop:a.real_top,realBottom:a.real_bottom,imagTop:a.imag_top,imagBottom:a.imag_bottom,radialRealM:rr,radialImagM:ii,relativeEquationResidual:a.relative_equation_residual});
  };
  worker.postMessage(mesh);
 });
}
