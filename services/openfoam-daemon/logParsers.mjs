export function createStreamingResidualParser(onPoint) {
  let current = null;
  const timeRe = /^Time\s*=\s*([0-9eE.+\-]+)/;
  const solveRe = /Solving for\s+([A-Za-z0-9_.]+),\s*Initial residual\s*=\s*([0-9eE.+\-]+)/;

  const flush = () => {
    if (!current) return;
    if (
      current.ux !== undefined ||
      current.uy !== undefined ||
      current.p !== undefined ||
      current.k !== undefined ||
      current.t !== undefined ||
      current.alphaWater !== undefined ||
      current.enthalpy !== undefined
    ) {
      onPoint(current);
    }
  };

  return {
    pushLine(rawLine) {
      const line = rawLine.trim();
      const tm = timeRe.exec(line);
      if (tm) {
        flush();
        const t = Number(tm[1]);
        current = Number.isFinite(t) ? { timeStep: t } : null;
        return;
      }
      if (!current) return;
      const sm = solveRe.exec(line);
      if (!sm) return;
      const val = Number(sm[2]);
      if (!Number.isFinite(val)) return;
      const f = sm[1];
      if (f === "Ux") current.ux = val;
      else if (f === "Uy") current.uy = val;
      else if (f === "Uz") current.uz = val;
      else if (f === "p" || f === "p_rgh") current.p = val;
      else if (f === "k") current.k = val;
      else if (f === "omega") current.omega = val;
      else if (f === "epsilon") current.epsilon = val;
      else if (f === "T") current.t = val;
      else if (f === "alpha.water") current.alphaWater = val;
      else if (f === "h" || f === "e") current.enthalpy = val;
    },
    finish() {
      flush();
      current = null;
    },
  };
}

export function parseCheckMeshStdout(logText) {
  const grab = (re, fb = 0) => {
    const m = re.exec(logText);
    const n = m ? Number(m[1]) : fb;
    return Number.isFinite(n) ? n : fb;
  };
  const noMatch = /Mesh non-orthogonality Max:\s*([0-9eE.+\-]+)\s*average:\s*([0-9eE.+\-]+)/i.exec(logText);
  return {
    cells: grab(/cells:\s*(\d+)/i),
    points: grab(/points:\s*(\d+)/i),
    faces: grab(/faces:\s*(\d+)/i),
    maxNonOrthoDeg: noMatch ? Number(noMatch[1]) : 0,
    avgNonOrthoDeg: noMatch ? Number(noMatch[2]) : 0,
    maxSkewness: grab(/Max skewness\s*=\s*([0-9eE.+\-]+)/i),
    maxAspectRatio: grab(/Max aspect ratio\s*=\s*([0-9eE.+\-]+)/i),
    passed: /\bMesh OK\b/i.test(logText) && !/Failed\s+\d+\s+mesh checks/i.test(logText),
  };
}

export function parseForceCoeffsFile(datText) {
  const lines = datText.split(/\r?\n/);
  const out = [];
  let cdCol = 1, clCol = 2, cmCol = 3;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const cols = line.replace(/^#/, "").trim().split(/\s+/);
      const icd = cols.findIndex((c) => c === "Cd");
      const icl = cols.findIndex((c) => c === "Cl");
      const icm = cols.findIndex((c) => c === "CmPitch" || c === "Cm");
      if (icd > 0) cdCol = icd;
      if (icl > 0) clCol = icl;
      if (icm > 0) cmCol = icm;
      continue;
    }
    const vals = line.split(/\s+/).map(Number);
    if (vals.length > Math.max(cdCol, clCol) && Number.isFinite(vals[0])) {
      out.push({
        timeStep: vals[0],
        cd: Number.isFinite(vals[cdCol]) ? vals[cdCol] : 0,
        cl: Number.isFinite(vals[clCol]) ? vals[clCol] : 0,
        cmPitch: Number.isFinite(vals[cmCol]) ? vals[cmCol] : undefined,
      });
    }
  }
  return out;
}

export function parseProbePressureFile(probeText) {
  const out = [];
  for (const raw of probeText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const vals = line.split(/\s+/).map(Number);
    if (vals.length >= 2 && Number.isFinite(vals[0]) && Number.isFinite(vals[1])) {
      out.push({
        timeS: vals[0],
        probe0Pa: vals[1],
        probe1Pa: vals.length >= 3 && Number.isFinite(vals[2]) ? vals[2] : undefined,
      });
    }
  }
  return out;
}
