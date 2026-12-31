import {openFoamPatchNames} from "./openFoamPatchNames";
import type { OpenFoamCaseFile, OpenFoamCaseSpec, OpenFoamSolverKind, OpenFoamTurbulenceModel } from "@g3d/core-contracts";

export function isLesOrDesModel(turb: OpenFoamTurbulenceModel): boolean {
  return turb === "dynamicKEqn" || turb === "kOmegaSSTDDES" || turb === "SpalartAllmarasDDES";
}

export function isTransientOpenFoamSolver(solver: OpenFoamSolverKind): boolean {
  return solver === "pimpleFoam" || solver === "rhoPimpleFoam" || solver === "interFoam";
}

export function buildTurbulencePropertiesDict(
  foamHeader: (cls: string, loc: string, obj: string) => string,
  turb: OpenFoamTurbulenceModel
): OpenFoamCaseFile {
  if (turb === "laminar") {
    return {
      path: "constant/turbulenceProperties",
      content: `${foamHeader("dictionary", "constant", "turbulenceProperties")}\nsimulationType  laminar;\n`,
    };
  }
  if (isLesOrDesModel(turb)) {
    const isDynamic = turb === "dynamicKEqn";
    return {
      path: "constant/turbulenceProperties",
      content: `${foamHeader("dictionary", "constant", "turbulenceProperties")}simulationType  LES;
LES
{
    LESModel        ${turb};
    turbulence      on;
    printCoeffs     on;
    delta           ${isDynamic ? "cubeRootVol" : "vanDriest"};
    ${isDynamic ? "cubeRootVolCoeffs { deltaCoeffs 1; }\n    dynamicKEqnCoeffs { filter simple; }" : "vanDriestCoeffs { delta cubeRootVol; kappa 0.41; Aplus 26; Cdelta 0.158; }"}
}
`,
    };
  }
  return {
    path: "constant/turbulenceProperties",
    content: `${foamHeader("dictionary", "constant", "turbulenceProperties")}simulationType  RAS;
RAS
{
    RASModel        ${turb};
    turbulence      on;
    printCoeffs     on;
}
`,
  };
}

export function buildMultiphaseOrCompressibleFiles(
  foamHeader: (cls: string, loc: string, obj: string) => string,
  spec: OpenFoamCaseSpec,
  wallPatch: string,
  isInternal = false
): OpenFoamCaseFile[] {
  const files: OpenFoamCaseFile[] = [];
  const pAbsPa = Math.max(1e4, ((spec.operatingPressureBarg ?? 0) + 1.01325) * 1e5);
  const tAmb = spec.ambientTempK ?? 300;
  const {inlet:inletPatch,outlet:outletPatch}=openFoamPatchNames(isInternal);
  const sideBc = (bc: string) => (isInternal ? "" : `\n    sides       ${bc}`);

  if (spec.solver === "rhoPimpleFoam") {
    const gamma = spec.gamma ?? 1.4;
    const mw = spec.gasMolarWeightKgKmol ?? 28.96;
    const mu = Math.max(1e-7, spec.kinematicViscosityM2s * spec.fluidDensityKgM3);
    files.push(
      {
        path: "0/p",
        content: `${foamHeader("volScalarField", "0", "p")}dimensions      [1 -1 -2 0 0 0 0];
internalField   uniform ${pAbsPa.toFixed(1)};
boundaryField
{
    ${inletPatch}       { type zeroGradient; }
    ${outletPatch}
    {
        type        waveTransmissive;
        field       p;
        phi         phi;
        rho         rho;
        psi         thermo:psi;
        gamma       ${gamma};
        lInf        1.0;
        fieldInf    ${pAbsPa.toFixed(1)};
        value       uniform ${pAbsPa.toFixed(1)};
    }${sideBc("{ type zeroGradient; }")}
    ${wallPatch}  { type zeroGradient; }
}
`,
      },
      {
        path: "0/T",
        content: `${foamHeader("volScalarField", "0", "T")}dimensions      [0 0 0 1 0 0 0];
internalField   uniform ${tAmb};
boundaryField
{
    ${inletPatch}       { type fixedValue; value uniform ${tAmb}; }
    ${outletPatch}      { type inletOutlet; inletValue uniform ${tAmb}; value uniform ${tAmb}; }${sideBc("{ type zeroGradient; }")}
    ${wallPatch}  { type zeroGradient; }
}
`,
      },
      {
        path: "0/alphat",
        content: `${foamHeader("volScalarField", "0", "alphat")}dimensions      [1 -1 -1 0 0 0 0];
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
        path: "constant/thermophysicalProperties",
        content: `${foamHeader("dictionary", "constant", "thermophysicalProperties")}thermoType
{
    type            hePsiThermo;
    mixture         pureMixture;
    transport       const;
    thermo          hConst;
    equationOfState perfectGas;
    specie          specie;
    energy          sensibleEnthalpy;
}
mixture
{
    specie          { molWeight ${mw}; }
    thermodynamics  { Cp 1005; Hf 0; }
    transport       { mu ${mu.toExponential(4)}; Pr ${spec.prandtlNumber ?? 0.71}; }
}
`,
      }
    );
  }

  if (spec.solver === "interFoam") {
    const sigma = spec.surfaceTensionNm ?? 0.03;
    const rhoL = Math.max(100, spec.fluidDensityKgM3);
    const nuL = Math.max(1e-7, spec.kinematicViscosityM2s);
    const pBarg = spec.operatingPressureBarg ?? 25;
    files.push(
      {
        path: "0/alpha.water",
        content: `${foamHeader("volScalarField", "0", "alpha.water")}dimensions      [0 0 0 0 0 0 0];
internalField   uniform 0;
boundaryField
{
    ${inletPatch}       { type fixedValue; value uniform 0.5; }
    ${outletPatch}      { type zeroGradient; }${sideBc("{ type zeroGradient; }")}
    ${wallPatch}  { type zeroGradient; }
}
`,
      },
      {
        path: "0/p_rgh",
        content: `${foamHeader("volScalarField", "0", "p_rgh")}dimensions      [1 -1 -2 0 0 0 0];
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
        path: "constant/g",
        content: `${foamHeader("uniformDimensionedVectorField", "constant", "g")}dimensions      [0 1 -2 0 0 0 0];
value           (0 -9.81 0);
`,
      },
      {
        path: "constant/transportProperties",
        content: `${foamHeader("dictionary", "constant", "transportProperties")}// MULES sharp-interface VOF (P=${pBarg} barg: ${pBarg <= 40 ? "VALID <=40 barg" : "CAUTION >40 barg entrainment limit"})
phases (water air);
water { transportModel Newtonian; nu [0 2 -1 0 0 0 0] ${nuL.toExponential(4)}; rho [1 -3 0 0 0 0 0] ${rhoL.toFixed(1)}; }
air   { transportModel Newtonian; nu [0 2 -1 0 0 0 0] 1.5e-05; rho [1 -3 0 0 0 0 0] 1.225; }
sigma [1 0 -2 0 0 0 0] ${sigma.toFixed(4)};
`,
      }
    );
  }

  return files;
}
