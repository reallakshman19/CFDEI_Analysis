import { generateOpenFoamCaseBundle, packOpenFoamCaseToTar } from "@g3d/exporter-cfd";
import {
  OpenFoamDaemonClient,
  parseCheckMeshLog,
  parseForceCoeffsDat,
  parseOpenFoamResidualsLog,
  parseVtkPolyDataSlice,
} from "@g3d/solver-cfd-lbm";
import { describe, expect, it } from "vitest";

describe("Vertical 3 — WSL2 OpenFOAM Daemon Parsers, VTK Slice & Case Upgrade", () => {
  it("parses real OpenFOAM simpleFoam/buoyant stdout residuals across multiple iterations", () => {
    const sampleLog = `
Time = 1
smoothSolver:  Solving for Ux, Initial residual = 0.8123, Final residual = 0.012, No Iterations 3
smoothSolver:  Solving for Uy, Initial residual = 0.4510, Final residual = 0.008, No Iterations 3
GAMG:  Solving for p, Initial residual = 0.9912, Final residual = 0.009, No Iterations 6
smoothSolver:  Solving for k, Initial residual = 0.5100, Final residual = 0.005, No Iterations 2
smoothSolver:  Solving for omega, Initial residual = 0.3900, Final residual = 0.004, No Iterations 2
ExecutionTime = 0.42 s

Time = 2
smoothSolver:  Solving for Ux, Initial residual = 0.1250, Final residual = 0.002, No Iterations 2
GAMG:  Solving for p, Initial residual = 0.2140, Final residual = 0.001, No Iterations 4
smoothSolver:  Solving for T, Initial residual = 0.0880, Final residual = 0.001, No Iterations 2
`;
    const pts = parseOpenFoamResidualsLog(sampleLog);
    expect(pts.length).toBe(2);
    expect(pts[0].timeStep).toBe(1);
    expect(pts[0].ux).toBeCloseTo(0.8123, 4);
    expect(pts[0].p).toBeCloseTo(0.9912, 4);
    expect(pts[0].omega).toBeCloseTo(0.39, 4);
    expect(pts[1].timeStep).toBe(2);
    expect(pts[1].t).toBeCloseTo(0.088, 4);
  });

  it("parses checkMesh quality metrics and flags Mesh OK vs failed checks", () => {
    const okLog = `
Mesh stats
    points:           74120
    faces:            212400
    cells:            68500
Checking geometry...
    Max aspect ratio = 12.4 OK.
    Mesh non-orthogonality Max: 44.8 average: 6.9
    Max skewness = 1.95 OK.
Mesh OK.
`;
    const audit = parseCheckMeshLog(okLog);
    expect(audit.passed).toBe(true);
    expect(audit.cells).toBe(68500);
    expect(audit.maxNonOrthoDeg).toBeCloseTo(44.8, 1);
    expect(audit.maxSkewness).toBeCloseTo(1.95, 2);

    const badAudit = parseCheckMeshLog("cells: 1000\nFailed 2 mesh checks.\n");
    expect(badAudit.passed).toBe(false);
  });

  it("parses OpenFOAM postProcessing forceCoeffs coefficient.dat headers dynamically", () => {
    const dat = `
# Force coefficients
# Time          Cd              Cd(f)           Cd(r)           Cl              CmPitch
10              1.4250          0.7100          0.7150          0.0820          -0.0120
20              1.1820          0.5910          0.5910         -0.0150          -0.0040
`;
    const pts = parseForceCoeffsDat(dat);
    expect(pts.length).toBe(2);
    expect(pts[0].cd).toBeCloseTo(1.425, 3);
    expect(pts[0].cl).toBeCloseTo(0.082, 3);
    expect(pts[1].timeStep).toBe(20);
    expect(pts[1].cd).toBeCloseTo(1.182, 3);
  });

  it("parses OpenFOAM ASCII VTK POLYDATA surface slices (U & p) and emits decomposeParDict + midPlane", () => {
    const vtk = `# vtk DataFile Version 2.0
zNormal
ASCII
DATASET POLYDATA
POINTS 4 float
0 0 0
1 0 0
1 1 0
0 1 0
POLYGONS 1 5
4 0 1 2 3
POINT_DATA 4
FIELD attributes 2
U 3 4 float
10 0 0
12 5 0
15 0 0
0 0 0
p 1 4 float
50 -20 -10 100
`;
    const slice = parseVtkPolyDataSlice(vtk);
    expect(slice.pointCount).toBe(4);
    expect(slice.triangleCount).toBe(2); // 1 quad fan-triangulated into 2 tris
    expect(slice.speedMsF32[1]).toBeCloseTo(13, 4); // hypot(12, 5) = 13
    expect(slice.maxSpeedMs).toBeCloseTo(15, 4);
    expect(slice.minPressure).toBeCloseTo(-20, 4);
    expect(slice.maxPressure).toBeCloseTo(100, 4);

    // Verify exporter-cfd now includes decomposeParDict and midPlane surfaces functionObject
    const bundle = generateOpenFoamCaseBundle({
      caseName: "WSL2_V3_Check",
      solver: "simpleFoam",
      turbulence: "kOmegaSST",
      inletVelocityMs: [15, 0, 0],
      kinematicViscosityM2s: 1.5e-5,
      fluidDensityKgM3: 1.225,
    });
    expect(bundle.files.some((f) => f.path === "system/decomposeParDict")).toBe(true);
    const ctrl = bundle.files.find((f) => f.path === "system/controlDict")!.content;
    expect(ctrl).toContain("midPlane");
    expect(ctrl).toContain("surfaceFormat   vtk;");
    expect(packOpenFoamCaseToTar(bundle).byteLength % 512).toBe(0);

    const client = new OpenFoamDaemonClient("http://127.0.0.1:7842/");
    expect(client.getBaseUrl()).toBe("http://127.0.0.1:7842");
    expect(client.getSolvedArchiveUrl("job_1")).toBe("http://127.0.0.1:7842/api/jobs/job_1/archive");
  });
});
