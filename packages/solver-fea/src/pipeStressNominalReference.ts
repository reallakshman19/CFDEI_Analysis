/** Nominal extreme fiber von Mises on an explicitly cold Euler-Bernoulli source chord. */
const poly=(c:number[],t:number)=>c.reduceRight((a,x)=>a*t+x,0),diff=(c:number[])=>c.slice(1).map((x,i)=>x*(i+1)),plus=(a:number[],b:number[])=>Array.from({length:Math.max(a.length,b.length)},(_,i)=>(a[i]??0)+(b[i]??0));
const mult=(a:number[],b:number[])=>{const c=Array(a.length+b.length-1).fill(0);a.forEach((x,i)=>b.forEach((y,j)=>c[i+j]+=x*y));return c;};
function roots01(raw:number[]):number[]{
 const scale=Math.max(0,...raw.map(Math.abs));if(!scale)return[];const c=raw.map(x=>x/scale);while(c.length>1&&Math.abs(c.at(-1)!)<1e-14)c.pop();if(c.length===1)return[];if(c.length===2){const t=-c[0]/c[1];return t>=0&&t<=1?[t]:[];}
 const cuts=[0,...roots01(diff(c)).filter(t=>t>0&&t<1),1].sort((a,b)=>a-b),out:number[]=[];
 for(const t of cuts)if(Math.abs(poly(c,t))<1e-11)out.push(t);
 for(let i=1;i<cuts.length;i++){let a=cuts[i-1],b=cuts[i],fa=poly(c,a);if(fa*poly(c,b)>=0)continue;for(let j=0;j<60;j++){const m=(a+b)/2,fm=poly(c,m);if(fm===0){a=b=m;break;}if(fa*fm<=0)b=m;else{a=m;fa=fm;}}out.push((a+b)/2);}
 return [...new Set(out)].sort((a,b)=>a-b);
}
export function nominalUniformBeamPeak(fl:ArrayLike<number>,lengthM:number,qLocal:[number,number,number],areaM2:number,zM3:number){
 const L=lengthM,[qx,qy,qz]=qLocal,N=[-fl[0],-qx*L],My=[-fl[4],-fl[2]*L,-qz*L*L/2],Mz=[-fl[5],fl[1]*L,qy*L*L/2],torque=-fl[3];
 const b2=plus(mult(My,My),mult(Mz,Mz)),half=diff(b2).map(x=>x/2),slope=diff(N).map(x=>x*zM3/areaM2),stationary=plus(mult(half,half),mult(b2,mult(slope,slope)).map(x=>-x));
 const stations=[0,1,...roots01(N),...roots01(diff(My)),...roots01(diff(Mz)),...roots01(diff(b2)),...roots01(stationary)].sort((a,b)=>a-b).filter((t,i,a)=>i===0||t-a[i-1]>1e-9);
 const evaluate=(t:number)=>{const s=Math.abs(poly(N,t))/areaM2+Math.hypot(poly(My,t),poly(Mz,t))/zM3;return Math.hypot(s,Math.sqrt(3)*torque/(2*zM3))/1e6;};
 return stations.reduce((best,t)=>{const stressMPa=evaluate(t);return stressMPa>best.stressMPa?{stationM:t*L,stressMPa}:best;},{stationM:0,stressMPa:-1});
}

/** Variable section reference: deterministic 64-way grid with local maximum refinement. */
export function nominalTaperBeamPeak(fl:ArrayLike<number>,L:number,w:[number,number,number],r3:[number[],number[],number[]],od:number,wall:number,endOd:number,endWall:number){
 const evaluate=(f:number)=>{const s=L*f,fy=L*(w[0]*f+w[1]*f*f/2+w[2]*f**3/3),first=L*L*(w[0]*f*f/2+w[1]*f**3/3+w[2]*f**4/4);
  const N=-fl[0]-r3[0][1]*fy,My=-fl[4]-s*fl[2]+r3[2][1]*(first-s*fy),Mz=-fl[5]+s*fl[1]-r3[1][1]*(first-s*fy);
  const r=(od+(endOd-od)*f)/2,ri=r-(wall+(endWall-wall)*f),A=Math.PI*(r*r-ri*ri),Z=Math.PI/4*(r**4-ri**4)/r;
  return Math.hypot(Math.abs(N)/A+Math.hypot(My,Mz)/Z,Math.sqrt(3)*fl[3]/(2*Z))/1e6;};
 const grid=Array.from({length:65},(_,i)=>i/64),values=grid.map(evaluate);let best={stationM:0,stressMPa:values[0]};
 for(let i=0;i<grid.length;i++){if(values[i]>best.stressMPa)best={stationM:grid[i]*L,stressMPa:values[i]};if(i===0||i===64||values[i]<values[i-1]||values[i]<values[i+1]||(values[i]===values[i-1]&&values[i]===values[i+1]))continue;
  let a=grid[i-1],b=grid[i+1];for(let j=0;j<32;j++){const u=a+(b-a)/3,v=b-(b-a)/3;if(evaluate(u)<evaluate(v))a=u;else b=v;}const t=(a+b)/2,s=evaluate(t);if(s>best.stressMPa)best={stationM:t*L,stressMPa:s};}
 return best;
}
