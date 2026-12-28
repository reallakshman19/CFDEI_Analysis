import {
  ContactMpcClient,
  evaluateAsmePcc1EstimateTs,
  evaluateShoeBreakawayEstimateTs,
} from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";

describe("Vertical 2 (V2.4) — AL Contact, ASME PCC-1 Bolt Pretension & Pipe-Shoe Coulomb Friction", () => {
  it("computes exact ASME PCC-1 / VDI 2230 joint stiffness factor C, gasket seating, and bolt prying", () => {
    const client = new ContactMpcClient();
    const res = client.evaluateAsmePcc1Estimate(
      {
        innerRadiusM: 0.10,
        outerRadiusM: 0.18,
        gasketOuterRadiusM: 0.135,
        boltCircleRadiusM: 0.155,
        flangeThicknessM: 0.035,
        numBolts: 12,
        boltPreloadN: 90_000,
        boltStiffnessNm: 2.5e8,
        gasketStiffnessNm3: 2.0e10,
        internalPressurePa: 6.0e6,
        externalAxialTensionN: 0,
        minGasketSeatingMpa: 12.0,
      },
      20.0
    );

    expect(res.jointStiffnessFactorC).toBeGreaterThan(0.05);
    expect(res.jointStiffnessFactorC).toBeLessThan(0.95);
    // Operating bolt force exceeds initial 90 kN preload due to C * F_hydro / N_bolts
    expect(res.estimatedOperatingBoltKn).toBeGreaterThan(90.0);
    // Operating gasket stress drops relative to initial seating stress under internal pressure
    expect(res.operatingGasketStressMpa).toBeLessThan(res.initialGasketStressMpa);
    expect(res.operatingGasketStressMpa).toBeGreaterThan(12.0);

    // Zero internal pressure and external tension must preserve exact preload and zero prying
    const zeroOp = evaluateAsmePcc1EstimateTs(
      {
        innerRadiusM: 0.10, outerRadiusM: 0.18, gasketOuterRadiusM: 0.135, boltCircleRadiusM: 0.155,
        flangeThicknessM: 0.035, numBolts: 12, boltPreloadN: 80_000, boltStiffnessNm: 2.5e8,
        gasketStiffnessNm3: 2.0e10, internalPressurePa: 0, externalAxialTensionN: 0, minGasketSeatingMpa: 12,
      },
      20.0
    );
    expect(zeroOp.estimatedOperatingBoltKn).toBeCloseTo(80.0, 2);
    expect(zeroOp.operatingGasketStressMpa).toBeCloseTo(zeroOp.initialGasketStressMpa, 2);
  });

  it("classifies pipe-shoe Coulomb STICK, SLIDING, and LIFT_OFF regimes exactly", () => {
    const base = {
      shoeLengthM: 0.3, shoeWidthM: 0.2, shoeHeightM: 0.08,
      frictionMu: 0.3, verticalLoadN: -100_000, lateralLoadN: 20_000, pipeLateralStiffnessNm: 1e6,
    };
    const stick = evaluateShoeBreakawayEstimateTs(base);
    expect(stick.predictedState).toBe("STICK");
    expect(stick.breakawayForceKn).toBeCloseTo(30.0, 2);
    expect(stick.netDrivingForceKn).toBe(0);

    const slide = evaluateShoeBreakawayEstimateTs({ ...base, lateralLoadN: 50_000 });
    expect(slide.predictedState).toBe("SLIDING");
    expect(slide.netDrivingForceKn).toBeCloseTo(20.0, 2);

    const lift = evaluateShoeBreakawayEstimateTs({ ...base, verticalLoadN: 15_000 });
    expect(lift.predictedState).toBe("LIFT_OFF");
    expect(lift.breakawayForceKn).toBe(0);
  });
});
