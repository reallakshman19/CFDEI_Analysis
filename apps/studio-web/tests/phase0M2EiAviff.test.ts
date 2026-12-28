import {
  computeAivAllowablePwlDb,
  computeSourceAivPwlDb,
  EiAviffEngine,
  evaluateDeadLegResonance,
  evaluateLiquidCavitation,
  evaluatePipingNetwork,
  evaluateSbcRisk,
  lookupPipeSchedule,
  parsePcfToPipingNetwork,
  propagateAivSoundPower,
} from "@g3d/ei-aviff";
import { PipingOverlayLayer } from "@g3d/viewport-gpu";
import { describe, expect, it } from "vitest";
import {
  connectExistingNodes,
  createBlankAivFivNetwork,
  deleteSelectedEntity,
  extrudePipeRun,
} from "../src/ui/piping/aivFivNetworkOps";
import { buildEiDemoNetwork, EI_DEMO_NETWORK_META } from "../src/ui/eiDemoNetworks";
import { buildEiScreeningCsv, buildEiScreeningReportHtml } from "../src/ui/eiReportExporter";

describe("Unified AIV/FIV Piping Network Modeller (Phase 0, M2 & Interactive Authoring)", () => {
  it("resolves ASME B36.10M pipe schedules and port listPipeSchedules", () => {
    const engine = new EiAviffEngine();
    expect(engine.listPipeSchedules().length).toBeGreaterThanOrEqual(12);
    expect(lookupPipeSchedule("20\"", "20")).toEqual({ odMm: 508.0, wallMm: 9.53 });
    expect(lookupPipeSchedule("6", "Sch 40")).toEqual({ odMm: 168.3, wallMm: 7.11 });
    expect(lookupPipeSchedule("2", "80")).toEqual({ odMm: 60.3, wallMm: 5.54 });
    expect(lookupPipeSchedule("99", "40")).toBeNull();
  });

  it("authors a blank AIV/FIV network via XYZ extrude, tee connect, delete, and traces AIV paths", () => {
    const engine = new EiAviffEngine();
    const blank = createBlankAivFivNetwork("Flare Branch Test");
    expect(blank.nodes).toHaveLength(1);

    const r1 = extrudePipeRun(blank, {
      fromNodeId: "n_origin", deltaM: [4, 0, 0], endLabel: "TEE-1", endKind: "tee",
      npsLabel: "16\"", schedule: "40", outerDiameterMm: 406.4, wallThicknessMm: 12.7,
      fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 32, speedOfSoundMs: 420,
      operatingPressurePa: 12e5, supportClass: "medium",
    });
    const r2 = extrudePipeRun(r1.network, {
      fromNodeId: r1.newNodeId, deltaM: [0, 0, 3.5], endLabel: "DL-1", endKind: "dead_leg",
      npsLabel: "6\"", schedule: "40", outerDiameterMm: 168.3, wallThicknessMm: 7.11,
      fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 28, speedOfSoundMs: 420,
      operatingPressurePa: 12e5, supportClass: "medium_stiff",
    });
    const closed = connectExistingNodes(r2.network, "n_origin", r2.newNodeId, {
      npsLabel: "8\"", schedule: "40", outerDiameterMm: 219.1, wallThicknessMm: 8.18,
      fluidPhase: "gas", fluidDensityKgM3: 18, fluidVelocityMs: 18, speedOfSoundMs: 420,
      operatingPressurePa: 12e5, supportClass: "stiff",
    });
    expect(closed.network.nodes).toHaveLength(3);
    expect(closed.network.segments).toHaveLength(3);

    const paths = engine.traceAivPaths(closed.network);
    expect(paths.length).toBeGreaterThanOrEqual(2);
    expect(paths.some((p) => p.targetNodeId === r1.newNodeId)).toBe(true);

    const trimmed = deleteSelectedEntity(closed.network, "node", r2.newNodeId);
    expect(trimmed.nodes).toHaveLength(2);
    expect(trimmed.segments).toHaveLength(1);
  });

  it("evaluates AIV sound power, downstream attenuation, and weld-type mitigation monotonically", () => {
    const net = buildEiDemoNetwork("flare_blowdown_aiv");
    const pwlMap = propagateAivSoundPower(net);
    const pwlSource = pwlMap.get("n_bdv") ?? 0;
    const pwlTee = pwlMap.get("n_tee1") ?? 0;
    const pwlEnd = pwlMap.get("n_end") ?? 0;

    expect(pwlSource).toBeGreaterThan(155);
    expect(pwlTee).toBeLessThan(pwlSource);
    expect(pwlEnd).toBeLessThan(pwlTee);

    const limStub = computeAivAllowablePwlDb(508, 9.53, "unreinforced_stub", 168.3);
    const limOlet = computeAivAllowablePwlDb(508, 9.53, "weldolet", 168.3);
    const limSaddle = computeAivAllowablePwlDb(508, 9.53, "full_encirclement_saddle", 168.3);
    expect(limOlet).toBeGreaterThan(limStub);
    expect(limSaddle).toBeGreaterThan(limOlet);
    expect(computeSourceAivPwlDb({ p1Pa: 5e5, p2Pa: 5e5, massFlowKgS: 10, tempK: 300, molecularWeight: 20 }, 200, 8)).toBe(0);
  });

  it("screens Cavitation, Dead-Leg HFAE lock-in, SBC bracing, PCF parsing, and 3D overlay bounds", () => {
    expect(evaluateLiquidCavitation({ p1Pa: 20e5, p2Pa: 2e5, massFlowKgS: 50, tempK: 300, molecularWeight: 18, flFactor: 0.72, vaporPressurePa: 3e4 }).lof).toBeGreaterThanOrEqual(0.5);
    expect(evaluateLiquidCavitation({ p1Pa: 20e5, p2Pa: 18e5, massFlowKgS: 50, tempK: 300, molecularWeight: 18, flFactor: 0.72, vaporPressurePa: 3e4 }).lof).toBeLessThan(0.3);

    const dlLock = evaluateDeadLegResonance({ lengthM: 1.85, branchIdMm: 150, chamferedEntrance: false }, 22, 420);
    expect(dlLock.lof).toBeGreaterThan(0.5);

    const unbraced = evaluateSbcRisk({ branchOdMm: 60.3, branchWallMm: 3.91, overhangLengthM: 0.45, cantileverMassKg: 15, bracedTwoPlanes: false, socketWelded: true }, 0.6);
    const braced = evaluateSbcRisk({ branchOdMm: 60.3, branchWallMm: 3.91, overhangLengthM: 0.45, cantileverMassKg: 15, bracedTwoPlanes: true, socketWelded: true }, 0.6);
    expect(unbraced.status).toBe("diagnostic");
    expect(braced.status).toBe("diagnostic");
    expect(braced.lof).toBeLessThan(unbraced.lof! * 0.4);

    const samplePcf = `ISOGEN-FILES ISOGEN.FLS\nUNITS-CO-ORDS MM\nPIPE\n  END-POINT 0 0 1000 10\n  END-POINT 4000 0 1000 10\n`;
    const parsed = parsePcfToPipingNetwork(samplePcf, "Line-100");
    expect(parsed.segments.length).toBeGreaterThanOrEqual(1);

    for (const meta of EI_DEMO_NETWORK_META) {
      const net = buildEiDemoNetwork(meta.id);
      const rep = evaluatePipingNetwork(net);
      const overlay = new PipingOverlayLayer();
      overlay.setNetwork(net, rep, net.nodes[0].id);
      expect(overlay.computeBounds().isEmpty()).toBe(false);
      overlay.dispose();
      expect(buildEiScreeningCsv(net, rep)).toContain("EntityKind,ID,Label");
      expect(buildEiScreeningReportHtml(net, rep)).toContain("EI AVIFF Stage 1 Piping Vibration Screening Report");
    }
  });
});
