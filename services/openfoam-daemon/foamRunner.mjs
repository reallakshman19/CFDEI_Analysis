import {requestedLocations,pressureUpdate,pressureUnit} from "./probeHistory.mjs";
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createStreamingResidualParser,
  parseCheckMeshStdout,
  parseForceCoeffsFile,
} from "./logParsers.mjs";

const BASHRC_CANDIDATES = [
  "/usr/lib/openfoam/openfoam2512/etc/bashrc",
  "/usr/lib/openfoam/openfoam2506/etc/bashrc",
  "/usr/lib/openfoam/openfoam2412/etc/bashrc",
  "/usr/lib/openfoam/openfoam2406/etc/bashrc",
  "/usr/lib/openfoam/openfoam2312/etc/bashrc",
  "/usr/lib/openfoam/openfoam2306/etc/bashrc",
  "/usr/lib/openfoam/openfoam2212/etc/bashrc",
  "/opt/openfoam12/etc/bashrc",
  "/opt/openfoam11/etc/bashrc",
  "/opt/openfoam10/etc/bashrc",
  "/opt/openfoam9/etc/bashrc",
];

export function detectOpenFoamInstall() {
  if (process.env.WM_PROJECT_DIR) {
    const candidate = join(process.env.WM_PROJECT_DIR, "etc/bashrc");
    if (existsSync(candidate)) {
      return { detected: true, bashrc: candidate, version: process.env.WM_PROJECT_VERSION || "OpenFOAM (env)" };
    }
  }
  for (const p of BASHRC_CANDIDATES) {
    if (existsSync(p)) {
      const m = p.match(/(openfoam[0-9]+)/i);
      return { detected: true, bashrc: p, version: m ? m[1] : "OpenFOAM" };
    }
  }
  return { detected: false, bashrc: null, version: "Not installed (use --mock or install OpenFOAM in WSL2)" };
}

function findLatestFile(dir, predicate) {
  if (!existsSync(dir)) return null;
  let best = null;
  let bestMtime = -1;
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      const full = join(d, entry);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (predicate(full, entry) && st.mtimeMs > bestMtime) {
        best = full;
        bestMtime = st.mtimeMs;
      }
    }
  };
  walk(dir);
  return best;
}

export function findLatestVtkSlice(caseDir) {
  return findLatestFile(join(caseDir, "postProcessing"), (full, name) => name.toLowerCase().endsWith(".vtk"));
}

function buildMockVtkSliceText() {
  // Generates a clean 28x14 ASCII VTK PolyData mid-plane flow around a cylinder wake for --mock pipeline testing
  const nx = 28, ny = 14;
  const lines = [
    "# vtk DataFile Version 2.0",
    "zNormal",
    "ASCII",
    "DATASET POLYDATA",
    `POINTS ${nx * ny} float`,
  ];
  const speeds = [];
  const pressures = [];
  for (let iy = 0; iy < ny; iy += 1) {
    const y = -0.35 + (0.7 * iy) / (ny - 1);
    for (let ix = 0; ix < nx; ix += 1) {
      const x = -0.4 + (1.6 * ix) / (nx - 1);
      lines.push(`${x.toFixed(4)} ${y.toFixed(4)} 0.0000`);
      const dx = x - 0.05, dy = y;
      const r = Math.hypot(dx, dy);
      const inWake = dx > 0 && Math.abs(dy) < 0.14 * Math.sqrt(1 + dx * 2.2);
      const uMag = r < 0.11 ? 0.0 : inWake ? 15.0 * (0.22 + 0.55 * Math.min(1, dx / 1.1)) : 15.0 * (1 + 0.35 * Math.exp(-r * r * 14));
      const pVal = r < 0.11 ? 110.0 : dx < 0 ? 112.0 * Math.exp(-r * r * 18) : -48.0 * Math.exp(-r * r * 8);
      speeds.push([uMag, 0, 0]);
      pressures.push(pVal);
    }
  }
  const nPolys = (nx - 1) * (ny - 1);
  lines.push(`POLYGONS ${nPolys} ${nPolys * 5}`);
  for (let iy = 0; iy < ny - 1; iy += 1) {
    for (let ix = 0; ix < nx - 1; ix += 1) {
      const a = iy * nx + ix, b = a + 1, c = a + nx + 1, d = a + nx;
      lines.push(`4 ${a} ${b} ${c} ${d}`);
    }
  }
  lines.push(`POINT_DATA ${nx * ny}`, "FIELD attributes 2", `U 3 ${nx * ny} float`);
  for (const [ux, uy, uz] of speeds) lines.push(`${ux.toFixed(4)} ${uy.toFixed(4)} ${uz.toFixed(4)}`);
  lines.push(`p 1 ${nx * ny} float`);
  for (const p of pressures) lines.push(p.toFixed(4));
  return `${lines.join("\n")}\n`;
}

