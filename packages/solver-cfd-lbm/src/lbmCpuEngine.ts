import type { LbmPreviewSpec, LbmSliceFrame, MeshBufferPayload } from "@g3d/core-contracts";
import { D3Q19_CX, D3Q19_CY, D3Q19_CZ, D3Q19_OPP, D3Q19_Q, D3Q19_W, d3q19Equilibrium } from "./d3q19Constants";
import { buildLbmSolidMask } from "./lbmVoxelizer";

/**
 * Verified f32 3D D3Q19 Lattice Boltzmann + Smagorinsky LES + Passive-Scalar Thermal Engine.
 * Runs identically in browser CPU fallback mode and in Node/Vitest analytical verification tests.
 */
export class LbmD3Q19CpuEngine {
  private nx = 48;
  private ny = 24;
  private nz = 5;
  private spec: LbmPreviewSpec | null = null;

  private fA = new Float32Array(0);
  private fB = new Float32Array(0);
  private mask: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  private rho = new Float32Array(0);
  private ux = new Float32Array(0);
  private uy = new Float32Array(0);
  private uz = new Float32Array(0);
  private tempA = new Float32Array(0);
  private tempB = new Float32Array(0);

  private uInletLat = 0.08;
  private tau0 = 0.56;
  private smagCs2 = 0.0144;
  private alphaLat = 0.025;
  private projectedArea = 1;
  private charVoxels=1;
  private periodic=false;
  private channelAccel=0;
  private initialMass=0;
  private stepCount = 0;
  private prevCd = 0;
  private prevCl = 0;
  private lastDragCd = 0;
  private lastLiftCl = 0;

  reset(spec: LbmPreviewSpec, customMesh?: MeshBufferPayload): void {
    if(!Number.isInteger(spec.nx)||spec.nx<16||spec.nx>96||!Number.isInteger(spec.ny)||spec.ny<12||spec.ny>64||!Number.isInteger(spec.nz)||spec.nz<3||spec.nz>32||![spec.inletVelocityMs,spec.kinematicViscosityM2s,spec.characteristicLengthM].every(x=>Number.isFinite(x)&&x>0)||!Number.isFinite(spec.smagorinskyCs)||spec.smagorinskyCs<0||spec.smagorinskyCs>.5||![spec.ambientTempC,spec.obstacleTempC].every(Number.isFinite))throw Error("Invalid LBM mesh, flow or thermal input.");
    if(spec.obstaclePreset==="active_cad")throw Error("Surface-only CAD voxelization is not qualified for real CFD; select an explicit benchmark obstacle.");
    this.periodic=spec.obstaclePreset==="periodic_channel";if(this.periodic&&(spec.thermalEnabled||spec.smagorinskyCs!==0))throw Error("Analytic periodic channel requires laminar isothermal settings (Cs=0).");
    this.spec={...spec};this.nx=spec.nx;this.ny=spec.ny;this.nz=spec.nz;

    const total = this.nx * this.ny * this.nz;
    const vox = buildLbmSolidMask(this.nx, this.ny, this.nz, spec.obstaclePreset, customMesh);
    this.mask = vox.mask;
    this.projectedArea = vox.projectedAreaVoxels;

    this.fA = new Float32Array(total * D3Q19_Q);
    this.fB = new Float32Array(total * D3Q19_Q);
    this.rho = new Float32Array(total);
    this.ux = new Float32Array(total);
    this.uy = new Float32Array(total);
    this.uz = new Float32Array(total);
    this.tempA = new Float32Array(total);
    this.tempB = new Float32Array(total);

    // Keep lattice Mach number safely weakly compressible (Ma_lat <= 0.16 => u_lat <= 0.09)
    this.uInletLat = 0.085;
    const occupiedY=new Set<number>();for(let i=0;i<this.mask.length;i++)if(this.mask[i]===2)occupiedY.add(Math.floor(i/this.nx)%this.ny);
    this.charVoxels=this.periodic?this.ny-2:occupiedY.size;if(this.charVoxels<2)throw Error("Obstacle is not resolved.");
    const reTarget=spec.inletVelocityMs*spec.characteristicLengthM/spec.kinematicViscosityM2s;
    const requestedNu=this.uInletLat*this.charVoxels/reTarget;
    if(requestedNu>.5)throw Error("Requested low-Re flow requires lattice relaxation outside this preview range.");
    const nuLat=Math.max(.005,requestedNu);
    this.tau0 = 0.5 + 3.0 * nuLat;
    this.channelAccel=this.periodic?12*nuLat*this.uInletLat/(this.charVoxels**2):0;
    this.smagCs2 = Math.max(0, spec.smagorinskyCs) * Math.max(0, spec.smagorinskyCs);
    this.alphaLat = Math.max(0.006, Math.min(0.12, nuLat / 0.71));
    this.stepCount = 0;
    this.prevCd = 0;
    this.prevCl = 0;
    this.lastDragCd = 0;
    this.lastLiftCl = 0;

    for (let idx = 0; idx < total; idx += 1) {
      const isSolid = this.mask[idx] !== 0;
      const y=Math.floor(idx/this.nx)%this.ny,yy=y-.5;
      const u0 = isSolid ? 0 : this.periodic?this.channelAccel*yy*(this.charVoxels-yy)/(2*nuLat):this.uInletLat;
      this.rho[idx] = 1.0;
      this.ux[idx] = u0;
      this.uy[idx] = 0;
      this.uz[idx] = 0;
      this.tempA[idx] = this.mask[idx] === 2 ? spec.obstacleTempC : spec.ambientTempC;
      this.tempB[idx] = this.tempA[idx];
      const base = idx * D3Q19_Q;
      for (let i = 0; i < D3Q19_Q; i += 1) {
        const eq = d3q19Equilibrium(i, 1.0, u0, 0, 0);
        this.fA[base + i] = eq;
        this.fB[base + i] = eq;
      }
    }
    this.initialMass=this.computeTotalFluidMass();
  }

