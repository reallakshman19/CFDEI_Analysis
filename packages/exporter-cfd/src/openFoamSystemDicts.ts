import {physicalBoundaryForceFunctions} from "./physicalBoundaryForceDicts";
import type { OpenFoamCaseFile, OpenFoamCaseSpec, Vec3 } from "@g3d/core-contracts";
import type { InternalPipeGeometry } from "./internalPipeMeshGen";
import { isLesOrDesModel } from "./openFoamMultiphaseDicts";
import type { StlBounds } from "./stlWriter";
import {openFoamPatchNames} from "./openFoamPatchNames";

export function foamHeader(cls: string, loc: string, obj: string): string {
  return `FoamFile
{
    version     2.0;
    format      ascii;
    class       ${cls};
    location    "${loc}";
    object      ${obj};
}
// * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * //
`;
}

export interface SystemDictParams {
  cleanName: string;
  stlName: string;
  wallPatch: string;
  isInternal: boolean;
  internalGeom: InternalPipeGeometry | null;
  stlFilename: string;
  eMeshFilename: string;
  hasFeatureEdges: boolean;
  spec: OpenFoamCaseSpec;
  bounds: StlBounds;
  domMin: Vec3;
  domMax: Vec3;
  nx: number;
  ny: number;
  nz: number;
  charLen: number;
  uMag: number;
  refineLvl: number;
  nLayers: number;
  maxIter: number;
  isTransient: boolean;
}

