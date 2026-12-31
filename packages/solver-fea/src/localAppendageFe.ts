import type {LocalAppendageFeSpec,LocalAppendageFeResult} from "@g3d/core-contracts";

// Uniform circular tubular/solid cantilever. The two transverse modes are degenerate.
// Consistent mass and stiffness from physical input; no arbitrary brace/taper multipliers.
export function solveLocalAppendageFe(s:LocalAppendageFeSpec):LocalAppendageFeResult {
  const {lengthM:L,odMm:od,boreMm:di,modulusPa:E,metalDensityKgM3:rho,containedDensityKgM3:inner,
    externalDensityKgM3:outer,externalAddedMassCoefficient:ca,tipMassKg:tip,lineForceNPerM:w,elements:n}=s;
  if(![L,od,di,E,rho,inner,outer,ca,tip,w,n].every(Number.isFinite)||!s.sourceId.trim()||
    L<=0||od<=0||di<0||di>=od||L/(od/1000)<15||E<=0||rho<=0||inner<0||outer<0||
    ca<0||ca>5||tip<0||!Number.isInteger(n)||n<2||n>64)throw Error("Reviewed slender uniform stem required (L/OD ≥ 15); taper, joint flexibility and uncertain wet mass are held.");
  const R=od/2000,r=di/2000,I=Math.PI*(R**4-r**4)/4,A=Math.PI*(R*R-r*r);
  const metal=rho*A,contained=inner*Math.PI*r*r,added=ca*outer*Math.PI*R*R;
  // Use nondimensional coordinate x/L and the rotational DOF L*theta to scale the system.
  const h=1/n,m=2*n,K=new Float64Array(m*m),D=new Float64Array(m*m),W=new Float64Array(m*m),F=new Float64Array(m);
  const ke=[[12,6*h,-12,6*h],[6*h,4*h*h,-6*h,2*h*h],[-12,-6*h,12,-6*h],[6*h,2*h*h,-6*h,4*h*h]].map(row=>row.map(v=>v*E*I/L**3/h**3));
  const me=[[156,22*h,54,-13*h],[22*h,4*h*h,13*h,-3*h*h],[54,13*h,156,-22*h],[-13*h,-3*h*h,-22*h,4*h*h]].map(row=>row.map(v=>v*L*h/420));
  const fe=[.5,h/12,.5,-h/12].map(v=>v*w*L*h);
  for(let el=0;el<n;el++)for(let i=0;i<4;i++){
    const a=2*el+i-2;if(a<0)continue;F[a]+=fe[i];
    for(let j=0;j<4;j++){const b=2*el+j-2;if(b<0)continue;K[a*m+b]+=ke[i][j];D[a*m+b]+=metal*me[i][j];W[a*m+b]+=(metal+contained+added)*me[i][j];}
  }
  D[(m-2)*m+m-2]+=tip;W[(m-2)*m+m-2]+=tip;
  const chol=new Float64Array(m*m);
  for(let i=0;i<m;i++)for(let j=0;j<=i;j++){
    let v=K[i*m+j];for(let k=0;k<j;k++)v-=chol[i*m+k]*chol[j*m+k];
    if(i===j){if(v<=0||!Number.isFinite(v))throw Error("Non-positive beam stiffness");chol[i*m+j]=Math.sqrt(v);}
    else chol[i*m+j]=v/chol[j*m+j];
  }
  const solve=(b:Float64Array)=>{
    const x=Float64Array.from(b);for(let i=0;i<m;i++){for(let j=0;j<i;j++)x[i]-=chol[i*m+j]*x[j];x[i]/=chol[i*m+i];}
    for(let i=m-1;i>=0;i--){for(let j=i+1;j<m;j++)x[i]-=chol[j*m+i]*x[j];x[i]/=chol[i*m+i];}return x;
  };
  const mv=(a:Float64Array,x:Float64Array)=>Float64Array.from({length:m},(_,i)=>x.reduce((sum,v,j)=>sum+a[i*m+j]*v,0));
  const dot=(a:Float64Array,b:Float64Array)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
  const mode=(M:Float64Array)=>{
    let x=Float64Array.from({length:m},(_,i)=>i%2?0:((i+2)/m)**2),lambda=0,res=Infinity;
    for(let i=0;i<100;i++){
      const y=solve(mv(M,x));const norm=Math.sqrt(dot(y,mv(M,y)));x=y.map(v=>v/norm);
      const kx=mv(K,x),mx=mv(M,x);lambda=dot(x,kx)/dot(x,mx);
      res=Math.hypot(...kx.map((v,j)=>v-lambda*mx[j]))/Math.max(1e-300,Math.hypot(...kx)+lambda*Math.hypot(...mx));
      if(res<1e-8)break;
    }
    if(!Number.isFinite(lambda)||lambda<=0||res>1e-6)throw Error("First bending eigensolve failed residual control");
    return {frequency:Math.sqrt(lambda)/(2*Math.PI),res,x};
  };
  const dry=mode(D),wet=mode(W),q=solve(F);
  // Reaction at restrained scaled rotational DOF times L; internal section moment opposite restraint.
  const rootMoment=(fe[1]-ke[1][2]*q[0]-ke[1][3]*q[1])*L;
  const scale=wet.x[m-2];
  return {method:"STRAIGHT_UNIFORM_CANTILEVER_BEAM_FE",source:{...s},status:"COMPUTED_NOT_QUALIFIED",
    metalKgM:metal,containedKgM:contained,externalAddedKgM:added,dryFrequencyHz:dry.frequency,
    wetFrequencyHz:wet.frequency,wetEigenResidual:wet.res,staticTipM:q[m-2],signedRootMomentNm:rootMoment,
    signedRootStressPa:rootMoment*R/I,stations:[{stationM:0,staticDeflectionM:0,wetModeShape:0},
      ...Array.from({length:n},(_,i)=>({stationM:L*(i+1)/n,staticDeflectionM:q[2*i],wetModeShape:wet.x[2*i]/scale}))]};
}
