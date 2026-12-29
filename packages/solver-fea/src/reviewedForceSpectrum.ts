import type {ReviewedForceHistorySpec,ReviewedForceSpectrumResult} from "@g3d/core-contracts";
type V3=[number,number,number];
const pairs=[[0,1],[0,2],[1,2]] as const;
const sum3=():V3=>[0,0,0];
function fft(input:Float64Array){
  const n=input.length,re=Float64Array.from(input),im=new Float64Array(n);
  for(let i=1,j=0;i<n;i++){
    let bit=n>>1;while(j&bit){j^=bit;bit>>=1;}j^=bit;
    if(i<j){const x=re[i];re[i]=re[j];re[j]=x;}
  }
  for(let len=2;len<=n;len*=2)for(let i=0;i<n;i+=len)for(let j=0;j<len/2;j++){
    const a=i+j,b=a+len/2,angle=-2*Math.PI*j/len,cs=Math.cos(angle),sn=Math.sin(angle);
    const x=re[b]*cs-im[b]*sn,y=re[b]*sn+im[b]*cs;
    re[b]=re[a]-x;im[b]=im[a]-y;re[a]+=x;im[a]+=y;
  }
  return {re,im};
}
/** Exact uniform sample clock, coherent signed force vectors and energy-normalized one-sided
 * Welch estimates. Never interpolates, truncates, pads or invents missing samples. */
export function solveReviewedForceSpectrum(s:ReviewedForceHistorySpec):ReviewedForceSpectrumResult{
  const {samples,segmentSamples:n,overlapSamples:o}=s;
  if(!s.sourceId.trim()||!s.frameId.trim()||!s.pointOrPatchId.trim()||!s.antiAliasAndFullRecordReviewed||
    !Number.isInteger(n)||n<16||n>4096||(n&(n-1))!==0||!(o===0||o===n/2)||samples.length<n||
    samples.length>262144||(samples.length-n)%(n-o)!==0)throw Error("Reviewed untruncated synchronous force source, power-of-two segment and complete Welch partition required.");
  const t0=samples[0].timeS,dt=(samples.at(-1)!.timeS-t0)/(samples.length-1);
  if(!Number.isFinite(dt)||dt<=0||samples.some((p,i)=>!Number.isFinite(p.timeS)||p.forceN.length!==3||
    !p.forceN.every(Number.isFinite)||i>0&&p.timeS<=samples[i-1].timeS||
    Math.abs(p.timeS-(t0+i*dt))>Math.max(1e-12,dt*1e-5)))throw Error("Sample clock must be strictly increasing and uniform, without time gaps or non-finite forces.");
  const fs=1/dt,df=fs/n,window=Float64Array.from({length:n},(_,i)=>.5*(1-Math.cos(2*Math.PI*i/n))),w2=window.reduce((a,b)=>a+b*b,0);
  const count=1+(samples.length-n)/(n-o),variance=sum3();
  const bins=Array.from({length:n/2+1},(_,i)=>({frequencyHz:i*df,autoN2Hz:sum3(),crossRealN2Hz:sum3(),crossImagN2Hz:sum3(),coherence:[null,null,null] as [number|null,number|null,number|null]}));
  for(let start=0;start<=samples.length-n;start+=n-o){
    const mean=sum3();for(let j=0;j<n;j++)for(let k=0;k<3;k++)mean[k]+=samples[start+j].forceN[k]/n;
    const spectra=[0,1,2].map(k=>{
      const v=Float64Array.from({length:n},(_,j)=>(samples[start+j].forceN[k]-mean[k])*window[j]);
      variance[k]+=v.reduce((a,b)=>a+b*b,0)/(count*w2);
      return fft(v);
    });
    for(let i=0;i<bins.length;i++){
      const scale=(i===0||i===n/2?1:2)/(fs*w2*count),b=bins[i];
      for(let k=0;k<3;k++){const x=spectra[k];b.autoN2Hz[k]+=scale*(x.re[i]**2+x.im[i]**2);}
      pairs.forEach(([j,k],p)=>{const x=spectra[j],y=spectra[k];b.crossRealN2Hz[p]+=scale*(x.re[i]*y.re[i]+x.im[i]*y.im[i]);b.crossImagN2Hz[p]+=scale*(x.im[i]*y.re[i]-x.re[i]*y.im[i]);});
    }
  }
  const integrated=sum3(),peak=sum3();for(const b of bins)for(let k=0;k<3;k++)peak[k]=Math.max(peak[k],b.autoN2Hz[k]);
  for(const b of bins){
    for(let k=0;k<3;k++)integrated[k]+=b.autoN2Hz[k]*df;
    pairs.forEach(([j,k],p)=>{const den=b.autoN2Hz[j]*b.autoN2Hz[k];if(count>1&&den>0&&b.autoN2Hz[j]>peak[j]*1e-14&&b.autoN2Hz[k]>peak[k]*1e-14)b.coherence[p]=Math.min(1,(b.crossRealN2Hz[p]**2+b.crossImagN2Hz[p]**2)/den);});
  }
  const error=Math.max(...variance.map((v,k)=>Math.abs(v-integrated[k])/Math.max(1e-30,v)));
  if(![...variance,...integrated,error].every(Number.isFinite)||error>1e-9)throw Error("Spectrum energy reconciliation failed.");
  return {method:"SYNCHRONOUS_SIGNED_WELCH_FORCE_CSD",status:"HOLD_STRUCTURAL_TRANSFER",source:JSON.parse(JSON.stringify(s)),sampleRateHz:fs,
    frequencyResolutionHz:df,segmentCount:count,windowedVarianceN2:variance,integratedAutoPsdN2:integrated,relativeParsevalError:error,bins};
}