  step(iterations: number): LbmSliceFrame {
    if(!this.spec||!Number.isInteger(iterations)||iterations<1||iterations>200)throw Error("LBM step count must be 1–200 on an initialized grid.");
    const count=iterations;
    for (let k = 0; k < count; k += 1) this.stepOnce();
    return this.readMidplaneSlice();
  }

  private stepOnce(): void {
    const { nx, ny, nz, fA, fB, mask, rho, ux, uy, uz } = this;
    const cellIdx = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
    const fLoc = new Float32Array(D3Q19_Q);
    const fEq = new Float32Array(D3Q19_Q);

    let fxObs = 0;
    let fyObs = 0;

    for (let z = 0; z < nz; z += 1) {
      for (let y = 0; y < ny; y += 1) {
        for (let x = 0; x < nx; x += 1) {
          const idx = cellIdx(x, y, z);
          if (mask[idx] !== 0) continue;
          const base = idx * D3Q19_Q;

          let rSum = 0, mx = 0, my = 0, mz = 0;
          for (let i = 0; i < D3Q19_Q; i += 1) {
            let sx = x - D3Q19_CX[i];
            const sy = y - D3Q19_CY[i];
            let sz = z - D3Q19_CZ[i];
            if(this.periodic){sx=(sx+nx)%nx;sz=(sz+nz)%nz;}

            let val: number;
            if (sx < 0 || sx >= nx || sy < 0 || sy >= ny || sz < 0 || sz >= nz) {
              val = fA[base + D3Q19_OPP[i]];
            } else {
              const sIdx = cellIdx(sx, sy, sz);
              const sMask = mask[sIdx];
              if (sMask !== 0) {
                const oppPop = fA[base + D3Q19_OPP[i]];
                val = oppPop;
                if (sMask === 2) {
                  // Momentum-exchange force exerted by fluid onto obstacle solid voxel
                  fxObs += -2 * D3Q19_CX[i] * oppPop;
                  fyObs += -2 * D3Q19_CY[i] * oppPop;
                }
              } else {
                val = fA[sIdx * D3Q19_Q + i];
              }
            }
            fLoc[i] = val;
            rSum += val;
            mx += val * D3Q19_CX[i];
            my += val * D3Q19_CY[i];
            mz += val * D3Q19_CZ[i];
          }

          const invR = 1 / Math.max(1e-4, rSum);
          let vx = mx * invR+this.channelAccel*.5, vy = my * invR, vz = mz * invR;

          // Inlet x=0: prescribed uniform velocity
          if (!this.periodic && x === 0) {
            rSum = 1.0; vx = this.uInletLat; vy = 0; vz = 0;
            rho[idx] = rSum; ux[idx] = vx; uy[idx] = vy; uz[idx] = vz;
            for (let i = 0; i < D3Q19_Q; i += 1) fB[base + i] = d3q19Equilibrium(i, rSum, vx, vy, vz);
            continue;
          }

          // Outlet x=nx-1: zero-gradient convective outlet at atmospheric density rho=1
          if (!this.periodic && x === nx - 1) {
            const prev = cellIdx(x - 1, y, z);
            rSum = 1.0;
            vx = Math.max(-0.2, Math.min(0.25, ux[prev]));
            vy = Math.max(-0.2, Math.min(0.2, uy[prev]));
            vz = Math.max(-0.2, Math.min(0.2, uz[prev]));
            rho[idx] = rSum; ux[idx] = vx; uy[idx] = vy; uz[idx] = vz;
            for (let i = 0; i < D3Q19_Q; i += 1) fB[base + i] = d3q19Equilibrium(i, rSum, vx, vy, vz);
            continue;
          }

          // Smagorinsky LES strain-rate eddy viscosity
          let piXX = 0, piYY = 0, piZZ = 0, piXY = 0, piYZ = 0, piZX = 0;
          for (let i = 0; i < D3Q19_Q; i += 1) {
            const eq = d3q19Equilibrium(i, rSum, vx, vy, vz);
            fEq[i] = eq;
            const neq = fLoc[i] - eq;
            const cx = D3Q19_CX[i], cy = D3Q19_CY[i], cz = D3Q19_CZ[i];
            piXX += cx * cx * neq; piYY += cy * cy * neq; piZZ += cz * cz * neq;
            piXY += cx * cy * neq; piYZ += cy * cz * neq; piZX += cz * cx * neq;
          }
          const qBar = Math.sqrt(Math.max(0, piXX * piXX + piYY * piYY + piZZ * piZZ + 2 * (piXY * piXY + piYZ * piYZ + piZX * piZX)));
          const tauEff = 0.5 * (this.tau0 + Math.sqrt(this.tau0 * this.tau0 + 18 * Math.SQRT2 * this.smagCs2 * qBar * invR));
          const omega = 1 / Math.max(0.515, tauEff);

          for (let i = 0; i < D3Q19_Q; i += 1) {
            const cDotU=D3Q19_CX[i]*vx+D3Q19_CY[i]*vy+D3Q19_CZ[i]*vz;
            const guo=D3Q19_W[i]*(1-.5*omega)*(3*(D3Q19_CX[i]-vx)+9*cDotU*D3Q19_CX[i])*rSum*this.channelAccel;
            fB[base + i] = fLoc[i] - omega * (fLoc[i] - fEq[i])+guo;
          }
          rho[idx] = rSum; ux[idx] = vx; uy[idx] = vy; uz[idx] = vz;
        }
      }
    }

    // Swap ping-pong distribution buffers
    this.fA = fB;
    this.fB = fA;

    // Optional passive-scalar thermal advection-diffusion (upwind + 6-point Laplacian)
    if (this.spec?.thermalEnabled) {
      const { tempA, tempB, alphaLat } = this;
      const tAmb = this.spec.ambientTempC;
      const tObs = this.spec.obstacleTempC;
      for (let z = 0; z < nz; z += 1) {
        for (let y = 0; y < ny; y += 1) {
          for (let x = 0; x < nx; x += 1) {
            const idx = cellIdx(x, y, z);
            if (mask[idx] === 2) { tempB[idx] = tObs; continue; }
            if (mask[idx] === 1 || x === 0) { tempB[idx] = tAmb; continue; }
            if (x === nx - 1) { tempB[idx] = tempA[cellIdx(x - 1, y, z)]; continue; }

            const tc = tempA[idx];
            const txP = tempA[cellIdx(x + 1, y, z)];
            const txM = tempA[cellIdx(x - 1, y, z)];
            const tyP = tempA[cellIdx(x, Math.min(ny - 1, y + 1), z)];
            const tyM = tempA[cellIdx(x, Math.max(0, y - 1), z)];
            const tzP = tempA[cellIdx(x, y, Math.min(nz - 1, z + 1))];
            const tzM = tempA[cellIdx(x, y, Math.max(0, z - 1))];

            const vx = ux[idx], vy = uy[idx], vz = uz[idx];
            const dTdx = vx >= 0 ? tc - txM : txP - tc;
            const dTdy = vy >= 0 ? tc - tyM : tyP - tc;
            const dTdz = vz >= 0 ? tc - tzM : tzP - tc;
            const lap = txP + txM + tyP + tyM + tzP + tzM - 6 * tc;
            tempB[idx] = tc - (vx * dTdx + vy * dTdy + vz * dTdz) + alphaLat * lap;
          }
        }
      }
      this.tempA = tempB;
      this.tempB = tempA;
    }

    const qDyn = 0.5 * 1.0 * this.uInletLat * this.uInletLat * this.projectedArea;
    const rawCd = qDyn > 1e-12 ? fxObs / qDyn : 0;
    const rawCl = qDyn > 1e-12 ? fyObs / qDyn : 0;
    // Ladd (1994) 2-step temporal average suppresses (-1)^t halfway bounce-back checkerboard parity oscillation
    this.lastDragCd = this.stepCount > 0 ? 0.5 * (this.prevCd + rawCd) : rawCd;
    this.lastLiftCl = this.stepCount > 0 ? 0.5 * (this.prevCl + rawCl) : rawCl;
    this.prevCd = rawCd;
    this.prevCl = rawCl;
    this.stepCount += 1;
  }

