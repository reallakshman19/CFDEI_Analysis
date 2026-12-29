import {describe,it,expect} from "vitest";
import {DynamicsCheckEngine} from "@g3d/solver-fea";
const base={sourceId:"uniform independent analytical control",lengthM:.6,odMm:30,boreMm:10,modulusPa:193e9,
  metalDensityKgM3:8000,containedDensityKgM3:1000,externalDensityKgM3:1000,externalAddedMassCoefficient:1,
  tipMassKg:0,lineForceNPerM:100,elements:16};
const engine=new DynamicsCheckEngine();
const I=Math.PI*(.03**4-.01**4)/64,A=Math.PI*(.03**2-.01**2)/4,L=.6,E=193e9;
const dryMass=A*8000,wetMass=dryMass+Math.PI*(.01**2+.03**2)/4*1000;
function independentMode(m:number,tip:number){
  // Continuous Euler–Bernoulli end-mass characteristic equation, no FE discretization.
  const f=(b:number)=>1+Math.cosh(b)*Math.cos(b)+tip/(m*L)*b*(Math.cos(b)*Math.sinh(b)-Math.sin(b)*Math.cosh(b));
  let a=.001,b=2;for(let j=0;j<100;j++){const c=(a+b)/2;if(f(c)>0)a=c;else b=c;}
  return ((a+b)/2)**2/(2*Math.PI*L*L)*Math.sqrt(E*I/m);
}
describe("CA-EI08 actual wet/dry uniform cantilever element and static stress",()=>{
  for(const tipMassKg of [0,2])for(const elements of [4,8,16])it("matches continuous beam "+tipMassKg+" kg / "+elements,()=>{
    const x=engine.solveLocalAppendageFe({...base,tipMassKg,elements});
    for(const [actual,ref] of [[x.dryFrequencyHz,independentMode(dryMass,tipMassKg)],[x.wetFrequencyHz,independentMode(wetMass,tipMassKg)],
      [x.staticTipM,100*L**4/(8*E*I)],[x.signedRootMomentNm,100*L**2/2],[x.signedRootStressPa,100*L**2/2*.015/I]])expect(Math.abs(actual/ref-1)).toBeLessThan(.001);
    expect(x.wetEigenResidual).toBeLessThan(1e-6);expect(x.status).toBe("COMPUTED_NOT_QUALIFIED");
    const reverse=engine.solveLocalAppendageFe({...base,tipMassKg,elements,lineForceNPerM:-100});
    expect(reverse.signedRootMomentNm).toBeCloseTo(-x.signedRootMomentNm,8);
  });
  it("holds invalid/stocky stem and missing source",()=>{
    for(const bad of [{sourceId:""},{lengthM:.1},{boreMm:30},{externalAddedMassCoefficient:-1}])expect(()=>engine.solveLocalAppendageFe({...base,...bad})).toThrow();
  });
});
