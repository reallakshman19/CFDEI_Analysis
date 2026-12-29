import {
  ASME_B165_FLANGES,
  ASME_MATERIALS_DB,
  buildBoltedFlangeSpecFromAsmeB165,
  buildPipeStressFromEiNetwork,
  createDefaultDocument,
  deltaTempCToDisplay,
  displaySmallToLengthM,
  displayToDeltaTempC,
  displayToForceN,
  displayToPressurePa,
  displayToStressPa,
  displayToTempC,
  evaluateAsmeMaterialAtTemp,
  evaluateAsmePcc1BoltAssembly,
  fmtPressure,
  fmtStress,
  forceNToDisplay,
  lengthMToDisplaySmall,
  lookupAsmeB165Flange,
  pressurePaToDisplay,
  stressPaToDisplay,
  tempCToDisplay,
} from "@g3d/core-contracts";
import { evaluatePipingNetwork } from "@g3d/ei-aviff";
import { solveNonlinearPipeStressTs } from "@g3d/solver-fea";
import { describe, expect, it } from "vitest";
import {
  buildComplianceMatrix,
  buildSignOffCalculationDossierHtml,
  computeDossierFingerprint,
} from "../src/ui/calculationDossierExporter";
import { buildEiDemoNetwork } from "../src/ui/eiDemoNetworks";

