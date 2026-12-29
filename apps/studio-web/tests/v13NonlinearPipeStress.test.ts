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

  it("parses CAESAR II v14 multi-line neutral blocks (#$ CONTROL, glued exponents, 15-line elements, CNODE coupling) and solves via sparse skyline", () => {
    const mkElem15 = (
      from: number, to: number, dx: number, dy: number, dz: number, od: number, wt: number,
      t1: number, p1: number, name: string, iel: number[]
    ) => {
      const f = new Array<number>(53).fill(0);
      f[0] = from; f[1] = to; f[2] = dx; f[3] = dy; f[4] = dz; f[5] = od; f[6] = wt;
      f[9] = t1; f[10] = 40.00459; f[11] = -50.0; f[18] = p1; f[31] = 1.099e-4;
      const fmt = (v: number) => v.toExponential(6).toUpperCase().replace("E", "E");
      const rows: string[] = [];
      for (let r = 0; r < 9; r += 1) {
        const slice = f.slice(r * 6, r * 6 + 6);
        if (r === 1) {
          // Glue a negative exponent immediately after positive value (no separating space), matching Fortran 6E13.6
          rows.push(`   ${fmt(f[6])} ${fmt(f[7])} ${fmt(f[8])} ${fmt(f[9])} ${fmt(f[10])}${fmt(f[11])}`);
        } else {
          rows.push("   " + slice.map(fmt).join(" "));
        }
      }
      rows.push(name === "0" ? "  0" : `  ${name.length} ${name}`);
      rows.push("  4 LINE");
      rows.push("             -1            -1");
      const ielFull = Array.from({ length: 18 }, (_, k) => iel[k] ?? 0);
      for (let r = 0; r < 3; r += 1) {
        rows.push("   " + ielFull.slice(r * 6, r * 6 + 6).join(" "));
      }
      return rows.join("\n");
    };

    const mkRest24 = (node: number, code: number, k: number, gap: number, mu: number, cnode: number, dir: [number, number, number]) => {
      const slot = (n: number, c: number, st: number, g: number, m: number, cn: number, d: [number, number, number]) => [
        `   ${n.toExponential(6)} ${c.toExponential(6)} ${st.toExponential(6)} ${g.toExponential(6)} ${m.toExponential(6)} ${cn.toExponential(6)}`,
        `   ${d[0].toExponential(6)} ${d[1].toExponential(6)} ${d[2].toExponential(6)}`,
        "           0",
        "           0",
      ].join("\n");
      return [
        slot(node, code, k, gap, mu, cnode, dir),
        ...Array.from({ length: 5 }, () => slot(0, 0, 0, 0, 0, 0, [0, 0, 0])),
      ].join("\n");
    };

    const bendBlock = [
      "   2.286000E+02 0.000000E+00-2.020200E+00 2.900000E+01 0.000000E+00 0.000000E+00",
      "   0.000000E+00 0.000000E+00 0.000000E+00 7.112000E+00 0.000000E+00 0.000000E+00",
      "   0.000000E+00 0.000000E+00",
    ].join("\n");
    const allowBlock = [
      "   0.000000E+00 0.000000E+00 0.000000E+00 2.031977E+05 1.000000E+00 1.000000E+00",
      "   1.000000E+00 0.000000E+00 0.000000E+00 9.999990E+03 0.000000E+00 5.300000E+01",
      ...Array.from({ length: 26 }, () => "   0.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00"),
    ].join("\n");
    const sifBlock = [
      "   3.000000E+01 3.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00",
      ...Array.from({ length: 13 }, () => "   0.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00"),
    ].join("\n");

    const neutralCii = [
      "#$ VERSION ",
      "   5.00000 14.0000 1256",
      "#$ CONTROL ",
      "              4            0            0            0            1            0",
      "              1            1            0            4            0            0",
      "              0            0            0            1            1            0",
      "              0",
      "#$ ELEMENTS",
      mkElem15(10, 20, 3000, 0, 0, 168.3, 7.11, 120, 9200, "FLANGE_FLG_900", [0, 1, 0, 1, 0, 0, 0, 0, 0, 1]),
      mkElem15(20, 30, 0, 0, 3000, 168.3, 7.11, 120, 9200, "0", [1, 0, 0, 2, 0, 0, 0, 0, 0, 1, 1]),
      mkElem15(30, 40, 3000, 0, 0, 114.3, 6.02, 120, 9200, "0", [0, 0, 0, 3, 0, 0, 0, 0, 0, 1, 0, 0, 1]),
      // Separate component linked strictly through anchor CNODE 10 <-> 11
      mkElem15(11, 51610, -2500, 0, 0, 168.3, 6.3, 80, 700, "FLANGE_FLG_600", [0, 0, 0, 4]),
      "#$ BEND    ",
      bendBlock,
      "#$ RIGID   ",
      "   1.499926E+02 0.000000E+00",
      "#$ RESTRANT",
      // Tie node 10 <-> pipe node 11 + anchor 40 + +Y 20 + guide 30 + soil 51610
      mkRest24(10, 1, 1.75127e12, 0, 0, 11, [0, 0, 0]),
      mkRest24(20, 14, 1.75127e12, 0, 0.3, 0, [0, 1, 0]),
      mkRest24(40, 1, 1.75127e12, 0, 0, 41, [0, 0, 0]),
      mkRest24(51610, 36, 9.165e4, 0, 0, 0, [0, 1, 0]),
      "#$ ALLOWBLS",
      allowBlock,
      "#$ SIF&TEES",
      sifBlock,
      "#$ REDUCERS",
      "   1.143000E+02 6.020000E+00 0.000000E+00 0.000000E+00 0.000000E+00",
      "   0.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00 0.000000E+00",
      "#$ UNITS   ",
      "   2.540000E+01 4.448220E+00 4.535920E-01 1.129850E-01 1.129850E-01 6.894760E+00",
      "   5.555560E-01-1.777780E+01 6.894760E+00 6.894760E+00 2.768000E-02 2.768000E-02",
      "   2.768000E-02 1.751270E+00 1.129850E-01 1.751270E+00 1.000000E+00 6.894760E+00",
      "   2.540000E-02 2.540000E+01 2.540000E+01 2.540000E+01",
      "  SI (mm)",
      "#$ COORDS  ",
      "              1",
      "             10 0.000000E+00 0.000000E+00 0.000000E+00",
    ].join("\n");

    const parsed = parseCaesarCiiText(neutralCii, "Neutral_V14.CII");
    expect(parsed.nodesM.length).toBe(5);
    expect(parsed.elements.length).toBe(4);
    expect(parsed.elements[0].deltaTempC).toBeCloseTo(99, 1);
    expect(parsed.elements[0].pressurePa).toBeCloseTo(9200e3, -2);
    expect(parsed.elements[1].fittingKind).toBe("welding_elbow");
    expect(parsed.elements[1].bendRadiusM).toBeCloseTo(0.2286, 4);
    expect(parsed.ciiMeta?.rigidElementCount).toBe(1);
    expect(parsed.ciiMeta?.reducerCount).toBe(1);
    expect(parsed.allowableScPa).toBeCloseTo(203.1977e6, -3);
    expect(parsed.allowableShPa).toBeCloseTo(203.1977e6, -3);
    expect(parsed.nodesM.some((p) => Math.abs(p[0] + 2.5) < 1e-4 && Math.abs(p[2]) < 1e-4)).toBe(true);
    const solved = solveNonlinearPipeStressTs(parsed);
    expect(solved.susConverged && solved.opeConverged && solved.occConverged).toBe(true);
    expect(Number.isFinite(solved.maxSusRatio) && solved.maxSusRatio > 0).toBe(true);
  });

  it("solves large >180-DOF pipe runs quickly with sparse skyline LDLT and nonlinear rest_y friction", () => {
    const nNodes = 46;
    const nodesM = Array.from({ length: nNodes }, (_, i): [number, number, number] => [i * 2.0, 0, i >= 22 ? (i - 22) * 0.5 : 0]);
    const elements = Array.from({ length: nNodes - 1 }, (_, i) => ({
      id: `P-${i + 1}`,
      startNode: i,
      endNode: i + 1,
      outerDiameterMm: 219.1,
      wallThicknessMm: 8.18,
      fittingKind: i === 21 ? ("welding_elbow" as const) : ("straight" as const),
      bendRadiusM: i === 21 ? 0.305 : undefined,
      pressurePa: 4e6,
      deltaTempC: 110,
      fluidDensityKgM3: 820,
    }));
    const supports = [
      { kind: "anchor" as const, nodeIndex: 0 },
      { kind: "anchor" as const, nodeIndex: nNodes - 1 },
      ...Array.from({ length: 10 }, (_, k) => ({
        kind: "rest_y" as const,
        nodeIndex: 4 + k * 4,
        gapM: 0,
        frictionMu: 0.3,
      })),
    ];
    const t0 = performance.now();
    const res = solveNonlinearPipeStressTs({
      name: "Sparse_276DOF_Loop",
      nodesM,
      elements,
      supports,
      youngsModulusPa: 200e9,
      poissonsRatio: 0.3,
      metalDensityKgM3: 7850,
      thermalAlphaPerK: 12e-6,
      allowableScPa: 138e6,
      allowableShPa: 138e6,
    });
    expect(res.dofCount).toBe(276);
    expect(res.susConverged && res.opeConverged && res.occConverged).toBe(true);
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(res.maxOpeDispMm).toBeGreaterThan(0.5);
  });
});
