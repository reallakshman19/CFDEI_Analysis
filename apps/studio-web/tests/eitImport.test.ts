import { EiAviffEngine, evaluatePipingNetwork, lookupPipeSchedule, parseEitProject } from "@g3d/ei-aviff";
import { EmpiricalEngine } from "@g3d/ei-empirical";
import { describe, expect, it } from "vitest";
import { buildEmpiricalHandoffPayload, createBlankAivFivNetwork, extrudePipeRun } from "../src/ui/piping/aivFivNetworkOps";
import { matchUiNodeForLine, matchUiSegmentForLine } from "../src/ui/piping/EitBenchmarkTab";

const SAMPLE_EIT_JSON = JSON.stringify({
  options: { title: "Energy Institute AVIFF - Worked Examples", version: 5 },
  pipes: [
    { pi: 1, nb: "14''", sch: "STD", od: "355.6", wt: "9.525", mat: "Carbon Steel" },
    { pi: 2, nb: "8''", sch: "120", od: "219.075", wt: "18.263", mat: "Carbon Steel" },
    { pi: 3, nb: "4''", sch: "120", od: "114.3", wt: "11.125", mat: "Carbon Steel" },
    { pi: 5, nb: "6''", sch: "STD", od: "168.275", wt: "7.112", mat: "Carbon Steel" },
    { pi: 6, nb: "20''", sch: "STD", od: "508", wt: "9.525", mat: "Carbon Steel" },
    { pi: 8, nb: "10''", sch: "STD", od: "273.05", wt: "9.271", mat: "Carbon Steel" },
  ],
  streams: [
    { si: 1, desc: "Stream 4", phase: "gas", mfr: "59358", t: "141.9", rho: "18", p: "26", dv: ".00002", gamma: "1.22", mw: "23.22", c: 425.7984 },
    { si: 3, desc: "Stream 6", phase: "gas", mfr: "53482", t: "30", rho: "23", p: "24.5", dv: ".00001", gamma: "1.34", mw: "21.75", c: 394.0547 },
    { si: 4, desc: "Stream 7", phase: "gas", mfr: "53482", t: "136.7", rho: "62", p: "88", dv: ".00002", gamma: "1.33", mw: "21.75", c: "456.4" },
    { si: 5, desc: "Recycle LP", phase: "gas", mfr: "53482", t: "141.9", rho: "18", p: "26", dv: ".00002", gamma: "1.22", mw: "23.22", c: 425.7984 },
    { si: 7, desc: "Relief LP", phase: "gas", mfr: "53482", t: "88", rho: "4", p: "1", dv: ".00001", gamma: "1.33", mw: "21.75", c: "428.4" },
    { si: 15, desc: "Stream 4 (revised)", phase: "liquid", mfr: "525616", t: "50", rho: "1000", p: "6.5", dv: ".00055", gamma: "1.16", mw: "18.05", c: "1293" },
  ],
  lines: [
    { rid: "1", pnid: "Figure D-1", pi: 1, si: 1, lref: "Stream 4", fit: "0.01", modules: "fit,fip", fit_data: "[{\"span\":\"10.84\"}]" },
    { rid: "3", pnid: "Figure D-1", pi: 1, si: 3, lref: "Stream 6", fit: "0.01", thw: "0.29", modules: "fit,fip,mex,thw", fit_data: "[{\"span\":\"10.84\"}]", thw_data: "[{\"itag\":\"TT-001\",\"ttype\":\"Tapered\",\"V\":7.26086,\"A\":\"26.5\",\"B\":\"18\",\"d\":\"8\",\"L\":\"225\",\"matRho\":7750,\"E\":202187500000,\"lof\":0.29}]" },
    { rid: "4", pnid: "Figure D-1", pi: 2, si: 4, lref: "Stream 7", fit: "0.02", fip: "1.00", sbc: "0.66", modules: "fit,fip,sbc,mex", fit_data: "[{\"span\":\"8.32\"}]", fip_data: "[{\"bref\":\"Recycle line\",\"bid\":\"182.55\",\"len\":\"5.1\",\"lof\":1}]", sbc_data: "[{\"ftype\":\"weldolet\",\"mlof\":\"1.00\",\"msch\":\"80\",\"mod\":\"0.66/1.00/0.66\",\"len\":\"< 600mm\",\"valves\":\"1 (Less than #900)\",\"bdi\":\"1'' DN25\",\"loc\":\"mid span\",\"lof\":0.66}]" },
    { rid: "5", pnid: "Figure D-1", pi: 2, si: 4, lref: "Recycle line (discharge)", fit: "0.02", aiv: "0.29", pwl: "129.36", modules: "fit,fip,mex,aiv", fit_data: "[{\"span\":\"8.32\"}]", aiv_data: "[{\"vt\":\"Recycle\",\"mfr\":\"53482\",\"usp\":\"88\",\"dsp\":\"26\",\"ust\":\"136.7\",\"lnt\":\"30\",\"lof\":0.29}]" },
    { rid: "8", pnid: "Figure D-1", pi: 5, si: 7, lref: "Relief line (downstream)", fit: "0.88", fip: "1.00", aiv: "1.48", pwl: "164.69", modules: "fit,fip,aiv,tra", fit_data: "[{\"span\":\"7.27\"}]", fip_data: "[{\"bref\":\"PSV bypass\",\"bid\":\"49.25\",\"len\":\"1.1\",\"lof\":1}]", aiv_data: "[{\"vt\":\"Relief\",\"mfr\":\"53482\",\"usp\":\"99\",\"dsp\":\"1\",\"ust\":\"137\",\"lof\":1.48}]" },
    { rid: "12", pnid: "Figure D-3", pi: 8, si: 15, lref: "Stream 4", fit: "3.12", tra: "0.06", modules: "fit,tra", fit_data: "[{\"span\":\"18.61\"}]", tra_data: "[{\"itag\":\"FCV1002\",\"itype\":\"Globe\",\"usp\":\"6.5\",\"dsp\":\"6.5\",\"lvp\":\"0\",\"lof\":0.058}]" },
  ],
});

