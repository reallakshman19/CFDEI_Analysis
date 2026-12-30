"""Score only matching area-integrated CT quantities; no fabricated experimental onset."""
import json, math, pathlib, sys
import numpy as np
root=pathlib.Path(sys.argv[1])
rows=[]
for case in sorted(root.iterdir()):
 if not case.is_dir() or not (case/"venturiBenchmark.json").exists():continue
 ref=json.loads((case/"venturiBenchmark.json").read_text())
 records=[]
 for i,x in enumerate(ref["reference"]["xOverL"]):
  files=list((case/"postProcessing"/f"station_{i}").glob("*/*.dat"))
  samples=[]
  for file in files:
   for line in file.read_text().splitlines():
    if not line or line.startswith("#"):continue
    val=line.split()
    if len(val)>=2:samples.append([float(val[0]),1-float(val[-1])])
  if not samples:raise RuntimeError(f"{case.name} missing station {i} actual result")
  a=np.array(sorted(dict(samples).items()))
  if not np.all(np.isfinite(a)) or np.any(a[:,1]<-1e-4) or np.any(a[:,1]>1.0001):
   raise ValueError(f"invalid void fractions {case.name} station {i}")
  # Adaptive sampling: integrate against elapsed time rather than averaging rows.
  chosen=a[a[:,0]>=ref["durationS"]/3]
  if len(chosen)<3 or chosen[-1,0]<ref["durationS"]*.95:raise ValueError("Incomplete source window")
  mean=float(np.trapezoid(chosen[:,1],chosen[:,0])/(chosen[-1,0]-chosen[0,0]))
  target=ref["reference"]["vapourAreaMm2"][i]/ref["reference"]["nominalAreaMm2"][i] if ref["regime"]!="liquid" else None
  records.append({"xOverL":x,"computedAreaMeanVoid":mean,"measuredAreaIntegralOverNominal":target,"errorPct":None if target is None else 100*(mean-target)/target,"samples":len(chosen),"startS":float(chosen[0,0]),"endS":float(chosen[-1,0])})
 rows.append({"case":case.name,"regime":ref["regime"],"method":ref["method"],"sigma":ref["computedSigma"],"cells":ref["mesh"]["cells"],"records":records,"status":"HOLD_SHORT_WINDOW_AND_MODEL_EQUIVALENCE" if ref["regime"]!="liquid" else "NUMERICAL_NONCAVITATING_CONTROL","maxReferenceAbsErrorPct":max((abs(x["errorPct"]) for x in records if x["errorPct"] is not None),default=None)})
coarse=next((x for x in rows if x["case"]=="bubbly_coarse"),None)
fine=next((x for x in rows if x["case"]=="bubbly_fine"),None)
comparison=None
if coarse and fine:
 a=np.array([x["computedAreaMeanVoid"] for x in coarse["records"]]);b=np.array([x["computedAreaMeanVoid"] for x in fine["records"]])
 comparison={"rmsPct":float(100*np.linalg.norm(a-b)/max(np.linalg.norm(b),1e-12)),"maxAbsoluteVoidDifference":float(np.max(abs(a-b)))}
(root/"venturi-comparison.json").write_text(json.dumps({"cases":rows,"meshAndTimeChange":comparison,"claim":"Source-generated isothermal phase-change control only. No collapse-wave, measured inception or stationary phase-average claim."},indent=2))
print(json.dumps({"cases":[{k:v for k,v in x.items() if k!="records"} for x in rows],"meshAndTimeChange":comparison}))
