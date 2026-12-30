"""Independent CA-H03 three-run numerical comparison; never physical qualification.

Usage: python compare_ca_h03_urans.py wall1.zip guard10.zip guard10_time.zip
Reads exact provider archive members without extracting paths. Actual raw traces,
not just self-reported mean loss coefficients, determine the comparison.
"""
from __future__ import annotations
import argparse, hashlib, json, math, re, statistics, zipfile
from pathlib import Path

TAGS = ("wall1", "guard10", "guard10_time")
EXPECTED = dict(zip(TAGS, (("40D_wall1", 1e-4), ("40D_guard10", 1e-4), ("40D_guard10", 5e-5))))
GATES = ("stationarityGate", "fluxGate", "CourantGate", "linearResidualGate")
METRICS = ("KplaneMean", "KwallMean", "ThroatPressurePaMean", "ThroatWallPressurePaMean")

def require(condition, message):
    if not condition:
        raise ValueError(message)

class Archive:
    def __init__(self, path):
        self.path = Path(path)
        self.z = zipfile.ZipFile(path)
        names = [x.filename for x in self.z.infolist() if not x.is_dir()]
        require(len(names) == len(set(names)), "duplicate archive path")
        self.names = names

    def read(self, suffix):
        hit = [n for n in self.names if n == suffix or n.endswith("/" + suffix)]
        require(len(hit) == 1, "member not unique: " + suffix)
        return self.z.read(hit[0])

    def series(self, group, file, columns):
        pattern = re.compile(r"(?:^|/)postProcessing/" + re.escape(group) + r"/[^/]+/" + re.escape(file) + r"$")
        hit = [n for n in self.names if pattern.search(n)]
        require(len(hit) == 1, "missing or ambiguous time series: " + group)
        rows = {}
        last = float("-inf")
        for line in self.z.read(hit[0]).decode().splitlines():
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            vals = [float(x) for x in line.replace("(", " ").replace(")", " ").split()]
            require(len(vals) == columns + 1 and all(map(math.isfinite, vals)), "invalid trace: " + group)
            t = vals[0]
            require(t > last, "non-monotonic time: " + group)
            index = round(t / .002)
            require(abs(t - index * .002) < 1e-8, "off-grid sample: " + group)
            require(index not in rows, "duplicate sample: " + group)
            rows[index], last = vals[1:], t
        require(set(range(151, 301)).issubset(rows), "incomplete final window: " + group)
        return rows

def shear_probes(shear, start, rho):
    """Six point samples, x-positive downstream; not wall-area averages.
    Raw OpenFOAM stress sign is preserved, and reversal is only relative
    to the straight downstream reference probe (last station).
    """
    indices = range(start, start + 50)
    vectors = [[rho * statistics.mean(shear[i][3*j+k] for i in indices)
                for k in range(3)] for j in range(6)]
    axial = [v[0] for v in vectors]
    reference = axial[-1]
    sign = 1 if reference > 1e-9 else -1 if reference < -1e-9 else 0
    opposite = [sum(sign * rho * shear[i][3*j] < -1e-9 for i in indices) / 50
                if sign else None for j in range(6)]
    return dict(wallShearVectorPaMean=vectors, wallShearAxialXPaMean=axial,
                wallShearOppositeStraightReferenceFraction=opposite,
                wallShearStraightReferenceSign=sign)

def log_gates(log):
    """Recompute the pinned solver-log gates; missing values are not a pass."""
    number = r"[-+\d.eE]+"
    courant = [float(x) for x in re.findall(r"Courant Number mean:\s*" + number + r"\s+max:\s*(" + number + ")", log)]
    fields = ("p", "Ux", "Uy", "Uz", "k", "omega")
    maxima = {}
    for name in fields:
        values = [float(x) for x in re.findall(r"Solving for " + name + r", Initial residual = " + number + r", Final residual = (" + number + ")", log)]
        if values:
            require(all(math.isfinite(v) and v >= 0 for v in values), "invalid final residual")
            maxima[name] = max(values[-20:])
    require(all(math.isfinite(v) and v >= 0 for v in courant), "invalid Courant trace")
    return dict(maxCourant=max(courant) if courant else None,
                last20FinalResidualMaximum=maxima,
                CourantGate=bool(courant) and max(courant) <= .8,
                linearResidualGate=all(name in maxima and maxima[name] <= (1e-7 if name == "p" else 1e-6) for name in fields))

