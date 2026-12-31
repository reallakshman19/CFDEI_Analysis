import type { UniformCylinderPsdSpec, UniformCylinderPsdResult } from "@g3d/core-contracts";

/** Uniform pressure, plane-strain breathing response of a thin, smooth cylinder.
 * The pressure PSD is a user-supplied source, NOT inferred from sound power.
 * All stresses share a phase. No local discontinuity stresses, FSI or fatigue.
 */
export function solveUniformCylinderPsd(spec: UniformCylinderPsdSpec): UniformCylinderPsdResult {
  const { outerDiameterMm: od, wallThicknessMm: t, youngsModulusPa: e, poissonsRatio: nu,
    densityKgM3: rho, dampingRatio: z, freqMinHz: lo, freqMaxHz: hi, pressurePsdPa2Hz: s } = spec;
  if (![od,t,e,nu,rho,z,lo,hi,s].every(Number.isFinite) || t<=0 || od<=2*t ||
      od/t<40 || e<=0 || rho<=0 || nu<0 || nu>=0.5 || z<0.002 || z>0.3 ||
      lo<0 || hi<=lo || s<=0 || !spec.sourceId.trim()) throw new Error("Review source and thin-cylinder domain (OD/t ≥ 40, damping 0.002–0.3).");
  const radius=(od-t)/2000, thick=t/1000;
  const fn=Math.sqrt(e/(rho*(1-nu*nu)))/(2*Math.PI*radius);
  const gain=radius/thick;
  // Integrate in frequency with dense partitions around the narrow resonance.
  // Segment boundaries are explicit, preventing false convergence from missing a peak.
  const bounds=[lo,hi,...Array.from({length:81},(_,i)=>fn*(1+(i-40)*z/4))]
    .filter(f=>f>=lo&&f<=hi).sort((a,b)=>a-b).filter((f,i,a)=>i===0||f>a[i-1]);
  const psd=(f:number)=>{const x=f/fn;return s*gain*gain/((1-x*x)**2+(2*z*x)**2);};
  const integrate=(n:number)=> {
    let sum=0;
    for(let j=1;j<bounds.length;j++){
      const a=bounds[j-1],h=(bounds[j]-a)/n;
      let v=psd(a)+psd(bounds[j]);
      for(let k=1;k<n;k++)v+=(k%2?4:2)*psd(a+k*h);
      sum+=v*h/3;
    }
    return sum;
  };
  let n=16, prev=integrate(n), current=integrate(n*2);
  let change=100*Math.abs(Math.sqrt(current/prev)-1);
  while(change>0.1&&n<4096){n*=2;prev=current;current=integrate(n*2);change=100*Math.abs(Math.sqrt(current/prev)-1);}
  if (![fn,gain,current,change].every(Number.isFinite)||!(current>0))throw new Error("Non-finite pressure response.");
  const hoop=Math.sqrt(current)/1e6;
  return {method:"REDUCED_ORDER_UNIFORM_CYLINDER_BREATHING",source:{...spec},breathingFrequencyHz:fn,
    staticHoopGainPaPerPa:gain,pressureRmsPa:Math.sqrt(s*(hi-lo)),hoopStressRmsMpa:hoop,
    axialStressRmsMpa:nu*hoop,equivalentStressRmsMpa:hoop*Math.sqrt(1-nu+nu*nu),gridChangePct:change,
    integrationIntervals:(bounds.length-1)*n*2,status:change<=0.1?"COMPUTED_NOT_QUALIFIED":"HOLD_INTEGRATION"};
}