export function buildOpenFoamSystemFiles(p: SystemDictParams): OpenFoamCaseFile[] {
  const [x0, y0, z0] = p.domMin;
  const [x1, y1, z1] = p.domMax;
  const lx = x1 - x0;
  const by = Math.max(1e-3, p.bounds.max[1] - p.bounds.min[1]);
  const bz = Math.max(1e-3, p.bounds.max[2] - p.bounds.min[2]);
  const aRef = p.internalGeom ? p.internalGeom.aRef : Math.max(1e-5, by * bz);

  const locInMesh: Vec3 = p.internalGeom
    ? p.internalGeom.locationInMesh
    : [x0 + 0.05 * lx, 0.5 * (y0 + y1), 0.5 * (z0 + z1)];

  const files: OpenFoamCaseFile[] = [];
  const physicalPatches=openFoamPatchNames(p.isInternal,p.stlName);

  files.push({
    path: "system/blockMeshDict",
    content: `${foamHeader("dictionary", "system", "blockMeshDict")}
scale 1;
vertices
(
    (${x0} ${y0} ${z0})
    (${x1} ${y0} ${z0})
    (${x1} ${y1} ${z0})
    (${x0} ${y1} ${z0})
    (${x0} ${y0} ${z1})
    (${x1} ${y0} ${z1})
    (${x1} ${y1} ${z1})
    (${x0} ${y1} ${z1})
);
blocks
(
    hex (0 1 2 3 4 5 6 7) (${p.nx} ${p.ny} ${p.nz}) simpleGrading (1 1 1)
);
boundary
(
    inlet  { type patch; faces ((0 4 7 3)); }
    outlet { type patch; faces ((1 2 6 5)); }
    sides  { type patch; faces ((0 1 5 4) (3 7 6 2) (0 3 2 1) (4 5 6 7)); }
);
`,
  });

  const featureAngle = Math.max(10, Math.min(85, p.spec.featureAngleDeg ?? 30));
  const useWake = p.spec.enableWakeRefinement !== false;
  const wakeLvl = p.spec.wakeRefinementLevel ?? p.refineLvl;
  const expRatio = Math.max(1.05, Math.min(1.5, p.spec.expansionRatio ?? 1.2));
  const wakeMin: Vec3 = p.internalGeom
    ? p.internalGeom.wakeMin
    : [p.bounds.min[0] - 0.35 * p.charLen, p.bounds.min[1] - 0.8 * p.charLen, p.bounds.min[2] - 0.8 * p.charLen];
  const wakeMax: Vec3 = p.internalGeom
    ? p.internalGeom.wakeMax
    : [Math.min(x1 - 0.2 * p.charLen, p.bounds.max[0] + 2.5 * p.charLen), p.bounds.max[1] + 0.8 * p.charLen, p.bounds.max[2] + 0.8 * p.charLen];

  files.push({
    path: "system/surfaceFeatureExtractDict",
    content: `${foamHeader("dictionary", "system", "surfaceFeatureExtractDict")}
${p.stlFilename}
{
    extractionMethod    extractFromSurface;
    extractFromSurfaceCoeffs
    {
        includedAngle   ${Math.round(180 - featureAngle)};
    }
    writeObj            no;
}
`,
  });

  files.push({
    path: "system/snappyHexMeshDict",
    content: `${foamHeader("dictionary", "system", "snappyHexMeshDict")}
castellatedMesh true;
snap            true;
addLayers       ${p.nLayers > 0 ? "true" : "false"};

geometry
{
    ${p.stlFilename} { type triSurfaceMesh; name ${p.stlName}; }${useWake ? `
    wakeBox
    {
        type    searchableBox;
        min     (${wakeMin[0].toFixed(4)} ${wakeMin[1].toFixed(4)} ${wakeMin[2].toFixed(4)});
        max     (${wakeMax[0].toFixed(4)} ${wakeMax[1].toFixed(4)} ${wakeMax[2].toFixed(4)});
    }` : ""}
}

castellatedMeshControls
{
    maxLocalCells 200000;
    maxGlobalCells 2000000;
    minRefinementCells 10;
    nCellsBetweenLevels 3;
    features (${p.hasFeatureEdges ? `
        { file "${p.eMeshFilename}"; level ${p.refineLvl + 1}; }` : ""}
    );
    refinementSurfaces
    {
        ${p.stlName}
        {
            level (${p.refineLvl} ${p.refineLvl + 1});${p.isInternal ? `
            regions
            {
                inlet    { level (${p.refineLvl} ${p.refineLvl}); patchInfo { type patch; } }
                outlet   { level (${p.refineLvl} ${p.refineLvl}); patchInfo { type patch; } }
                pipeWall { level (${p.refineLvl} ${p.refineLvl + 1}); patchInfo { type wall; } }
            }` : `\n            patchInfo { type wall; }`}
        }
    }
    resolveFeatureAngle ${featureAngle};
    refinementRegions
    {${useWake ? `
        wakeBox
        {
            mode    inside;
            levels  ((1.0 ${wakeLvl}));
        }` : ""}
    }
    locationInMesh (${locInMesh[0].toFixed(4)} ${locInMesh[1].toFixed(4)} ${locInMesh[2].toFixed(4)});
    allowFreeStandingZoneFaces true;
}

snapControls { nSmoothPatch 3; tolerance 2.0; nSolveIter 30; nRelaxIter 5; }

addLayersControls
{
    relativeSizes true;
    layers { "${p.wallPatch}.*" { nSurfaceLayers ${p.nLayers}; } }
    expansionRatio ${expRatio.toFixed(2)};
    finalLayerThickness 0.35;
    minThickness 0.1;
    nGrow 0;
    featureAngle ${Math.min(135, Math.max(60, featureAngle * 2))};
    nRelaxIter 3;
    nSmoothSurfaceNormals 1;
    nSmoothNormals 3;
    nSmoothThickness 10;
    maxFaceThicknessRatio 0.5;
    maxThicknessToMedialRatio 0.3;
    minMedianAxisAngle 90;
    nBufferCellsNoExtrude 0;
    nLayerIter 30;
}

meshQualityControls
{
    maxNonOrtho 65;
    maxBoundarySkewness 20;
    maxInternalSkewness 4;
    maxConcave 80;
    minVol 1e-13;
    minTetQuality -1e30;
    minArea -1;
    minTwist 0.02;
    minDeterminant 0.001;
    minFaceWeight 0.02;
    minVolRatio 0.01;
    minTriangleTwist -1;
    nSmoothScale 4;
    errorReduction 0.75;
}
mergeTolerance 1e-6;
`,
  });

  const isCompressible = p.spec.solver === "rhoPimpleFoam";
  const isVof = p.spec.solver === "interFoam";
  const isLes = isLesOrDesModel(p.spec.turbulence);
  const physicalForceBlocks=physicalBoundaryForceFunctions(p.spec,physicalPatches),forceHistory=!!physicalForceBlocks;
  const stride=p.spec.forceFieldWriteIntervalSteps;
  if(stride!==undefined&&(!forceHistory||!p.isTransient||!Number.isInteger(stride)||stride<1||stride>p.maxIter||p.maxIter%stride!==0))throw Error("Explicit face-field write stride must divide transient step count.");
  const dt = isCompressible ? 1e-5 : isVof ? 0.001 : p.isTransient ? (forceHistory?p.spec.forceTimeStepS!:0.005) : 1;
  const endT = isCompressible ? (p.maxIter * dt).toFixed(5) : p.isTransient ? (forceHistory?p.maxIter*dt:(p.maxIter * 0.005).toFixed(3)) : p.maxIter;

  files.push({
    path: "system/controlDict",
    content: `${foamHeader("dictionary", "system", "controlDict")}
application     ${p.spec.solver};
startFrom       startTime;
startTime       0;
stopAt          endTime;
endTime         ${endT};
deltaT          ${dt};${isVof ? "\nadjustTimeStep  yes;\nmaxCo           0.45;\nmaxAlphaCo      0.45;\nmaxDeltaT       0.005;" : ""}
writeControl    timeStep;
writeInterval   ${forceHistory&&p.isTransient?(stride??p.maxIter):Math.max(20, Math.floor(p.maxIter / 5))};
purgeWrite      0;
writeFormat     ascii;
writePrecision  ${forceHistory?14:6};
writeCompression off;
timeFormat      general;
timePrecision   ${forceHistory?12:6};
runTimeModifiable true;

functions
{
    ${physicalForceBlocks}
    forceCoeffs1
    {
        type            forceCoeffs;
        libs            ("libforces.so");
        writeControl    timeStep;
        writeInterval   1;
        patches         (${p.wallPatch});
        rho             rhoInf;
        rhoInf          ${p.spec.fluidDensityKgM3};
        liftDir         (0 1 0);
        dragDir         (1 0 0);
        CofR            (${(p.internalGeom ? p.internalGeom.cofr[0] : 0.5 * (p.bounds.min[0] + p.bounds.max[0])).toFixed(4)} ${(p.internalGeom ? p.internalGeom.cofr[1] : 0.5 * (p.bounds.min[1] + p.bounds.max[1])).toFixed(4)} ${(p.internalGeom ? p.internalGeom.cofr[2] : 0.5 * (p.bounds.min[2] + p.bounds.max[2])).toFixed(4)});
        pitchAxis       (0 0 1);
        magUInf         ${p.uMag.toFixed(4)};
        lRef            ${p.charLen.toFixed(4)};
        Aref            ${aRef.toExponential(4)};
    }${isCompressible || p.isInternal ? `
    acousticProbes
    {
        type            probes;
        libs            ("libsampling.so");
        writeControl    timeStep;
        writeInterval   1;
        fields          (${isVof ? "p_rgh alpha.water" : "p"} U);
        probeLocations
        (
${(p.internalGeom
  ? p.internalGeom.probeLocations
  : [[p.bounds.max[0] + 0.5 * p.charLen, 0.5 * (p.bounds.min[1] + p.bounds.max[1]), 0.5 * (p.bounds.min[2] + p.bounds.max[2])] as Vec3]
).map((pt) => `            (${pt[0].toFixed(4)} ${pt[1].toFixed(4)} ${pt[2].toFixed(4)})`).join("\n")}
        );
    }` : ""}
${p.isInternal&&!isCompressible&&!isVof?[
...[physicalPatches.inlet,physicalPatches.outlet].map((patch,i)=>`    ${i===0?"signedInletFlux":"signedOutletFlux"}
    {
        type surfaceFieldValue;
        libs ("libfieldFunctionObjects.so");
        writeControl writeTime;
        regionType patch;
        name ${patch};
        operation sum;
        fields (phi);
        writeFields false;
    }`),
...[physicalPatches.inlet,physicalPatches.outlet].map((patch,i)=>`    ${i===0?"meanInletPressure":"meanOutletPressure"}
    {
        type surfaceFieldValue;
        libs ("libfieldFunctionObjects.so");
        writeControl writeTime;
        regionType patch;
        name ${patch};
        operation areaAverage;
        fields (p);
        writeFields false;
    }`)].join("\n"):""}
    midPlane
    {
        type            surfaces;
        libs            ("libsampling.so");
        writeControl    writeTime;
        surfaceFormat   vtk;
        fields          (${isVof ? "U p_rgh alpha.water" : "U p"});
        interpolationScheme cellPoint;
        surfaces
        {
            zNormal
            {
                type        cuttingPlane;
                planeType   pointAndNormal;
                pointAndNormalDict
                {
                    point   (${(0.5 * (p.bounds.min[0] + p.bounds.max[0])).toFixed(4)} ${(0.5 * (p.bounds.min[1] + p.bounds.max[1])).toFixed(4)} ${(p.isInternal ? 0 : 0.5 * (p.bounds.min[2] + p.bounds.max[2])).toFixed(4)});
                    normal  (0 0 1);
                }
                interpolate true;
            }
        }
    }
}
`,
  });

  files.push({
    path: "system/fvSchemes",
    content: `${foamHeader("dictionary", "system", "fvSchemes")}
ddtSchemes      { default ${p.isTransient ? (isCompressible || isLes ? "backward" : "Euler") : "steadyState"}; }
gradSchemes     { default Gauss linear; grad(U) cellLimited Gauss linear 1; }
divSchemes
{
    default                     none;
    div(phi,U)                  ${isLes ? "Gauss LUST grad(U)" : "bounded Gauss linearUpwind grad(U)"};
    div(rhoPhi,U)               Gauss linearUpwind grad(U);
    div(phi,alpha)              Gauss vanLeer;
    div(phirb,alpha)            Gauss linear;
    div(phi,k)                  bounded Gauss upwind;
    div(phi,omega)              bounded Gauss upwind;
    div(phi,epsilon)            bounded Gauss upwind;
    div(phi,nuTilda)            bounded Gauss upwind;
    div(phi,K)                  bounded Gauss upwind;
    div(phi,h)                  bounded Gauss limitedLinear 1;
    div(phi,T)                  bounded Gauss linearUpwind default;
    div(((rho*nuEff)*dev2(T(grad(U))))) Gauss linear;
    div((nuEff*dev2(T(grad(U))))) Gauss linear;
}
laplacianSchemes { default Gauss linear corrected; }
interpolationSchemes { default linear; }
snGradSchemes   { default corrected; }
wallDist        { method meshWave; }
`,
  });

  files.push({
    path: "system/fvSolution",
    content: `${foamHeader("dictionary", "system", "fvSolution")}
solvers
{
    "alpha.water.*"
    {
        nAlphaCorr      2;
        nAlphaSubCycles 2;
        cAlpha          1;
        MULESCorr       yes;
        nLimiterIter    5;
        solver          smoothSolver;
        smoother        symGaussSeidel;
        tolerance       1e-8;
        relTol          0;
    }
    "p|pcorr|p_rgh" { solver GAMG; tolerance 1e-7; relTol 0.01; smoother GaussSeidel; }
    "(U|k|omega|epsilon|nuTilda|K|h|T)" { solver smoothSolver; smoother symGaussSeidel; tolerance 1e-6; relTol 0.1; }${forceHistory&&p.isTransient?`
    "pFinal|pcorrFinal" { solver GAMG; tolerance 1e-9; relTol 0; smoother GaussSeidel; }
    "(U|k|omega|epsilon|nuTilda)Final" { solver smoothSolver; smoother symGaussSeidel; tolerance 1e-8; relTol 0; }`:""}
}
SIMPLE
{
    nNonOrthogonalCorrectors 1;
    consistent yes;
    residualControl { "p|p_rgh" 1e-4; U 1e-4; "(k|omega|epsilon|T)" 1e-4; }
}
PIMPLE { nOuterCorrectors 2; nCorrectors 2; nNonOrthogonalCorrectors 1; }
relaxationFactors
{
    fields    { p 0.3; p_rgh 0.3; }
    equations { U 0.7; k 0.7; omega 0.7; epsilon 0.7; T 0.7; }
}
`,
  });

  const vofWarn = isVof && (p.spec.operatingPressureBarg ?? 0) > 40 ? 'echo "CAUTION: Operating P > 40 barg exceeds VOF piston-slug envelope (MP_BM_2B)."\\n' : "";
  files.push({
    path: "Allrun",
    content: `#!/bin/sh
cd "\${0%/*}" || exit 1
${vofWarn}echo "==> Generating background blockMesh..."
blockMesh > log.blockMesh 2>&1 || exit 1
echo "==> Verifying CAD feature edges..."
surfaceFeatureExtract > log.surfaceFeatureExtract 2>&1 || true
echo "==> Snapping CAD geometry (${p.stlFilename})..."
snappyHexMesh -overwrite > log.snappyHexMesh 2>&1 || exit 1
echo "==> Running checkMesh..."
checkMesh > log.checkMesh 2>&1 || exit 1
echo "==> Running ${p.spec.solver}..."
${p.spec.solver} > log.${p.spec.solver} 2>&1 || exit 1
echo "==> Done! Open ${p.cleanName}.foam in ParaView."
touch ${p.cleanName}.foam
`,
  });

  files.push({
    path: "system/decomposeParDict",
    content: `${foamHeader("dictionary", "system", "decomposeParDict")}
numberOfSubdomains 4;
method          scotch;
`,
  });

  return files;
}