describe("EI Tool (.eit) Importer, ASME Schedule Parity & Worked-Example Benchmark", () => {
  it("supports all .eit ASME schedules (14\" STD, 8\" 120, 4\" 120, 6\" STD, 10\" STD, 36\"-48\")", () => {
    expect(lookupPipeSchedule("14", "STD")).toEqual({ odMm: 355.6, wallMm: 9.53 });
    expect(lookupPipeSchedule("8", "120")).toEqual({ odMm: 219.1, wallMm: 18.26 });
    expect(lookupPipeSchedule("4", "120")).toEqual({ odMm: 114.3, wallMm: 11.13 });
    expect(lookupPipeSchedule("6", "STD")).toEqual({ odMm: 168.3, wallMm: 7.11 });
    expect(lookupPipeSchedule("10", "STD")).toEqual({ odMm: 273.1, wallMm: 9.27 });
    expect(lookupPipeSchedule("48", "40")).toEqual({ odMm: 1219.2, wallMm: 25.4 });
  });

  it("parses .eit projects via EiAviffEngine, builds PipingNetworkSpec, and verifies Empirical outputs", () => {
    const engine = new EiAviffEngine();
    const eit = engine.parseEit(SAMPLE_EIT_JSON);
    expect(eit.title).toBe("Energy Institute AVIFF - Worked Examples");
    expect(eit.lines).toHaveLength(6);
    expect(eit.network.segments).toHaveLength(6);

    const netReport = evaluatePipingNetwork(eit.network);
    expect(netReport.maxLof).toBeCloseTo(3.12, 2);
    expect(netReport.segmentResults["eit_s_12"].fitLof).toBeCloseTo(3.12,2);
    expect(netReport.governingBand).toBe("high");
    // Piping (EI) unified parity with Layer 0 EI kernels on L3 TW, L4 SBC, L5/L8 AIV
    expect(netReport.nodeResults["eit_n_3"]?.twLof).toBe(0.29);
    expect(netReport.nodeResults["eit_n_4"]?.sbcLof).toBeCloseTo(0.66, 3);
    expect(netReport.nodeResults["eit_n_5"]?.aivPwlDb).toBeCloseTo(129.36, 1);
    expect(netReport.nodeResults["eit_n_8"]?.aivPwlDb).toBeCloseTo(164.69, 1);
    expect(eit.lines[5].traValveTag).toBe("FCV1002");
    expect(eit.lines[5].empiricalInputs.cavitation?.p_up_abs_pa).toBe(6.5e5);

    const emp = new EmpiricalEngine();
    // Line 1: 14" STD FIT ~ 0.014 (pub 0.01)
    const f1 = emp.evaluate("fit", eit.lines[0].empiricalInputs.fit!);
    expect(Number(f1.values.standard_lof)).toBeCloseTo(0.01415, 3);
    // Line 3: TT-001 Thermowell EI T4.2 = 0.29
    const tw3 = emp.evaluate("thermowell_ei_t4", eit.lines[1].empiricalInputs.thermowell_ei_t4!);
    expect(tw3.lof).toBeCloseTo(0.29, 2);
    // Line 4: SBC = 0.66, FIP = 1.00
    const sbc4 = emp.evaluate("sbc", eit.lines[2].empiricalInputs.sbc!);
    expect(sbc4.lof).toBeCloseTo(0.66, 3);
    const fip4 = emp.evaluate("fip_t26", eit.lines[2].empiricalInputs.fip_t26!);
    expect(fip4.lof).toBeNull();
    expect(fip4.domainStatus).toBe("out_of_domain");
    expect(netReport.nodeResults["eit_n_4"].deadLegT26Status).toBe("held");
    // Line 5: AIV w/ 30 dB low-noise trim -> 129.36 dB, LOF = 0.29
    const aiv5 = emp.evaluate("aiv_t27", eit.lines[3].empiricalInputs.aiv_t27!);
    expect(Number(aiv5.values.source_pwl_db)).toBeCloseTo(129.37, 1);
    expect(aiv5.lof).toBeNull(); // Branch fatigue geometry not present in source record.
    // Line 8: Relief valve downstream PWL = 164.69 dB, FIT = 0.88
    const aiv8 = emp.evaluate("aiv_t27", eit.lines[4].empiricalInputs.aiv_t27!);
    expect(Number(aiv8.values.source_pwl_db)).toBeCloseTo(164.68, 1);
    const fit8 = emp.evaluate("fit", eit.lines[4].empiricalInputs.fit!);
    expect(Number(fit8.values.standard_lof)).toBeCloseTo(0.88, 2);
    // Line 12: Produced water FIT = 3.124 vs .eit 3.12
    const fit12 = emp.evaluate("fit", eit.lines[5].empiricalInputs.fit!);
    expect(Number(fit12.values.standard_lof)).toBeCloseTo(3.124, 2);

    void parseEitProject;
  });

  it("preserves viscosity=0, pressure_barg, mass_flow_kg_s and dual AIV/FIP routing in buildEmpiricalHandoffPayload", () => {
    const net0 = createBlankAivFivNetwork("UI Handoff Parity");
    const dim20 = lookupPipeSchedule("20", "STD")!;
    const area20 = Math.PI * Math.pow((dim20.odMm - 2 * dim20.wallMm) / 2000, 2);
    const { network: net1, newNodeId, newSegmentId } = extrudePipeRun(net0, {
      fromNodeId: net0.nodes[0].id,
      deltaM: [9.03, 0, 0],
      endLabel: "L9-S1",
      endKind: "psv",
      npsLabel: "20\"",
      schedule: "STD",
      outerDiameterMm: dim20.odMm,
      wallThicknessMm: dim20.wallMm,
      fluidPhase: "two_phase",
      fluidDensityKgM3: 136,
      fluidVelocityMs: (855976 / 3600) / (136 * area20),
      speedOfSoundMs: 310.8,
      fluidViscosityPaS: 0,
      operatingPressurePa: 6.5e5,
      supportClass: "stiff",
    });
    const seg = net1.segments.find((s) => s.id === newSegmentId)!;
    const fitHandoff = buildEmpiricalHandoffPayload(undefined, seg, net1);
    expect(fitHandoff.method).toBe("fit");
    expect(fitHandoff.inputs.viscosity_pa_s).toBe(0);
    expect(fitHandoff.inputs.pressure_barg).toBe(6.5);
    expect(Number(fitHandoff.inputs.mass_flow_kg_s)).toBeCloseTo(855976 / 3600, 1);

    const node = net1.nodes.find((n) => n.id === newNodeId)!;
    node.deadLeg = { lengthM: 1.1, branchIdMm: 49.25 };
    expect(buildEmpiricalHandoffPayload(node, undefined, net1, "fip_t26").method).toBe("fip_t26");
    const aivH = buildEmpiricalHandoffPayload(node, undefined, net1, "aiv_t27");
    expect(aivH.method).toBe("aiv_t27");
    expect(aivH.inputs.sonic_factor).toBe("");
    const emp = new EmpiricalEngine();
    expect(emp.evaluate(aivH.method, aivH.inputs).domainStatus).toBe("input_error");
    node.acousticSource!.sonicFactor="nonsonic";
    const reviewed=buildEmpiricalHandoffPayload(node,undefined,net1,"aiv_t27");
    expect(emp.evaluate(reviewed.method,reviewed.inputs).domainStatus).toBe("in_domain");
  });

  it("prevents downstream L9 extrusion from aliasing L8 dead-leg/AIV via hostSegmentId and matches tags cleanly", () => {
    const net0 = createBlankAivFivNetwork("Host Segment Invariance");
    net0.nodes[0].kind = "anchor";
    delete net0.nodes[0].acousticSource;

    const dim6 = lookupPipeSchedule("6", "STD")!;
    const area6 = Math.PI * Math.pow((dim6.odMm - 2 * dim6.wallMm) / 2000, 2);
    const r8 = extrudePipeRun(net0, {
      fromNodeId: net0.nodes[0].id,
      deltaM: [7.27, 0, 0],
      endLabel: "L8-PSVDn",
      endKind: "psv",
      npsLabel: "6\"",
      schedule: "STD",
      outerDiameterMm: dim6.odMm,
      wallThicknessMm: dim6.wallMm,
      fluidPhase: "gas",
      fluidDensityKgM3: 4,
      fluidVelocityMs: (53482 / 3600) / (4 * area6),
      speedOfSoundMs: 428.4,
      fluidViscosityPaS: 1e-5,
      operatingPressurePa: 1e5,
      supportClass: "medium_stiff",
    });
    const l8Node = r8.network.nodes.find((n) => n.id === r8.newNodeId)!;
    l8Node.acousticSource = {
      p1Pa: 99e5,
      p2Pa: 1e5,
      massFlowKgS: 53482 / 3600,
      tempK: 410.15,
      molecularWeight: 21.75,
      gamma: 1.33,
      lowNoiseTrimDb: 0,
      hostSegmentId: r8.newSegmentId,
    };
    l8Node.deadLeg = { lengthM: 1.1, branchIdMm: 49.25, chamferedEntrance: false, hostSegmentId: r8.newSegmentId };

    const dim20 = lookupPipeSchedule("20", "STD")!;
    const area20 = Math.PI * Math.pow((dim20.odMm - 2 * dim20.wallMm) / 2000, 2);
    const r9 = extrudePipeRun(r8.network, {
      fromNodeId: r8.newNodeId,
      deltaM: [9.03, 0, 0],
      endLabel: "L9-S1",
      endKind: "tee",
      npsLabel: "20\"",
      schedule: "STD",
      outerDiameterMm: dim20.odMm,
      wallThicknessMm: dim20.wallMm,
      fluidPhase: "two_phase",
      fluidDensityKgM3: 136,
      fluidVelocityMs: (855976 / 3600) / (136 * area20),
      speedOfSoundMs: 310.8,
      fluidViscosityPaS: 0,
      operatingPressurePa: 6.5e5,
      supportClass: "stiff",
    });

    const rep = evaluatePipingNetwork(r9.network);
    const n8 = rep.nodeResults[r8.newNodeId];
    // L8 dead-leg must stay bound to L8 (6" STD gas v~199 m/s -> St_qw ~ 0.024, T2.6 = 1.00), NOT L9 (20" 2-Ph -> St_qw ~ 0.367)
    expect(n8.deadLegFreqHz).toBeCloseTo(95.7, 1);
    expect(n8.deadLegStrouhal).toBeLessThan(0.05);
    expect(n8.deadLegT26Lof).toBe(1);
    expect(n8.deadLegLof).toBe(1);
    expect(n8.aivPwlDb).toBeCloseTo(164.69, 1);

    // Out-of-order tag matcher still binds L8 line to L8-PSVDn segment and node
    const eit = parseEitProject(SAMPLE_EIT_JSON);
    const l8Case = eit.lines.find((l) => l.rid === "8")!;
    const matchedSeg = matchUiSegmentForLine(l8Case, 0, [...r9.network.segments].reverse());
    expect(matchedSeg?.id).toBe(r8.newSegmentId);
    expect(matchUiNodeForLine(l8Case, matchedSeg, r9.network.nodes)?.id).toBe(r8.newNodeId);

    // Priority check: L4 must match eit_s_4 (not L1 "14\"" / "Stream 4"), and unmodeled L1 returns undefined when network uses L<n> tags
    const l1Case = eit.lines.find((l) => l.rid === "1")!;
    const l4Case = eit.lines.find((l) => l.rid === "4")!;
    expect(matchUiSegmentForLine(l1Case, 0, r9.network.segments)).toBeUndefined();
    expect(matchUiSegmentForLine(l4Case, 2, eit.network.segments)?.id).toBe("eit_s_4");

    // The raw 0.001 mm conflict is retained; a nominal equal-tee override needs explicit review.
    const l4Seg = eit.network.segments.find((s) => s.id === "eit_s_4")!;
    const l4Node = eit.network.nodes.find((n) => n.id === "eit_n_4")!;
    const l4FipH = buildEmpiricalHandoffPayload(l4Node, l4Seg, eit.network, "fip_t26");
    const emp = new EmpiricalEngine();
    expect(emp.evaluate(l4FipH.method, l4FipH.inputs).lof).toBeNull();
    expect(l4FipH.inputs.diameter_m).toBeGreaterThan(Number(l4FipH.inputs.main_id_m));
    const noHost = buildEmpiricalHandoffPayload({...l4Node,deadLeg:{...l4Node.deadLeg!,hostSegmentId:"missing"}},l4Seg,eit.network,"fip_t26");
    expect(emp.evaluate(noHost.method,noHost.inputs).lof).toBeNull();
  });
});