def review_run(tag, path):
    a = Archive(path)
    try:
        r = json.loads(a.read("uransControl.json"))
        receipt = json.loads(a.read("h03-urans-result.json"))
        tier, dt = EXPECTED[tag]
        require(r["tier"] == tier and r["dtS"] == dt and r["endTimeS"] == .6 and r["sampleIntervalS"] == .002, "wrong run identity: " + tag)
        require(r["Qm3s"] == .002948 and r["rhoKgM3"] == 998.3 and r["sourceDoi"] == "10.1016/j.ijmultiphaseflow.2018.04.019", "wrong pinned physical source")
        require(a.read("transient-status.txt").decode().strip() == "EXECUTED", "transient incomplete")
        log = a.read("log.pimpleFoam").decode()
        require(re.search(r"(?m)^End\s*$", log), "missing actual solver End")
        raw_log = log_gates(log)
        mesh = a.read("log.checkMesh").decode()
        require("Mesh OK" in mesh, "mesh not checked")
        require(int(re.search(r"(?m)^\s*cells:\s+(\d+)\s*$", mesh)[1]) == r["cells"], "mesh count mismatch")
        require(hashlib.sha256(a.read("system/blockMeshDict")).hexdigest() == r["geometrySha256"], "mesh hash mismatch")
        require(receipt["numericalCompletion"] is True and receipt["actualCells"] == r["cells"], "receipt not completed")
        p1, p2, throat, qin, qout = [a.series(n, "surfaceFieldValue.dat", 1) for n in ("P1","P2","Throat","InletFlux","OutletFlux")]
        taps, tw = a.series("wallTaps","p",2), a.series("throatWall","p",7)
        yp, shear = a.series("zoneWall","yPlus",6), a.series("zoneWall","wallShearStress",18)
        blocks = []
        for start in (151, 201, 251):
            data = []
            for i in range(start, start + 50):
                q = -qin[i][0]
                require(q > 0, "nonpositive inlet flow")
                velocity = q/(math.pi*(.05/3)**2/4)
                dyn = velocity**2/2
                data.append(((p1[i][0]-p2[i][0])/dyn, (taps[i][0]-taps[i][1])/dyn,
                    (throat[i][0]-p2[i][0])*r["rhoKgM3"], (min(tw[i])-p2[i][0])*r["rhoKgM3"],
                    100*abs(q/r["Qm3s"]-1), 100*abs(qout[i][0]/q-1)))
            means = dict(zip(METRICS, [statistics.mean(x[j] for x in data) for j in range(4)]))
            means.update(maxQErrorPct=max(x[4] for x in data), maxFluxResidualPct=max(x[5] for x in data),
                         yPlusMean=[statistics.mean(yp[i][j] for i in range(start,start+50)) for j in range(6)],
                         shearPaMean=[r["rhoKgM3"]*statistics.mean(math.sqrt(sum(x*x for x in shear[i][3*j:3*j+3])) for i in range(start,start+50)) for j in range(6)])
            means.update(shear_probes(shear, start, r["rhoKgM3"]))
            blocks.append(means)
        for block, reported in zip(blocks, receipt["blocks"], strict=True):
            require(math.isclose(block["KplaneMean"],reported["KplaneMean"],rel_tol=1e-10,abs_tol=1e-12), "raw/receipt K disagreement")
        stationarity = max(100*abs(x["KplaneMean"]-y["KplaneMean"])/max(abs(y["KplaneMean"]),1e-12) for x,y in zip(blocks,blocks[1:]))
        flow = max(max(x["maxQErrorPct"],x["maxFluxResidualPct"]) for x in blocks)
        independent = dict(stationarityGate=stationarity <= 2, fluxGate=flow <= .5,
                           CourantGate=raw_log["CourantGate"], linearResidualGate=raw_log["linearResidualGate"])
        reported = {k:receipt[k] for k in GATES}
        agree = all(reported[k] is independent[k] for k in GATES)
        return dict(tag=tag, archiveSha256=hashlib.sha256(Path(path).read_bytes()).hexdigest(), control=r,
                    blocks=blocks, KstationarityPct=stationarity, flowGatePct=flow,
                    archiveComplete=True, independentlyReplayed=True, receiptGates=reported,
                    independentlyRecomputedGates=independent, rawSolverLogGates=raw_log,
                    receiptGateAgreement=agree, numericalGates=agree and all(independent.values()))
    finally:
        a.z.close()

