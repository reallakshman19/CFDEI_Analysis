import { extractOpenFoamFeatureEdges, generateOpenFoamCaseBundle, OpenFoamCaseExporter, packOpenFoamCaseToTar } from "@g3d/exporter-cfd";
import {
  D3Q19_CX,
  D3Q19_CY,
  D3Q19_CZ,
  D3Q19_OPP,
  D3Q19_Q,
  D3Q19_W,
  D3Q19_LES_WGSL,
  LbmD3Q19CpuEngine,
} from "@g3d/solver-cfd-lbm";
import { describe, expect, it } from "vitest";

describe("M5 — OpenFOAM Case Exporter & WebGPU D3Q19 LBM Airflow/Cooling", () => {
  it("satisfies exact D3Q19 lattice weight normalization, isotropy (c_s^2 = 1/3), and bounce-back involution", () => {
    let wSum = 0, mXX = 0, mYY = 0, mZZ = 0, mXY = 0;
    for (let i = 0; i < D3Q19_Q; i += 1) {
      wSum += D3Q19_W[i];
      mXX += D3Q19_W[i] * D3Q19_CX[i] * D3Q19_CX[i];
      mYY += D3Q19_W[i] * D3Q19_CY[i] * D3Q19_CY[i];
      mZZ += D3Q19_W[i] * D3Q19_CZ[i] * D3Q19_CZ[i];
      mXY += D3Q19_W[i] * D3Q19_CX[i] * D3Q19_CY[i];
      const opp = D3Q19_OPP[i];
      expect(D3Q19_OPP[opp]).toBe(i);
      expect(D3Q19_CX[i] + D3Q19_CX[opp]).toBe(0);
      expect(D3Q19_CY[i] + D3Q19_CY[opp]).toBe(0);
      expect(D3Q19_CZ[i] + D3Q19_CZ[opp]).toBe(0);
    }
    expect(wSum).toBeCloseTo(1.0, 5);
    expect(mXX).toBeCloseTo(1 / 3, 5);
    expect(mYY).toBeCloseTo(1 / 3, 5);
    expect(mZZ).toBeCloseTo(1 / 3, 5);
    expect(mXY).toBeCloseTo(0, 6);
    expect(D3Q19_LES_WGSL).toContain("@compute @workgroup_size(4, 4, 4)");
  });

  it("runs stable 3D D3Q19 Smagorinsky LES flow with positive cylinder drag Cd and thermal plume warming", () => {
    const lbm = new LbmD3Q19CpuEngine();
    lbm.reset({
      nx: 32,
      ny: 16,
      nz: 3,
      inletVelocityMs: 10,
      kinematicViscosityM2s: 1.5e-5,
      characteristicLengthM: 0.1,
      obstaclePreset: "cylinder",
      smagorinskyCs: 0.12,
      thermalEnabled: true,
      ambientTempC: 25,
      obstacleTempC: 95,
    });

    const mass0 = lbm.computeTotalFluidMass();
    const frameEarly = lbm.step(45);
    expect(frameEarly.stable).toBe(true);
    expect(frameEarly.step).toBe(45);
    expect(frameEarly.dragCoeffCd).toBeGreaterThan(0.05);
    expect(frameEarly.maxSpeedMs).toBeGreaterThan(10.0); // Flow accelerates around cylinder blockage

    // Near downwind wake behind cylinder (x = 12, y = 8) warms within 45 convective steps (3.8 cells at u_lat=0.085)
    expect(frameEarly.temperatureC[8 * 32 + 12]).toBeGreaterThan(25.0);

    // Advance >= 1.2 convective flow-through times (u_lat = 0.085 -> 20 cells needs ~235 steps) to verify full thermal plume reaches outlet
    lbm.step(200);
    const frame = lbm.step(120);
    const massEnd = lbm.computeTotalFluidMass();
    expect(frame.stable).toBe(true);
    expect(Math.abs(massEnd - mass0) / mass0).toBeLessThan(0.05);
    expect(frame.avgOutletTempC).toBeGreaterThan(25.0); // Heated cylinder plume reaches outlet
  });

  it("generates a complete OpenFOAM case (simpleFoam & buoyant) and packs a valid POSIX ustar .tar", () => {
    const exporter = new OpenFoamCaseExporter();
    const bundle = exporter.generateOpenFoamCase({
      caseName: "Valve_Aero_Test",
      solver: "buoyantBoussinesqSimpleFoam",
      turbulence: "kOmegaSST",
      inletVelocityMs: [12, 0, 0],
      kinematicViscosityM2s: 1.5e-5,
      fluidDensityKgM3: 1.225,
      ambientTempK: 298.15,
      obstacleTempK: 360.0,
      snappyRefinementLevel: 2,
      boundaryLayerCount: 3,
      maxIterations: 400,
    });

    const paths = new Set(bundle.files.map((f) => f.path));
    for (const req of [
      "0/U", "0/p", "0/k", "0/omega", "0/nut", "0/T", "0/p_rgh", "0/alphat",
      "constant/transportProperties", "constant/turbulenceProperties", "constant/g",
      "constant/triSurface/obstacle.stl", "constant/triSurface/obstacle.eMesh",
      "system/blockMeshDict", "system/snappyHexMeshDict", "system/surfaceFeatureExtractDict",
      "system/controlDict", "system/fvSchemes", "system/fvSolution", "Allrun",
    ]) {
      expect(paths.has(req)).toBe(true);
    }

    const snappy = bundle.files.find((f) => f.path === "system/snappyHexMeshDict")!.content;
    expect(snappy).toContain("obstacle.eMesh");
    expect(snappy).toContain("wakeBox");
    expect(snappy).toContain("expansionRatio 1.20");

    // Verify sharp dihedral extraction finds exactly 12 sharp edges on an indexed cube
    const h = 0.5;
    const cubePos = new Float32Array([-h,-h,-h, h,-h,-h, h,h,-h, -h,h,-h, -h,-h,h, h,-h,h, h,h,h, -h,h,h]);
    const cubeIdx = new Uint32Array([0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 2,3,7, 2,7,6, 0,4,7, 0,7,3, 1,2,6, 1,6,5]);
    const edges = extractOpenFoamFeatureEdges("obstacle", { positions: cubePos, normals: new Float32Array(cubePos.length), indices: cubeIdx }, 30);
    expect(edges.edgeCount).toBe(12);
    expect(edges.pointCount).toBe(8);
    expect(edges.eMeshText).toContain("class       featureEdgeMesh;");

    const ctrl = bundle.files.find((f) => f.path === "system/controlDict")!.content;
    expect(ctrl).toContain("buoyantBoussinesqSimpleFoam");
    expect(ctrl).toContain("forceCoeffs");

    const tar = packOpenFoamCaseToTar(bundle);
    expect(tar.byteLength % 512).toBe(0);
    // Verify ustar magic at offset 257..262 and header checksum on first entry
    const magic = new TextDecoder("ascii").decode(tar.subarray(257, 262));
    expect(magic).toBe("ustar");
    const storedChk = Number.parseInt(new TextDecoder("ascii").decode(tar.subarray(148, 154)).trim(), 8);
    let calcChk = 0;
    for (let i = 0; i < 512; i += 1) calcChk += i >= 148 && i < 156 ? 0x20 : tar[i];
    expect(storedChk).toBe(calcChk);

    // Also verify laminar simpleFoam omits k/omega/T cleanly
    const lam = generateOpenFoamCaseBundle({
      caseName: "Laminar_Check",
      solver: "simpleFoam",
      turbulence: "laminar",
      inletVelocityMs: [2, 0, 0],
      kinematicViscosityM2s: 1e-5,
      fluidDensityKgM3: 1.2,
    });
    expect(lam.files.some((f) => f.path === "0/k")).toBe(false);
    expect(lam.files.some((f) => f.path === "0/T")).toBe(false);
  });
});
