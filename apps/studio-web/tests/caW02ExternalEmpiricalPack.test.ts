import {describe,expect,it} from "vitest";
import {parseExternalEmpiricalPack,runExternalEmpiricalPack,type EmpiricalResult} from "@g3d/core-contracts";
import {EmpiricalEngine} from "@g3d/ei-empirical";
const row={id:"A",label:"Independent analytic control",methodId:"fit",source:"Analytical control",locator:"fixture A",basis:"reference",basisNote:"Arithmetic only",inputs:{density_kg_m3:10},metrics:[{key:"q",expected:0,absoluteTolerance:.001,relativeTolerance:0}]};
const wrap=(cases:unknown[])=>JSON.stringify({schema:"cfdei-empirical-benchmark-pack/1",title:"Independent fixture",cases});
const result=(domainStatus:EmpiricalResult["domainStatus"],values:EmpiricalResult["values"]={q:.0008})=>({methodId:"fit" as const,domainStatus,lof:null,band:"UNASSESSED" as const,values,warnings:[]});
describe("CA-W02 external benchmark custody and engineering authority",()=>{
  it("separates reference, diagnostic, held and missing metric",()=>{
    const pack=parseExternalEmpiricalPack(wrap([row,{...row,id:"D",basis:"diagnostic"},{...row,id:"H",basis:"held"},{...row,id:"X",metrics:[{key:"missing",expected:null,absoluteTolerance:0,relativeTolerance:0}]}]));
    const ref=runExternalEmpiricalPack(pack,"fixture-sha",{evaluate:()=>result("in_domain")});
    expect([ref.passedReference,ref.passedDiagnostic,ref.held,ref.failed]).toEqual([1,1,1,1]);
    expect(ref.cases[3].metrics[0].present).toBe(false);expect(ref.cases[0].metrics[0].relativeErrorPct).toBeNull();
  });
  it("cannot turn review-required source or no-engine case into a pass",()=>{
    const pack=parseExternalEmpiricalPack(wrap([row]));
    expect(runExternalEmpiricalPack(pack,"fixture-sha",{evaluate:()=>result("review_required")}).cases[0].status).toBe("HELD");
    expect(runExternalEmpiricalPack(pack,"fixture-sha",undefined).cases[0].status).toBe("NOT_RUN");
  });
  it("rejects duplicate identifiers, non-scalar data, unsafe keys and negative tolerances",()=>{
    expect(()=>parseExternalEmpiricalPack(wrap([row,row]))).toThrow(/Duplicate/);
    expect(()=>parseExternalEmpiricalPack(wrap([{...row,inputs:{rho:[1,2]}}]))).toThrow(/scalars/);
    expect(()=>parseExternalEmpiricalPack(wrap([{...row,metrics:[{key:"q",expected:0,absoluteTolerance:-1,relativeTolerance:0}]}]))).toThrow(/tolerance/);
    expect(()=>parseExternalEmpiricalPack(wrap([row]).replace('"density_kg_m3":10','"__proto__":10'))).toThrow(/Unsafe/);
  });
  it("holds unqualified PTC, BS fatigue and legacy elbow authority; retains independent arithmetic",()=>{
    const engine=new EmpiricalEngine();
    const ptc=engine.evaluate("thermowell_ptc193",{insertion_m:.225,root_od_mm:26.5,tip_od_mm:18,bore_id_mm:8,young_pa:202e9,metal_density_kg_m3:7750,fluid_velocity_ms:7.26,fluid_density_kg_m3:23,fluid_viscosity_pa_s:.00001});
    expect(ptc.domainStatus).toBe("review_required");expect(ptc.lof).toBeNull();expect(ptc.values.wake_frequency_hz).toBeCloseTo(88.733333333333,8);expect(ptc.values.verdict).not.toBe("PASS");
    const fatigue=engine.evaluate("bs7608_fatigue",{weld_class:"F",stress_amp_mpa:35,scf:1.4,frequency_hz:2,wall_mm:20,design_life_years:10});
    expect(fatigue.domainStatus).toBe("review_required");expect(fatigue.lof).toBeNull();expect(fatigue.values.stress_range_mpa).toBe(2*35*1.4);expect(fatigue.values.design_cycles).toBe(2*10*365.25*86400);
    const elbow=engine.evaluate("b313_elbow",{od_mm:168.3,wall_mm:7.11,bend_radius_m:.2286,pressure_bar:8,moment_nm:3000});
    expect(elbow.domainStatus).toBe("review_required");expect(elbow.lof).toBeNull();const z=Math.PI*(.1683**4-(.1683-2*.00711)**4)/(32*.1683);expect(elbow.values.section_modulus_m3).toBeCloseTo(z,11);expect(elbow.values.hoop_stress_mpa).toBeCloseTo(8e5*.1683/(2*.00711)/1e6,8);
  });
});