def compare(paths):
    require(len(paths) in (2, 3), "expected two mesh archives or all three archives")
    runs = {tag:review_run(tag,path) for tag,path in zip(TAGS[:len(paths)],paths,strict=True)}
    ref = runs["guard10"]["control"]
    time = runs["guard10_time"]["control"] if "guard10_time" in runs else None
    wall = runs["wall1"]["control"]
    fields = ("Qm3s","rhoKgM3","nuM2s","entranceDiameters","outletXM","P2Interior","sectionCells","zoneProbeLocationsM","postStartupWindowsS")
    for tag, run in runs.items():
        require(all(run["control"][f] == ref[f] for f in fields), "non-equivalent physical inputs: "+tag)
    if time is not None:
        require(ref["geometrySha256"] == time["geometrySha256"] and ref["cells"] == time["cells"], "time-step mesh changed")
        require(ref["checkpointSHA256"] == time["checkpointSHA256"], "time-step initial checkpoint differs")
    require(wall["geometrySha256"] != ref["geometrySha256"] and wall["radialCells"] != ref["radialCells"], "wall control not distinct")
    differences = {}
    pairs = [("wall_and_radial_resolution", "wall1", "guard10")]
    if time is not None:
        pairs.append(("time_step_same_mesh", "guard10", "guard10_time"))
    for label, coarse, finer in pairs:
        x, y = runs[coarse]["blocks"][-1], runs[finer]["blocks"][-1]
        differences[label] = {key:{"first":x[key],"second":y[key],"signedDelta":y[key]-x[key],
            "absolutePctOfSecond":100*abs(y[key]-x[key])/abs(y[key]) if abs(y[key])>1e-12 else None} for key in METRICS}
        differences[label]["zoneYPlusSignedDelta"] = [b-a for a,b in zip(x["yPlusMean"], y["yPlusMean"],strict=True)]
        differences[label]["zoneWallShearPaSignedDelta"] = [b-a for a,b in zip(x["shearPaMean"], y["shearPaMean"],strict=True)]
        differences[label]["wallPointAxialXPaSignedDelta"] = [b-a for a,b in zip(x["wallShearAxialXPaMean"], y["wallShearAxialXPaMean"],strict=True)]
    gates_pass = all(r["numericalGates"] for r in runs.values())
    # Pinned CA-H03 work instruction: <=5% pairwise K sensitivity only if all runs pass.
    # This is not an observed convergence order or experimental accuracy.
    k_deltas = {key: val["KplaneMean"]["absolutePctOfSecond"] for key,val in differences.items()}
    k_gate = (all(v is not None and v <= 5 for v in k_deltas.values())
              if time is not None and gates_pass else None)
    status = ("PARTIAL_NUMERICAL_REVIEW_PHYSICAL_HOLD" if time is None else
              "HOLD_WITHIN_RUN_NUMERICAL_GATES" if not gates_pass else
              "HOLD_PAIRWISE_K_SENSITIVITY" if not k_gate else "NUMERICAL_REVIEW_PHYSICAL_HOLD")
    return {"status":status, "archiveCompleteness": "COMPLETE" if time is not None else "PARTIAL",
            "crossRunConvergence":"NOT_ESTABLISHED_PAIRWISE_SENSITIVITY_ONLY", "physicalQualification":"HOLD",
            "preregisteredPairwiseKPlaneLimitPct":5, "pairwiseKPlaneSensitivityGate":k_gate, "pairwiseKPlaneAbsDeltaPct":k_deltas,
            "runs":runs,"comparisons":differences,"timeStepComparisonAvailable": time is not None,
            "allRunNumericalGates": time is not None and gates_pass,
            "availableRunNumericalGates": gates_pass,
            "wallSampling":"Six point probes; raw signed X (downstream-positive coordinate), relative direction versus straight reference only; no assertion of wall-area reversal.",
            "interpretation":"Sensitivity, not a mesh convergence order or measured liquid-only K validation. Wall/radial resolution varies together; time-step comparison requires identical initial field and mesh."}

if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("archives",nargs="+",help="wall1.zip guard10.zip [guard10_time.zip]")
    p.add_argument("--output",type=Path)
    a=p.parse_args()
    try:
        result=compare(a.archives)
    except (ValueError,KeyError,IndexError,OSError,AttributeError,zipfile.BadZipFile,TypeError,ZeroDivisionError) as e:
        result={"status":"HOLD_INCOMPLETE_OR_NON_EQUIVALENT","reason":str(e)}
    out=json.dumps(result,indent=2,allow_nan=False)
    if a.output: a.output.write_text(out+"\n")
    print(out)
    # Exit 0 means three run gates and preregistered pairwise K sensitivity passed, never physical qualification.
    if result["status"].startswith(("HOLD_", "PARTIAL_")):raise SystemExit(1)
