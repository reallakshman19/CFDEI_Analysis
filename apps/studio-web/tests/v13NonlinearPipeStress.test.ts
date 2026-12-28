import {
  computeB313FactorsTs,
  parseCaesarCiiText,
  PipeStressClient,
  solveNonlinearPipeStressTs,
} from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";

describe("Vertical 1 (V1.3) — Nonlinear 3D Pipe Stress, ASME B31.3/B31J & CAESAR II .cii", () => {
  it("matches exact propped-cantilever deadweight reaction and Coulomb thermal sliding drag", () => {
    const client = new PipeStressClient();
    const out = client.solvePipeStressFastTs({
      nodesM: [[0, 0, 0], [8, 0, 0]],
      elements: [{
        id: "R1", startNode: 0, endNode: 1, outerDiameterMm: 219.1, wallThicknessMm: 8.18,
        fittingKind: "straight", pressurePa: 0, deltaTempC: 200, fluidDensityKgM3: 1000, insulationMassKgM: 0,
      }],
      supports: [
        { kind: "anchor", nodeIndex: 0 },
        { kind: "rest_y", nodeIndex: 1, gapM: 0, frictionMu: 0.30, stiffnessNm: 1e9 },
      ],
      youngsModulusPa: 200e9, poissonsRatio: 0.3, metalDensityKgM3: 7850, thermalAlphaPerK: 12e-6,
      allowableScPa: 138e6, allowableShPa: 138e6, cyclicFactorF: 1.0, useLiberalAllowable: true, numModes: 2,
    });

    expect(out.susConverged && out.opeConverged).toBe(true);
    const shoe = out.supportReactions[1];
    expect(shoe.opeStatus).toBe("SLIDING");

    const ro = 0.2191 * 0.5, ri = ro - 0.00818;
    const wNm = (7850 * Math.PI * (ro * ro - ri * ri) + 1000 * Math.PI * ri * ri) * 9.80665;
    const rExact = 0.375 * wNm * 8.0;
    expect(Math.abs(shoe.susReactionN[1] - rExact) / rExact).toBeLessThan(0.01);
    expect(Math.abs(shoe.opeFrictionN - 0.30 * rExact) / (0.30 * rExact)).toBeLessThan(0.01);
    expect(Math.abs(shoe.opeDispMm[0] - 19.2)).toBeLessThan(0.1);
  });

  it("captures thermal +Y rack lift-off and corresponding drop in hot operating natural frequency", () => {
    const out = solveNonlinearPipeStressTs({
      nodesM: [[0, 0, 0], [4, 0, 0], [8, 0, 0], [8, -3, 0]],
      elements: [
        { id: "E1", startNode: 0, endNode: 1, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "straight", pressurePa: 2e6, deltaTempC: 180, fluidDensityKgM3: 800, insulationMassKgM: 4 },
        { id: "E2", startNode: 1, endNode: 2, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "welding_elbow", bendRadiusM: 0.305, pressurePa: 2e6, deltaTempC: 180, fluidDensityKgM3: 800, insulationMassKgM: 4 },
        { id: "E3", startNode: 2, endNode: 3, outerDiameterMm: 219.1, wallThicknessMm: 8.18, fittingKind: "straight", pressurePa: 2e6, deltaTempC: 180, fluidDensityKgM3: 800, insulationMassKgM: 4 },
      ],
      supports: [
        { kind: "anchor", nodeIndex: 0 },
        { kind: "rest_y", nodeIndex: 1, gapM: 0, frictionMu: 0.25, stiffnessNm: 1e9 },
        { kind: "anchor", nodeIndex: 3 },
      ],
      youngsModulusPa: 200e9, poissonsRatio: 0.3, metalDensityKgM3: 7850, thermalAlphaPerK: 12e-6,
      allowableScPa: 138e6, allowableShPa: 138e6, cyclicFactorF: 1.0, useLiberalAllowable: true, numModes: 3,
    });

    expect(out.liftedSupportCountOpe).toBe(1);
    expect(out.supportReactions[1].opeStatus).toBe("LIFT_OFF");
    expect(out.hotOperatingModesHz[0]).toBeLessThan(out.coldModesHz[0] * 0.95);
  });

  it("orders ASME B31.3 / B31J fitting SIFs monotonically and parses CAESAR II .cii neutral files", () => {
    const stub = computeB313FactorsTs("unreinforced_tee", 323.9, 9.53);
    const pad = computeB313FactorsTs("reinforced_tee", 323.9, 9.53, undefined, 9.53);
    const olet = computeB313FactorsTs("weldolet", 323.9, 9.53);
    const forged = computeB313FactorsTs("forged_tee", 323.9, 9.53);
    expect(stub.sifOutPlaneIo).toBeGreaterThan(pad.sifOutPlaneIo);
    expect(pad.sifOutPlaneIo).toBeGreaterThan(olet.sifOutPlaneIo);
    expect(olet.sifOutPlaneIo).toBeGreaterThan(forged.sifOutPlaneIo);

    const sampleCii = `
#$ VERSION
  UNITS=SI
#$ ELEMENTS
  10  20  4000  0     0     219.1  8.18  180  25
  20  30  4000  0     0     219.1  8.18  180  25 BEND
  30  40  0    -3000  0     219.1  8.18  180  25
#$ RESTRAINT
  10  ANC
  20  +Y   0.0  0.30
  20  GUIDE 3.0
  40  ANC
#$ ALLOWBLS
  138.0  138.0
`;
    const parsed = parseCaesarCiiText(sampleCii, "Steam_Line_101.cii");
    expect(parsed.nodesM.length).toBe(4);
    expect(parsed.elements.length).toBe(3);
    expect(parsed.supports.length).toBe(4);
    const solved = solveNonlinearPipeStressTs(parsed);
    expect(solved.susConverged && solved.opeConverged).toBe(true);
    expect(solved.liftedSupportCountOpe).toBe(1);
  });
});
