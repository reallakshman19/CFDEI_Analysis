import {venturiCavitationCase} from "./venturiCavitationCase";
import {stratifiedSlugCase} from "./stratifiedSlugCase";
import {vofPlugControlCase} from "./vofPlugControlCase";
import type {
  CfdExporterPort,
  MeshBufferPayload,
  OpenFoamCaseBundle,
  OpenFoamCaseFile,
  OpenFoamCaseSpec,
  Vec3,
} from "@g3d/core-contracts";
import {laminarRoundPipeCase} from "./laminarRoundPipeCase";
import {channelCase} from "./channelCase";
import { extractOpenFoamFeatureEdges } from "./featureEdgeMesh";
import { buildInternalPipeGeometry } from "./internalPipeMeshGen";
import {
  buildMultiphaseOrCompressibleFiles,
  buildTurbulencePropertiesDict,
  isTransientOpenFoamSolver,
} from "./openFoamMultiphaseDicts";
import { buildOpenFoamSystemFiles, foamHeader } from "./openFoamSystemDicts";
import { computeMeshBoundsAndStl, type StlBounds } from "./stlWriter";
import { packOpenFoamCaseToTar } from "./tarPacker";
import {openFoamPatchNames} from "./openFoamPatchNames";
import {bodyFittedElbowBlockMesh} from "./bodyFittedElbowBlockMesh";

