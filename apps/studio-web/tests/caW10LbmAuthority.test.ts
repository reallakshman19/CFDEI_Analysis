import {generateOpenFoamCaseBundle,packOpenFoamCaseToTar} from "@g3d/exporter-cfd";
import {describe,it,expect} from "vitest";
import {LbmD3Q19CpuEngine,LbmWebGpuClient,OpenFoamDaemonClient} from "@g3d/solver-cfd-lbm";
const spec={nx:16,ny:12,nz:3,inletVelocityMs:.1,kinematicViscosityM2s:.001,characteristicLengthM:.1,obstaclePreset:"periodic_channel" as const,smagorinskyCs:0,thermalEnabled:false,ambientTempC:25,obstacleTempC:25};
describe("W10 bounded LBM physics and source authority",()=>{
 it("independent plane Poiseuille profile and closed periodic mass on two grids",()=>{
  for(const ny of [12,20]){
   const e=new LbmD3Q19CpuEngine();e.reset({...spec,ny}); const initial=e.computeTotalFluidMass();
   let f=e.step(100);for(let i=0;i<4;i++)f=e.step(100);
   expect(f.effectiveReynoldsNumber).toBeCloseTo(10,6);
   expect(f.channelMeanVelocityMs).toBeCloseTo(.1,2);
   expect(f.channelProfileRmsPct).toBeLessThan(3);
   expect(Math.abs(e.computeTotalFluidMass()/initial-1)).toBeLessThan(1e-4);
   expect(f.actualMaxMach).toBeLessThan(.3);
   expect(f.fluxMismatchPct).toBeLessThan(.1);
   expect(f.channelPressureGradientPaPerMAtUnitDensity).toBeCloseTo(12*.001*.1/.1**2,6);
  }
 });
 it("high requested Re is no longer reported as attained; actual backend CPU only",()=>{
  const e=new LbmD3Q19CpuEngine();e.reset({...spec,obstaclePreset:"cylinder",inletVelocityMs:10,kinematicViscosityM2s:1.5e-5});const f=e.step(5);
  expect(f.reynoldsNumber).toBeGreaterThan(60000);expect(f.effectiveReynoldsNumber).toBeLessThan(500);expect(f.authority).toMatch(/HELD/);
  expect(()=>e.reset({...spec,inletVelocityMs:-1})).toThrow();
  expect(()=>e.reset({...spec,obstaclePreset:"active_cad"})).toThrow(/not qualified/);
  const gpu=new LbmWebGpuClient();gpu.reset(spec);expect(gpu.step(1).backend).toBe("cpu-f32");
 });
 it("refuses non-loopback endpoints and invalid local token",()=>{
  const c=new OpenFoamDaemonClient();expect(()=>c.setBaseUrl("https://example.com")).toThrow();
  expect(()=>c.setToken("short")).toThrow();
  expect(c.getSolvedArchiveUrl("job1")).not.toContain("token");
 });
});

it("laminar FVM channel exports exact grid and deterministic archive with source authority",()=>{
 const source={caseName:"plane_case",domainMode:"laminar_channel",channelKind:"poiseuille",channelLengthM:2,channelGapM:.1,channelNx:40,channelNy:16,solver:"simpleFoam",turbulence:"laminar",inletVelocityMs:[.1,0,0],kinematicViscosityM2s:.001,fluidDensityKgM3:1,maxIterations:400} satisfies import("@g3d/core-contracts").OpenFoamCaseSpec;
 const b=generateOpenFoamCaseBundle(source);expect(b.cellEstimate).toBe(640);expect(b.files.some(f=>f.path==="system/snappyHexMeshDict")).toBe(false);
 const ref=JSON.parse(b.files.find(f=>f.path==="channel_reference.json")!.content);expect(ref.expectedMeanVelocityMs).toBe(.1);expect(ref.expectedPressureGradientPaM).toBeCloseTo(.12,12);expect(ref.expectedWallShearPa).toBeCloseTo(.006,12);
 expect(packOpenFoamCaseToTar(b)).toEqual(packOpenFoamCaseToTar(generateOpenFoamCaseBundle(source)));
 expect(()=>generateOpenFoamCaseBundle({...source,channelNx:0})).toThrow();
});