  readMidplaneSlice(): LbmSliceFrame {
    const { nx, ny, nz, rho, ux, uy, uz, mask, tempA } = this;
    const zMid = Math.floor(nz * 0.5);
    const n2d = nx * ny;
    const speedMs = new Float32Array(n2d);
    const pressureCoeff = new Float32Array(n2d);
    const vorticity = new Float32Array(n2d);
    const temperatureC = new Float32Array(n2d);
    const solidMask = new Uint8Array(n2d);

    if(!this.spec)throw Error("LBM grid not initialized.");
    const uPhysIn=this.spec.inletVelocityMs,dx=this.spec.characteristicLengthM/this.charVoxels,dt=dx*this.uInletLat/uPhysIn;
    const uScale = uPhysIn / Math.max(1e-6, this.uInletLat);
    const qDynLat = Math.max(1e-8, 0.5 * this.uInletLat * this.uInletLat);

    let maxSpeed = 0;
    let outletTempSum = 0;
    let outletFluidCount = 0;
    let stable = true;

    const idx3 = (x: number, y: number) => (zMid * ny + y) * nx + x;
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const i2 = y * nx + x;
        const i3 = idx3(x, y);
        solidMask[i2] = mask[i3];
        temperatureC[i2] = tempA[i3];

        if (mask[i3] !== 0) continue;
        const vx = ux[i3], vy = uy[i3], vz = uz[i3], r = rho[i3];
        if (!Number.isFinite(vx) || !Number.isFinite(r) || r <= 0 || r > 5) stable = false;

        const spd = Math.hypot(vx, vy, vz) * uScale;
        speedMs[i2] = spd;
        if (spd > maxSpeed) maxSpeed = spd;

        // Pressure coefficient Cp = (p - p_ref) / (0.5 * rho * U^2), where p = c_s^2 * rho = rho / 3
        pressureCoeff[i2] = ((r - 1.0) / 3.0) / qDynLat;

        // Out-of-plane Z-vorticity (duy/dx - dux/dy)
        const xp = Math.min(nx - 1, x + 1), xm = Math.max(0, x - 1);
        const yp = Math.min(ny - 1, y + 1), ym = Math.max(0, y - 1);
        const duydx = 0.5 * (uy[idx3(xp, y)] - uy[idx3(xm, y)]);
        const duxdy = 0.5 * (ux[idx3(x, yp)] - ux[idx3(x, ym)]);
        vorticity[i2] = (duydx - duxdy) * uScale / dx;

        if (x === nx - 2) {
          outletTempSum += tempA[i3];
          outletFluidCount += 1;
        }
      }
    }

    let inlet=0,outlet=0,totalMass=0,actualMaxMach=0;
    for(let i=0;i<rho.length;i++){if(mask[i])continue;const x=i%nx,sp=Math.hypot(ux[i],uy[i],uz[i]);if(!Number.isFinite(sp)||!Number.isFinite(rho[i])||rho[i]<=0||rho[i]>5)stable=false;actualMaxMach=Math.max(actualMaxMach,sp*Math.sqrt(3));totalMass+=rho[i];if(x===0)inlet+=rho[i]*ux[i];if(x===nx-1)outlet+=rho[i]*ux[i];}
    const nu=(this.tau0-.5)/3,actualRe=this.uInletLat*this.charVoxels/nu;
    let channelMean=0,channelErr=0,channelRef=0,channelCount=0;
    if(this.periodic)for(let i=0;i<rho.length;i++){if(mask[i])continue;const y=Math.floor(i/nx)%ny-.5,exact=this.channelAccel*y*(this.charVoxels-y)/(2*nu);channelMean+=ux[i]*uScale;channelErr+=(ux[i]-exact)**2;channelRef+=exact**2;channelCount++;}
    const re = this.spec
      ? (Math.abs(this.spec.inletVelocityMs) * this.spec.characteristicLengthM) / Math.max(1e-8, this.spec.kinematicViscosityM2s)
      : 1000;

    return {
      width: nx,
      height: ny,
      step: this.stepCount,
      backend: "cpu-f32",
      stable,
      reynoldsNumber: Number(re.toFixed(1)),
      effectiveReynoldsNumber:actualRe,latticeViscosity:nu,latticeDxM:dx,physicalTimeS:this.stepCount*dt,
      actualMaxMach,inletMassFluxLattice:inlet,outletMassFluxLattice:outlet,
      fluxMismatchPct:100*Math.abs(inlet-outlet)/Math.max(1e-12,Math.abs(inlet)),totalFluidMassLattice:totalMass,massDriftPct:100*(totalMass-this.initialMass)/Math.max(1e-12,this.initialMass),
      ...(this.periodic?{channelMeanVelocityMs:channelMean/channelCount,channelAnalyticMeanMs:this.channelAccel*this.charVoxels**2/(12*nu)*uScale,channelProfileRmsPct:100*Math.sqrt(channelErr/Math.max(1e-12,channelRef)),channelPressureGradientPaPerMAtUnitDensity:this.channelAccel*dx/(dt*dt)}:{}),
      authority:Math.abs(actualRe/re-1)>.1?"HELD: effective lattice Re differs from requested Re; qualitative screening only":"Matched nominal lattice Re; independent force/pressure convergence still required",
      machLattice: Number((this.uInletLat * Math.sqrt(3)).toFixed(3)),
      dragCoeffCd: Number(this.lastDragCd.toFixed(3)),
      liftCoeffCl: Number(this.lastLiftCl.toFixed(3)),
      maxSpeedMs: Number(maxSpeed.toFixed(2)),
      avgOutletTempC: Number((outletFluidCount > 0 ? outletTempSum / outletFluidCount : (this.spec?.ambientTempC ?? 25)).toFixed(2)),
      speedMs,
      pressureCoeff,
      vorticity,
      temperatureC,
      solidMask,
    };
  }

  /** Total fluid mass sum(rho) for automated conservation tests */
  computeTotalFluidMass(): number {
    let sum = 0;
    for (let i = 0; i < this.rho.length; i += 1) {
      if (this.mask[i] === 0) sum += this.rho[i];
    }
    return sum;
  }
}