export function runMockOpenFoamPipeline(job, emit) {
  let cancelled = false;
  let timer = null;
  const cancel = () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
    job.stage = "cancelled";
    emit({ type: "done", stage: "cancelled", hasSlice: false });
  };

  const sleep = (ms) => new Promise((res) => { timer = setTimeout(res, ms); });

  const run = async () => {
    const setStage = (stage, detail) => { job.stage = stage; emit({ type: "stage", stage, detail }); };
    setStage("blockMesh", "Generating background Cartesian domain (mock mode)");
    emit({ type: "log", line: "[mock] blockMesh: 48x24x24 background hex grid generated." });
    await sleep(180);
    if (cancelled) return;

    setStage("snappyHexMesh", "Castellating, snapping & adding prism layers (mock mode)");
    emit({ type: "log", line: "[mock] snappyHexMesh: snapped 100% obstacle faces + 3 boundary layers." });
    await sleep(220);
    if (cancelled) return;

    setStage("checkMesh", "Auditing mesh quality");
    emit({
      type: "checkMesh",
      audit: { cells: 64280, points: 71420, faces: 198400, maxNonOrthoDeg: 41.2, avgNonOrthoDeg: 7.4, maxSkewness: 1.82, maxAspectRatio: 11.4, passed: true },
    });
    await sleep(160);
    if (cancelled) return;

    setStage("solving", `Running ${job.solver} (${job.numProcs} procs, mock mode)`);
    const isInternal = existsSync(join(job.caseDir, "constant/triSurface/pipeInterior.stl"));
    const isCompressible = job.solver === "rhoPimpleFoam";
    const isVof = job.solver === "interFoam";
    const dtProbe = isCompressible ? 0.0005 : isVof ? 0.02 : 0.002;
    const toneHz = isCompressible ? 258.2 : isVof ? 3.2 : 45.0;
    const toneAmp = isCompressible ? 1450 : isVof ? 2800 : 420;
    const pMean = isCompressible ? 101325 : 0;

    for (let it = 1; it <= 64; it += 1) {
      if (cancelled) return;
      const step = it * 10;
      const decay = Math.exp(-it * 0.09);
      const tProbe = (it - 1) * dtProbe;
      const probe0Pa = pMean + toneAmp * Math.sin(2 * Math.PI * toneHz * tProbe) + 0.15 * toneAmp * Math.sin(2 * Math.PI * toneHz * 3 * tProbe);
      emit({
        type: "residual",
        point: {
          timeStep: step,
          ux: Number((0.45 * decay + 4e-5).toExponential(2)),
          uy: Number((0.32 * decay + 3e-5).toExponential(2)),
          p: Number((0.85 * Math.exp(-it * 0.07) + 9e-5).toExponential(2)),
          k: Number((0.28 * decay + 5e-5).toExponential(2)),
          omega: Number((0.22 * decay + 4e-5).toExponential(2)),
          ...(isVof ? { alphaWater: Number((0.35 * Math.exp(-it * 0.1) + 2e-5).toExponential(2)) } : {}),
          ...(isCompressible ? { enthalpy: Number((0.18 * decay + 2e-5).toExponential(2)) } : {}),
        },
      });
      emit({
        type: "force",
        point: {
          timeStep: step,
          cd: Number((1.14 + 0.25 * Math.exp(-it * 0.12) * Math.cos(it * 0.6)).toFixed(4)),
          cl: Number((0.02 + 0.12 * Math.exp(-it * 0.11) * Math.sin(it * 0.6)).toFixed(4)),
        },
      });
      if (isInternal || isCompressible || isVof) {
        emit({
          type: "probe",
          point: {
            timeS: Number(tProbe.toFixed(6)),
            probe0Pa: Number(probe0Pa.toFixed(2)),
            probe1Pa: Number((pMean + 0.45 * toneAmp * Math.cos(2 * Math.PI * toneHz * tProbe)).toFixed(2)),
          },
        });
      }
      emit({ type: "log", line: `[mock ${job.solver}] Time = ${step} | p'=${(probe0Pa - pMean).toFixed(1)} Pa` });
      await sleep(35);
    }

    setStage("postProcess", "Exporting VTK Z-midplane slice");
    const vtkPath = join(job.caseDir, "mock_zNormal.vtk");
    writeFileSync(vtkPath, buildMockVtkSliceText(), "utf-8");
    job.slicePath = vtkPath;
    job.stage = "completed";
    emit({ type: "done", stage: "completed", hasSlice: true });
  };

  void run().catch((err) => {
    job.stage = "failed";
    emit({ type: "error", message: err instanceof Error ? err.message : String(err) });
  });
  return { cancel };
}