describe("Milestone P4 — ASME II-D Materials, B16.5/PCC-1 Flanges, Global Units & Sign-Off Dossier", () => {
  it("converts SI_MPA, METRIC_BAR, and US_CUSTOMARY units with exact round-trip precision", () => {
    for (const sys of ["SI_MPA", "METRIC_BAR", "US_CUSTOMARY"] as const) {
      expect(displaySmallToLengthM(lengthMToDisplaySmall(0.254, sys), sys)).toBeCloseTo(0.254, 8);
      expect(displayToPressurePa(pressurePaToDisplay(4.0e6, sys), sys)).toBeCloseTo(4.0e6, 2);
      expect(displayToStressPa(stressPaToDisplay(138e6, sys), sys)).toBeCloseTo(138e6, 1);
      expect(displayToTempC(tempCToDisplay(200, sys), sys)).toBeCloseTo(200, 8);
      expect(displayToDeltaTempC(deltaTempCToDisplay(150, sys), sys)).toBeCloseTo(150, 8);
      expect(displayToForceN(forceNToDisplay(90_000, sys), sys)).toBeCloseTo(90_000, 3);
    }

    // Spot-check exact physical constants
    expect(tempCToDisplay(100, "US_CUSTOMARY")).toBeCloseTo(212, 6);
    expect(lengthMToDisplaySmall(0.0254, "US_CUSTOMARY")).toBeCloseTo(1.0, 6);
    expect(pressurePaToDisplay(1e5, "METRIC_BAR")).toBeCloseTo(1.0, 6);
    expect(fmtPressure(1e6, "SI_MPA", 1)).toBe("1.0 MPa");
    expect(fmtStress(6.894757293e6, "US_CUSTOMARY", 2)).toBe("1.00 ksi");
  });

  it("interpolates ASME Section II Part D properties monotonically and flags temperature exceedances", () => {
    expect(ASME_MATERIALS_DB.length).toBeGreaterThanOrEqual(8);

    const sa106Cold = evaluateAsmeMaterialAtTemp("SA_106_B", 20);
    const sa106Mid = evaluateAsmeMaterialAtTemp("SA_106_B", 250);
    const sa106Hot = evaluateAsmeMaterialAtTemp("SA_106_B", 427);
    const sa106Over = evaluateAsmeMaterialAtTemp("SA_106_B", 500);

    // Modulus and yield strength must decrease monotonically with temperature; alpha increases
    expect(sa106Mid.youngsModulusPa).toBeLessThan(sa106Cold.youngsModulusPa);
    expect(sa106Hot.youngsModulusPa).toBeLessThan(sa106Mid.youngsModulusPa);
    expect(sa106Mid.yieldStrengthPa).toBeLessThan(sa106Cold.yieldStrengthPa);
    expect(sa106Hot.b313HotShPa).toBeLessThan(sa106Cold.b313ColdScPa);
    expect(sa106Hot.alphaMeanPerK).toBeGreaterThan(sa106Cold.alphaMeanPerK);
    expect(sa106Cold.tempWarning).toBeUndefined();
    expect(sa106Over.tempWarning).toContain("exceeds ASME max code limit");

    // Duplex 2205 has higher room-temp yield than 316L but lower max code temp (316 C vs 538 C)
    const duplex = evaluateAsmeMaterialAtTemp("SA_790_S31803", 20);
    const ss316 = evaluateAsmeMaterialAtTemp("SA_312_316L", 20);
    expect(duplex.yieldStrengthPa).toBeGreaterThan(ss316.yieldStrengthPa * 2);
    expect(evaluateAsmeMaterialAtTemp("SA_790_S31803", 360).tempWarning).toBeDefined();
  });

  it("provides ASME B16.5 flanges with monotonic class thickness/preload and valid V2.4 handoff", () => {
    expect(ASME_B165_FLANGES.length).toBeGreaterThanOrEqual(28);
    const f8_150 = lookupAsmeB165Flange("8\"", 150)!;
    const f8_300 = lookupAsmeB165Flange("8", 300)!;
    const f8_600 = lookupAsmeB165Flange("8", 600)!;
    const f8_900 = lookupAsmeB165Flange("8", 900)!;

    expect(f8_300.flangeThicknessMm).toBeGreaterThan(f8_150.flangeThicknessMm);
    expect(f8_600.flangeThicknessMm).toBeGreaterThan(f8_300.flangeThicknessMm);
    expect(f8_900.flangeThicknessMm).toBeGreaterThan(f8_600.flangeThicknessMm);

    const pcc300 = evaluateAsmePcc1BoltAssembly(f8_300, 345, 0.17);
    const pcc600 = evaluateAsmePcc1BoltAssembly(f8_600, 345, 0.17);
    expect(pcc600.totalBoltLoadKn).toBeGreaterThan(pcc300.totalBoltLoadKn);
    expect(pcc300.recommendedTorqueNm).toBeGreaterThan(200);

    const spec = buildBoltedFlangeSpecFromAsmeB165(f8_300, 40e5, 345);
    expect(spec.outerRadiusM).toBeGreaterThan(spec.boltCircleRadiusM);
    expect(spec.boltCircleRadiusM).toBeGreaterThan(spec.gasketOuterRadiusM);
    expect(spec.gasketOuterRadiusM).toBeGreaterThan(spec.innerRadiusM);
    expect(spec.numBolts).toBe(12);
  });

  it("generates an auditable print-ready Sign-Off Calculation Dossier with compliance matrix & fingerprint", () => {
    const doc = createDefaultDocument("HP Flare Line");
    const net = buildEiDemoNetwork("flare_blowdown_aiv");
    const eiRep = evaluatePipingNetwork(net);
    const { pipeStressSpec, couplingLinks } = buildPipeStressFromEiNetwork(net, 140);
    expect(()=>solveNonlinearPipeStressTs(pipeStressSpec)).toThrow(/transfer HELD/);
    const reviewed={...pipeStressSpec,sourceBasis:{...pipeStressSpec.sourceBasis!,reviewed:true},supports:[{kind:"anchor" as const,nodeIndex:0}],elements:pipeStressSpec.elements.map(e=>({...e,fittingKind:"straight" as const}))};
    const psRes = solveNonlinearPipeStressTs(reviewed);
    doc.engineering = { pipingNetwork: net, pipeStressSpec:reviewed, couplingLinks, unitSystem: "US_CUSTOMARY" };

    const input = {
      doc,
      unitSystem: "US_CUSTOMARY" as const,
      asmeMaterialId: "SA_106_B",
      designTempC: 160,
      meta: {
        projectNumber: "OMN-2026-04",
        lineOrTagNumber: "20-FL-101-A",
        clientName: "Oman LNG",
        preparedBy: "A. Engineer",
        checkedBy: "B. Principal",
        revisionCode: "B",
        notes: "Verified under blowdown & thermal operating envelope.",
      },
      pipingReport: eiRep,
      pipeStressResult: psRes,
    };

    const matrix = buildComplianceMatrix(input);
    expect(matrix.length).toBeGreaterThanOrEqual(3);
    const fp1 = computeDossierFingerprint(input);
    const fp2 = computeDossierFingerprint(input);
    expect(fp1).toBe(fp2);

    const html = buildSignOffCalculationDossierHtml(input);
    expect(html).toContain("Engineering Sign-Off Calculation Dossier");
    expect(html).toContain("OMN-2026-04");
    expect(html).toContain("20-FL-101-A");
    expect(html).toContain("ASME SA-106 Gr. B");
    expect(html).toContain("US Customary");
    expect(html).toContain("ksi");
    expect(html).toContain(fp1);
    expect(html).toContain("@media print");
  });
});
