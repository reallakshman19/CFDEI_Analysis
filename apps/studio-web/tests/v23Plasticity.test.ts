import {
  computeLameHillReferenceTs,
  evalHardeningStressPa,
  evaluateAsmeLocalStrainLimitTs,
  PlasticityClient,
  sampleHardeningCurveTs,
} from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";

describe("Vertical 2 (V2.3) — J2 Elastoplastic Hardening & ASME VIII Div. 2 Part 5 Limit-Load", () => {
  it("computes exact Lamé initial yield and Hill plastic collapse pressures for thick cylinders", () => {
    // r_i = 0.1, r_o = 0.2 (k=2), sy = 250 MPa
    // p_y = (250/sqrt(3))*(1 - 1/4) = 250/Math.sqrt(((-1-5/3)**2+(5/3-.2)**2+(.2+1)**2)/2) MPa; p_lim = (2/sqrt(3))*250*ln(2) = 200.094 MPa
    const ref = computeLameHillReferenceTs(0.1, 0.2, 250e6);
    expect(ref.lameInitialYieldMpa).toBeCloseTo(250/Math.sqrt(((-1-5/3)**2+(5/3-.2)**2+(.2+1)**2)/2), 2);
    expect(ref.hillPlasticCollapseMpa).toBeCloseTo(200.094, 2);
    expect(ref.hillPlasticCollapseMpa / ref.lameInitialYieldMpa).toBeGreaterThan(1.8);
  });

  it("evaluates Perfectly-Plastic, Bilinear Isotropic, and Voce Saturation hardening monotonically", () => {
    const e = 200e9;
    const sy0 = 250e6;
    expect(evalHardeningStressPa(e, sy0, { kind: "perfectly_plastic" }, 0.05)).toBeCloseTo(sy0, 1);

    // Bilinear Et = 20 GPa -> H = E*Et/(E-Et) = 22.222 GPa -> at peeq=0.0045 -> sy = 350 MPa
    const bi = evalHardeningStressPa(e, sy0, { kind: "linear_isotropic", tangentModulusPa: 20e9 }, 0.0045);
    expect(bi / 1e6).toBeCloseTo(350.0, 2);

    // Voce saturation approaches saturationStressPa + linearH*peeq
    const voce = sampleHardeningCurveTs(e, sy0, {
      kind: "voce_saturation",
      linearHPa: 0,
      saturationStressPa: 410e6,
      exponentDelta: 40,
    }, 0.1);
    expect(voce[0]).toEqual({ strain: 0, stressMpa: 0 });
    expect(voce[voce.length - 1].stressMpa).toBeGreaterThan(395);
    expect(voce[voce.length - 1].stressMpa).toBeLessThanOrEqual(410.01);
  });

  it("enforces ASME Section VIII Div. 2 Part 5 triaxiality strain-limit knockdown", () => {
    const client = new PlasticityClient();
    // At uniaxial tension (triaxiality = 1/3), local limit == uniaxial limit eps_Lu (0.25 for carbon steel)
    const uni = client.evaluateAsmeLocalStrainLimit(1 / 3, 0.05, "carbon_steel");
    expect(uni.localStrainLimit).toBeCloseTo(0.25, 3);
    expect(uni.passesLocalFailure).toBe(true);

    // High hydrostatic triaxiality (1.5) dramatically reduces allowable plastic strain in carbon steel
    const highTriax = evaluateAsmeLocalStrainLimitTs(1.5, 0.05, "carbon_steel");
    expect(highTriax.localStrainLimit).toBeLessThan(0.04);
    expect(highTriax.passesLocalFailure).toBe(false);

    // Austenitic stainless (alpha_sl = 0.6) retains much higher ductility under triaxiality than carbon steel
    const ssTriax = evaluateAsmeLocalStrainLimitTs(1.5, 0.05, "stainless_304_316");
    expect(ssTriax.localStrainLimit).toBeGreaterThan(highTriax.localStrainLimit * 5);
    expect(ssTriax.passesLocalFailure).toBe(true);
  });
});
