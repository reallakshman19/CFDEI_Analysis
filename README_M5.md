# M5: OpenFOAM Case Exporter Escape Hatch (`packages/exporter-cfd`) + WebGPU D3Q19 LBM Airflow/Cooling Preview (`packages/solver-cfd-lbm`) — v1.1.0

Completes the full 5-milestone CAD/FEA/Piping/CFD roadmap while preserving strict Layer 0–6 Port Inversion, zero Node built-ins in `src/`, and `<= 450 LOC` per production file.

## What Is Included
- **Layer 3 OpenFOAM Case Exporter (`packages/exporter-cfd/`)**:
  - Generates complete OpenFOAM v11/v2312 cases (`simpleFoam`, `pimpleFoam`, `buoyantBoussinesqSimpleFoam` with `laminar`, `kOmegaSST`, or `kEpsilon`) including `0/*`, `constant/transportProperties`, `constant/turbulenceProperties`, `constant/triSurface/obstacle.stl`, auto-sized `system/blockMeshDict`, `system/snappyHexMeshDict`, `system/controlDict` (with `forceCoeffs`), `system/fvSchemes`, `system/fvSolution`, and executable `Allrun`.
  - Pure zero-dependency POSIX `ustar` `.tar` binary packer (`tarPacker.ts`) for 1-click browser download (`tar -xf <case>_openfoam.tar && cd <case> && ./Allrun`).
- **Layer 2 WebGPU D3Q19 LBM Engine (`packages/solver-cfd-lbm/`)**:
  - `D3Q19` BGK + **Smagorinsky LES** WGSL compute shader (`lbmWgslShader.ts`) + deterministic `f32` CPU engine with passive-scalar thermal advection-diffusion (`lbmCpuEngine.ts`), 3D CAD/preset voxelizer (`lbmVoxelizer.ts`), and dual-backend `LbmWebGpuClient`.
- **Interactive Studio Modal (`apps/studio-web/src/ui/CfdLbmModal.tsx`)**:
  - Live HTML5 canvas wind-tunnel / heatsink cooling preview (`Velocity |U|`, `Z-Vorticity`, `Pressure Cp`, `Thermal Plume °C`) with live `Cd`, `Cl`, `Re`, `Ma_lat`, and outlet temperature telemetry, plus live OpenFOAM dictionary preview and `.tar` export.

## Apply & Verify
1. Unzip over your monorepo root (after `Part1`–`Part2`, `PhaseA`–`PhaseD`, `Phase0_M2`, `M1`, `M3`, and `M4`).
2. Add `"packages/exporter-cfd"` and `"packages/solver-cfd-lbm"` to root `package.json` `workspaces` (and matching paths to `tsconfig.base.json`).
3. Run `powershell -ExecutionPolicy Bypass -File scripts/verify_phase0.ps1`.
