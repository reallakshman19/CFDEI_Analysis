import { describe, expect, it } from "vitest";
import { ShellPsdEngine } from "@g3d/solver-fea";
const base={outerDiameterMm:505,wallThicknessMm:5,youngsModulusPa:200e9,poissonsRatio:.3,
  densityKgM3:7850,dampingRatio:.02,freqMinHz:100,freqMaxHz:5000,pressurePsdPa2Hz:400,sourceId:"synthetic rectangular control"};
const engine=new ShellPsdEngine();
describe("CA-EI04 explicit uniform cylinder pressure PSD control",()=>{
  for(const dampingRatio of [.002,.02,.1])it("matches independent dense rectangular integration at damping "+dampingRatio,()=>{
    const input={...base,dampingRatio};
    const a=engine.solveUniformCylinderPsd(input);
    const f0=Math.sqrt(200e9/(7850*.91))/(.5*Math.PI);
    // Independent midpoint integration of dimensional mass, stiffness and damping per area.
    const m=7850*.005,k=200e9*.005/(.91*.25**2),c=2*dampingRatio*Math.sqrt(m*k);
    const n=400000,df=4900/n;let moment=0;
    for(let i=0;i<n;i++){const w=2*Math.PI*(100+(i+.5)*df);moment+=400*(200e9/(.91*.25))**2/((k-m*w*w)**2+(c*w)**2)*df;}
    expect(a.breathingFrequencyHz).toBeCloseTo(f0,8);
    expect(Math.abs(a.hoopStressRmsMpa/(Math.sqrt(moment)/1e6)-1)).toBeLessThan(.001);
    expect(a.pressureRmsPa).toBeCloseTo(1400,9);
    expect(a.status).toBe("COMPUTED_NOT_QUALIFIED");
    expect(a.axialStressRmsMpa).toBeCloseTo(.3*a.hoopStressRmsMpa,10);
    expect(engine.solveUniformCylinderPsd({...input,pressurePsdPa2Hz:1600}).hoopStressRmsMpa).toBeCloseTo(2*a.hoopStressRmsMpa,8);
  });
  it("rejects missing source, thick wall, invalid PSD, negative damping",()=>{
    for(const bad of [{sourceId:""},{wallThicknessMm:20},{pressurePsdPa2Hz:0},{dampingRatio:-.02}])
      expect(()=>engine.solveUniformCylinderPsd({...base,...bad})).toThrow();
  });
});