export function generateOpenFoamCaseBundle(
  spec: OpenFoamCaseSpec,
  mesh?: MeshBufferPayload
): OpenFoamCaseBundle {
  if(spec.domainMode==="cavitation_venturi")return venturiCavitationCase(spec);
  if(spec.solver==="interPhaseChangeFoam")throw Error("Phase-change solver requires explicit cavitation venturi topology.");
  if(spec.domainMode==="stratified_slug_control"){if(!spec.stratifiedSlugControl)throw Error("Explicit stratified slug controls required");return stratifiedSlugCase(spec,spec.stratifiedSlugControl);}
  if(spec.domainMode==="vof_plug_control")return vofPlugControlCase(spec);
  if(spec.domainMode==="laminar_channel")return channelCase(spec);
  if(spec.domainMode==="laminar_round_pipe")return laminarRoundPipeCase(spec);
  const cleanName = spec.caseName.replace(/[^A-Za-z0-9_-]/g, "_") || "cad_cfd_case";
  const isInternal = spec.domainMode === "internal_pipe_bend" || spec.domainMode === "internal_deadleg_tee";
  const internalGeom = isInternal ? buildInternalPipeGeometry(spec) : null;

  let stlName = "obstacle";
  let stlFilename = "obstacle.stl";
  let eMeshFilename = "obstacle.eMesh";
  let stlText = "";
  let bounds: StlBounds = { min: [0, 0, 0], max: [0.2, 0.2, 0.2], triangleCount: 12 };
  let featEdges = { edgeCount: 0, eMeshText: "" };
  let charLen = 0.2;
  let domMin: Vec3 = [0, 0, 0];
  let domMax: Vec3 = [1, 1, 1];

  if (internalGeom) {
    stlName = internalGeom.stlName;
    stlFilename = internalGeom.stlFilename;
    eMeshFilename = `${stlName}.eMesh`;
    stlText = internalGeom.stlText;
    bounds = { min: internalGeom.domMin, max: internalGeom.domMax, triangleCount: internalGeom.triangleCount };
    domMin = internalGeom.domMin;
    domMax = internalGeom.domMax;
    charLen = internalGeom.charLen;
  } else {
    const ext = computeMeshBoundsAndStl(stlName, mesh);
    stlText = ext.stlText;
    bounds = ext.bounds;
    featEdges = extractOpenFoamFeatureEdges(stlName, ext.resolvedMesh, spec.featureAngleDeg ?? 30);
    const bx = Math.max(1e-3, bounds.max[0] - bounds.min[0]);
    const by = Math.max(1e-3, bounds.max[1] - bounds.min[1]);
    const bz = Math.max(1e-3, bounds.max[2] - bounds.min[2]);
    charLen = Math.max(bx, by, bz);
    const upF = spec.upstreamFactor ?? 2.5;
    const dnF = spec.downstreamFactor ?? 6.0;
    const latF = spec.lateralFactor ?? 2.2;
    domMin = [bounds.min[0] - upF * charLen, bounds.min[1] - latF * charLen, bounds.min[2] - latF * charLen];
    domMax = [bounds.max[0] + dnF * charLen, bounds.max[1] + latF * charLen, bounds.max[2] + latF * charLen];
  }
  const {inlet:inletPatch,outlet:outletPatch,wall:wallPatch}=openFoamPatchNames(isInternal,stlName);
  const sideBc = (bc: string) => (isInternal ? "" : `\n    sides       ${bc}`);

  const lx = domMax[0] - domMin[0];
  const ly = domMax[1] - domMin[1];
  const lz = domMax[2] - domMin[2];
  const nx = Math.max(16, Math.min(120, Math.round(spec.baseCellCountX ?? 48)));
  const ny = Math.max(10, Math.round((nx * ly) / lx));
  const nz = Math.max(10, Math.round((nx * lz) / lx));

  const [ux, uy, uz] = spec.inletVelocityMs;
  const uMag = Math.max(1e-4, Math.hypot(ux, uy, uz));
  const nu = Math.max(1e-8, spec.kinematicViscosityM2s);
  const re = (uMag * charLen) / nu;
  const isBuoyant = spec.solver === "buoyantBoussinesqSimpleFoam";
  const isCompressible = spec.solver === "rhoPimpleFoam";
  const isVof = spec.solver === "interFoam";
  const isTransient = isTransientOpenFoamSolver(spec.solver);
  const isTurb = spec.turbulence !== "laminar";
  const refineLvl = spec.snappyRefinementLevel ?? 2;
  const nLayers = spec.boundaryLayerCount ?? 3;
  const maxIter = spec.maxIterations ?? (isTransient ? 200 : 500);

  const kIn = 1.5 * Math.pow(uMag * 0.05, 2);
  const lTurb = 0.07 * charLen;
  const omegaIn = Math.sqrt(kIn) / (Math.pow(0.09, 0.25) * lTurb);
  const epsIn = (Math.pow(0.09, 0.75) * Math.pow(kIn, 1.5)) / lTurb;
  const isKinetic = isCompressible;
  const nutDims = isKinetic ? "[1 -1 -1 0 0 0 0]" : "[0 2 -1 0 0 0 0]";

  const files: OpenFoamCaseFile[] = [
    ...(spec.recordPhysicalBoundaryForces?[{path:"physicalBoundaryForceSource.json",content:JSON.stringify({method:"INCOMPRESSIBLE_FVM_SIGNED_BOUNDARY_FORCE_SOURCE",status:"HOLD_STRUCTURAL_TRANSFER",units:"N; moment N m about global origin",pressureBasis:"kinematic p, explicit rhoInf, solver gauge p=0 at outlet",patches:{wall:wallPatch,inlet:inletPatch,outlet:outletPatch},solver:spec.solver,forceTimeStepS:spec.solver==="pimpleFoam"?spec.forceTimeStepS:null,limitations:"Actual solver, momentum and mesh checks required; no direct structural force mapping."},null,2)}]:[]),
    { path: `constant/triSurface/${stlFilename}`, content: stlText },
    ...(featEdges.edgeCount > 0 ? [{ path: `constant/triSurface/${eMeshFilename}`, content: featEdges.eMeshText }] : []),
    {
      path: "0/U",
      content: `${foamHeader("volVectorField", "0", "U")}
dimensions      [0 1 -1 0 0 0 0];
internalField   uniform (${isInternal ? "0 0 0" : `${ux} ${uy} ${uz}`});
boundaryField
{
    ${inletPatch}       { type fixedValue; value uniform (${ux} ${uy} ${uz}); }
    ${outletPatch}      { type inletOutlet; inletValue uniform (0 0 0); value uniform (${isInternal ? "0 0 0" : `${ux} ${uy} ${uz}`}); }${sideBc("{ type slip; }")}
    ${wallPatch}  { type noSlip; }
}
`,
    },
    ...(isCompressible || isVof
      ? []
      : [
          {
            path: "0/p",
            content: `${foamHeader("volScalarField", "0", "p")}
dimensions      [0 2 -2 0 0 0 0];
internalField   uniform 0;
boundaryField
{
    ${inletPatch}       { type zeroGradient; }
    ${outletPatch}      { type fixedValue; value uniform 0; }${sideBc("{ type zeroGradient; }")}
    ${wallPatch}  { type zeroGradient; }
}
`,
          },
        ]),
  ];

  if (isTurb) {
    files.push({
      path: "0/nut",
      content: `${foamHeader("volScalarField", "0", "nut")}
dimensions      ${nutDims};
internalField   uniform 0;
boundaryField
{
    ${inletPatch}       { type calculated; value uniform 0; }
    ${outletPatch}      { type calculated; value uniform 0; }${sideBc("{ type calculated; value uniform 0; }")}
    ${wallPatch}  { type nutkWallFunction; value uniform 0; }
}
`,
    });
    if (spec.turbulence === "SpalartAllmarasDDES") {
      files.push({
        path: "0/nuTilda",
        content: `${foamHeader("volScalarField", "0", "nuTilda")}
dimensions      [0 2 -1 0 0 0 0];
internalField   uniform ${(3 * nu).toExponential(4)};
boundaryField
{
    ${inletPatch}       { type fixedValue; value uniform ${(3 * nu).toExponential(4)}; }
    ${outletPatch}      { type zeroGradient; }${sideBc("{ type slip; }")}
    ${wallPatch}  { type fixedValue; value uniform 0; }
}
`,
      });
    } else {
      files.push({
        path: "0/k",
        content: `${foamHeader("volScalarField", "0", "k")}
dimensions      [0 2 -2 0 0 0 0];
internalField   uniform ${kIn.toExponential(4)};
boundaryField
{
    ${inletPatch}       { type fixedValue; value uniform ${kIn.toExponential(4)}; }
    ${outletPatch}      { type zeroGradient; }${sideBc("{ type slip; }")}
    ${wallPatch}  { type kqRWallFunction; value uniform ${kIn.toExponential(4)}; }
}
`,
      });
      if (spec.turbulence === "kOmegaSST" || spec.turbulence === "kOmegaSSTDDES") {
        files.push({
          path: "0/omega",
          content: `${foamHeader("volScalarField", "0", "omega")}
dimensions      [0 0 -1 0 0 0 0];
internalField   uniform ${omegaIn.toExponential(4)};
boundaryField
{
    ${inletPatch}       { type fixedValue; value uniform ${omegaIn.toExponential(4)}; }
    ${outletPatch}      { type zeroGradient; }${sideBc("{ type slip; }")}
    ${wallPatch}  { type omegaWallFunction; value uniform ${omegaIn.toExponential(4)}; }
}
`,
        });
      } else if (spec.turbulence === "kEpsilon") {
        files.push({
          path: "0/epsilon",
          content: `${foamHeader("volScalarField", "0", "epsilon")}
dimensions      [0 2 -3 0 0 0 0];
internalField   uniform ${epsIn.toExponential(4)};
boundaryField
{
    ${inletPatch}       { type fixedValue; value uniform ${epsIn.toExponential(4)}; }
    ${outletPatch}      { type zeroGradient; }${sideBc("{ type slip; }")}
    ${wallPatch}  { type epsilonWallFunction; value uniform ${epsIn.toExponential(4)}; }
}
`,
        });
      }
    }
  }

  if (isBuoyant) {
    const tAmb = spec.ambientTempK ?? 298.15;
    const tObs = spec.obstacleTempK ?? 353.15;
    files.push(
      {
        path: "0/T",
        content: `${foamHeader("volScalarField", "0", "T")}
dimensions      [0 0 0 1 0 0 0];
internalField   uniform ${tAmb};
boundaryField
{
    ${inletPatch}       { type fixedValue; value uniform ${tAmb}; }
    ${outletPatch}      { type zeroGradient; }${sideBc("{ type zeroGradient; }")}
    ${wallPatch}  { type fixedValue; value uniform ${tObs}; }
}
`,
      },
      {
        path: "0/p_rgh",
        content: `${foamHeader("volScalarField", "0", "p_rgh")}
dimensions      [0 2 -2 0 0 0 0];
internalField   uniform 0;
boundaryField
{
    ${inletPatch}       { type fixedFluxPressure; value uniform 0; }
    ${outletPatch}      { type fixedValue; value uniform 0; }${sideBc("{ type zeroGradient; }")}
    ${wallPatch}  { type fixedFluxPressure; value uniform 0; }
}
`,
      },
      {
        path: "0/alphat",
        content: `${foamHeader("volScalarField", "0", "alphat")}
dimensions      [0 2 -1 0 0 0 0];
internalField   uniform 0;
boundaryField
{
    ${inletPatch}       { type calculated; value uniform 0; }
    ${outletPatch}      { type calculated; value uniform 0; }${sideBc("{ type calculated; value uniform 0; }")}
    ${wallPatch}  { type compressible::alphatWallFunction; Prt 0.85; value uniform 0; }
}
`,
      },
      {
        path: "constant/g",
        content: `${foamHeader("uniformDimensionedVectorField", "constant", "g")}
dimensions      [0 1 -2 0 0 0 0];
value           (0 -9.81 0);
`,
      }
    );
  }

  if (isCompressible || isVof) {
    files.push(...buildMultiphaseOrCompressibleFiles(foamHeader, spec, wallPatch, isInternal));
  } else {
    files.push({
      path: "constant/transportProperties",
      content: `${foamHeader("dictionary", "constant", "transportProperties")}
transportModel  Newtonian;
nu              [0 2 -1 0 0 0 0] ${nu.toExponential(4)};
beta            [0 0 0 -1 0 0 0] ${(spec.thermalExpansionBeta ?? 3.3e-3).toExponential(4)};
TRef            [0 0 0 1 0 0 0] ${spec.ambientTempK ?? 298.15};
Pr              [0 0 0 0 0 0 0] ${spec.prandtlNumber ?? 0.71};
Prt             [0 0 0 0 0 0 0] 0.85;
`,
    });
  }

  files.push(buildTurbulencePropertiesDict(foamHeader, spec.turbulence));

  files.push(
    ...buildOpenFoamSystemFiles({
      cleanName, stlName, wallPatch, isInternal, internalGeom, stlFilename, eMeshFilename, hasFeatureEdges: featEdges.edgeCount > 0,
      spec, bounds, domMin, domMax, nx, ny, nz, charLen, uMag, refineLvl, nLayers, maxIter, isTransient,
    })
  );

  let bodyFitCellCount:number|undefined;
  if(spec.internalMeshMethod==="body_fitted_elbow"){
    const body=bodyFittedElbowBlockMesh(spec);bodyFitCellCount=body.cells;
    const block=files.find(f=>f.path==="system/blockMeshDict")!;block.content=body.content;
    for(const name of ["system/snappyHexMeshDict","system/surfaceFeatureExtractDict"]) {const i=files.findIndex(f=>f.path===name);if(i>=0)files.splice(i,1);}
    const run=files.find(f=>f.path==="Allrun")!;run.content=`#!/bin/sh
cd "\${0%/*}" || exit 1
blockMesh > log.blockMesh 2>&1 || exit 1
checkMesh -allTopology -allGeometry > log.checkMesh 2>&1 || exit 1
grep -F "Mesh OK" log.checkMesh || exit 1
${spec.solver} > log.${spec.solver} 2>&1 || exit 1
`;
    files.push({path:"bodyFitReceipt.json",content:JSON.stringify({method:"PARAMETRIC_ELBOW_STRUCTURED_OGRID_CANDIDATE",cells:body.cells,analyticalVolumeM3:body.analyticalVolumeM3,notGeneralCadMesh:true},null,2)});
  }
  const wakeMult = spec.enableWakeRefinement === false ? 1.0 : 1.35;
  const cellEstimate = Math.round(nx * ny * nz * (1 + 0.35 * wakeMult * Math.pow(2, refineLvl)));
  return {
    caseName: cleanName,
    stlFilename,
    reynoldsNumber: Number(re.toFixed(1)),
    cellEstimate:bodyFitCellCount??cellEstimate,
    domainMin: domMin,
    domainMax: domMax,
    files,
  };
}

export class OpenFoamCaseExporter implements CfdExporterPort {
  generateOpenFoamCase(spec: OpenFoamCaseSpec, mesh?: MeshBufferPayload): OpenFoamCaseBundle {
    return generateOpenFoamCaseBundle(spec, mesh);
  }
  packOpenFoamTar(bundle: OpenFoamCaseBundle): Uint8Array {
    return packOpenFoamCaseToTar(bundle);
  }
}