// OpenFOAM bashrc treats positional arguments as configuration settings. Source it in a zero-argument function.
export const OPENFOAM_EXEC_SCRIPT = 'foamrc="$1"; shift; foam_setup(){ source "$foamrc" >/dev/null 2>&1; }; foam_setup && exec "$@"';
export function runRealOpenFoamPipeline(job, bashrcPath, emit) {
  let activeChild = null;
  let cancelled = false;
  let forcePollTimer = null;
  let lastForceCount = 0;

  const cancel = () => {
    cancelled = true;
    if (forcePollTimer) clearInterval(forcePollTimer);
    if (activeChild) {
      try { process.kill(-activeChild.pid,"SIGTERM"); } catch { /* ignore */ }
    }
    job.stage = "cancelled";
    emit({ type: "done", stage: "cancelled", hasSlice: Boolean(job.slicePath) });
  };

  const runShell = (cmd, onLine) =>
    new Promise((resolve, reject) => {
      const child=spawn("bash",["-c",OPENFOAM_EXEC_SCRIPT,"foam",bashrcPath,...cmd.split(/ +/)],{cwd:job.caseDir,stdio:["ignore","pipe","pipe"],detached:true});
      const timer=setTimeout(()=>{try{process.kill(-child.pid,"SIGKILL")}catch{}},900000);
      activeChild = child;
      let captured = "";
      let lineBuf = "";

      const handleChunk = (chunk) => {
        const text = chunk.toString("utf-8");
        if(captured.length<16*1024*1024)captured+=text;
        lineBuf += text;
        const parts = lineBuf.split(/\r?\n/);
        lineBuf = parts.pop() ?? "";
        for (const l of parts) onLine?.(l);
      };

      child.stdout.on("data", handleChunk);
      child.stderr.on("data", handleChunk);
      child.on("error", (e) => {clearTimeout(timer);reject(e);});
      child.on("close", (code) => {
        clearTimeout(timer);
        activeChild = null;
        if (lineBuf.trim()) onLine?.(lineBuf);
        if (cancelled) return resolve(captured);
        if (code === 0) resolve(captured);
        else reject(new Error(`Command "${cmd}" exited with code ${code}.`));
      });
    });

  const run = async () => {
    const setStage = (stage, detail) => { job.stage = stage; emit({ type: "stage", stage, detail }); };

    setStage("blockMesh", "Running blockMesh");
    await runShell("blockMesh", (line) => emit({ type: "log", line }));
    if (cancelled) return;

    if(existsSync(join(job.caseDir,"system/snappyHexMeshDict"))){setStage("snappyHexMesh", "Running snappyHexMesh -overwrite");await runShell("snappyHexMesh -overwrite",(line)=>emit({type:"log",line}));}
    if (cancelled) return;

    setStage("checkMesh", "Auditing mesh quality with checkMesh");
    const bodyFit=existsSync(join(job.caseDir,"bodyFitReceipt.json"));
    const cmLog = await runShell(bodyFit?"checkMesh -allTopology -allGeometry":"checkMesh", (line) => emit({ type: "log", line }));
    const meshAudit=parseCheckMeshStdout(cmLog);emit({type:"checkMesh",audit:meshAudit});if(!meshAudit.passed)throw Error("Mesh quality gate failed; solve held.");
    if (cancelled) return;

    const useMpi = job.numProcs > 1;
    if (useMpi) {
      // Update decomposeParDict subdomain count to match requested procs
      const decPath = join(job.caseDir, "system/decomposeParDict");
      if (existsSync(decPath)) {
        const prev = readFileSync(decPath, "utf-8");
        writeFileSync(decPath, prev.replace(/numberOfSubdomains\s+\d+;/, `numberOfSubdomains ${job.numProcs};`), "utf-8");
      }
      setStage("decomposePar", `Decomposing mesh across ${job.numProcs} MPI subdomains`);
      await runShell("decomposePar -force", (line) => emit({ type: "log", line }));
      if (cancelled) return;
    }

    setStage("solving", `Running ${job.solver}${useMpi ? ` (MPI -np ${job.numProcs})` : ""}`);
    const resParser = createStreamingResidualParser((pt) => emit({ type: "residual", point: pt }));
    const sent=[];
    let probeWarning, lastField, lastUnit;
    const pollPressure = (finished=false) => {
      const pFile = findLatestFile(join(job.caseDir, "postProcessing/acousticProbes"), (_, n) => n === "p" || n === "p_rgh");
      if (!pFile) return;
      try {
        const expected = requestedLocations(readFileSync(join(job.caseDir,"system/controlDict"),"utf-8"));
        const field = pFile.endsWith("p_rgh") ? "p_rgh" : "p";
        if(lastField && lastField!==field)throw Error("Pressure field changed during monitoring");
        const initial = join(job.caseDir,"0",field);
        const unit = pressureUnit(existsSync(initial)?readFileSync(initial,"utf-8"):"");
        if(lastUnit && unit!==lastUnit)throw Error("Pressure units changed during monitoring");
        const points=pressureUpdate(sent,readFileSync(pFile,"utf-8"),expected,finished);
        for(const point of points){
          emit({type:"probe",point:{...point,field,rawUnit:unit,iteration:/^simpleFoam$/.test(job.solver)}});
          sent.push(point); lastField=field; lastUnit=unit;
        }
        probeWarning=undefined;
      }catch(error){
        if(probeWarning!==error.message)emit({type:"log",line:"Probe warning · "+error.message});
        probeWarning=error.message;
      }
    };

    // Poll forceCoeffs1 and acousticProbes every 1.2s during solve
    forcePollTimer = setInterval(() => {
      const fDat = findLatestFile(join(job.caseDir, "postProcessing/forceCoeffs1"), (_, n) => n.endsWith(".dat"));
      if (fDat) {
        try {
          const pts = parseForceCoeffsFile(readFileSync(fDat, "utf-8"));
          for (let i = lastForceCount; i < pts.length; i += 1) emit({ type: "force", point: pts[i] });
          lastForceCount = pts.length;
        } catch { /* ignore concurrent write */ }
      }
      pollPressure();
    }, 1200);

    const solveCmd = useMpi
      ? `mpirun -np ${job.numProcs} ${job.solver} -parallel`
      : job.solver;
    await runShell(solveCmd, (line) => {
      resParser.pushLine(line);
      emit({ type: "log", line });
    });
    resParser.finish();
    pollPressure(true);
    if (forcePollTimer) { clearInterval(forcePollTimer); forcePollTimer = null; }
    if (cancelled) return;

    if (useMpi) {
      setStage("reconstructPar", "Reconstructing parallel fields");
      await runShell("reconstructPar -latestTime", (line) => emit({ type: "log", line }));
      if (cancelled) return;
    }

    setStage("postProcess", "Locating VTK mid-plane cut & preparing ParaView archive");
    job.slicePath = findLatestVtkSlice(job.caseDir);
    writeFileSync(join(job.caseDir, `${job.caseName}.foam`), "", "utf-8");
    job.stage = "completed";
    emit({ type: "done", stage: "completed", hasSlice: Boolean(job.slicePath) });
  };

  void run().catch((err) => {
    if (forcePollTimer) clearInterval(forcePollTimer);
    job.stage = "failed";
    emit({ type: "error", message: err instanceof Error ? err.message : String(err) });
  });

  return { cancel };
}
