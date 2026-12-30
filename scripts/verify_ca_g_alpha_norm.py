"""Reconstruct raw algebraic residuals from OpenFOAM v2512's reported norm factor.
A constant alpha field can make the default scaled norm near zero. A raw L1
balance is checked independently against a conservative minimum-cell storage rate.
No pass from the End marker, alpha bounds, or tolerance alone.
"""
import json,math,pathlib,re,sys
case=pathlib.Path(sys.argv[1]); d=json.loads((case/"alphaNormDiagnostic.json").read_text()); ref=json.loads((case/"venturiBenchmark.json").read_text())
log=(case/"log.interPhaseChangeFoam").read_text() if (case/"log.interPhaseChangeFoam").exists() else ""
mesh=(case/"log.checkMesh").read_text() if (case/"log.checkMesh").exists() else ""
pattern=r"Solving for alpha\.water, Initial residual = ([^,]+), Final residual = ([^,]+), No Iterations (\d+)"
factor=None; samples=[]; malformed=0; time=0.
for line in log.splitlines():
 t=re.match(r"^Time = ([-+\d.eE]+)",line)
 if t: time=float(t[1])
 f=re.search(r"Normalisation factor\s*=\s*([-+\d.eE]+)",line)
 if f: factor=float(f[1])
 m=re.search(pattern,line)
 if m:
  try:
   a,b,n=float(m[1]),float(m[2]),int(m[3])
   if factor is None or not all(math.isfinite(x) for x in [a,b,factor]) or factor<=0:raise ValueError()
   samples.append({"timeS":time,"initial":a,"final":b,"iterations":n,"normFactor":factor,"rawL1":b*factor})
  except ValueError:malformed+=1
  factor=None
def nums(pattern,s):return [float(x) for x in re.findall(pattern,s)]
mins=nums(r"Min\(alpha\.water\)\s*=\s*([-+\d.eE]+)",log)
maxs=nums(r"Max\(alpha\.water\)\s*=\s*([-+\d.eE]+)",log)
vol=nums(r"Min volume\s*=\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)",mesh)
rate=(vol[0]/ref["maxDtS"]) if vol and vol[0]>0 else None
raw_max=max((s["rawL1"] for s in samples),default=None)
ratio=raw_max/rate if rate and raw_max is not None else None
complete=bool(re.search(r"(?m)^End\s*$",log)) and time>=ref["durationS"]*(1-1e-6)
all_count=len(re.findall(pattern,log))
bounded=bool(mins and maxs) and min(mins)>=-1e-5 and max(maxs)<=1.00001
caps=sum(s["iterations"]>=1000 for s in samples)
normalized_above=sum(s["final"]>1e-6 for s in samples)
# Raw L1 m3/s, relative to minimum-cell V/dt, conservatively bounds every individual cell.
raw_pass=bool(samples) and malformed==0 and all_count==len(samples) and ratio is not None and ratio<=1e-6 and raw_max<=1e-10
if d["norm"]=="none":raw_pass=raw_pass and all(abs(x["normFactor"]-1)<1e-12 and x["rawL1"]<=d["alphaTolerance"]*1.000001 for x in samples) and caps==0
status="BOUNDED_LINEAR_BALANCE_CONTROL_PHYSICAL_HOLD" if complete and bounded and raw_pass and "Mesh OK" in mesh else "HOLD_INCOMPLETE_OR_INVALID_NUMERICAL_CONTROL"
out={"case":case.name,"mode":d["mode"],"status":status,"trajectoryComplete":complete,"actualEndS":time,"meshMinVolumeM3":vol[0] if vol else None,"minCellStorageRateM3s":rate,"alphaSolveCount":all_count,"parsedNormFactorCount":len(samples),"malformed":malformed,"iterationCapHits":caps,"defaultScaledAbove1e6":normalized_above if d["norm"]=="default" else None,
 "normFactorMin":min((x["normFactor"] for x in samples),default=None),"normFactorMax":max((x["normFactor"] for x in samples),default=None),
 "rawL1MaxM3s":raw_max,"relativeToMinCellStorageRate":ratio,"rawBalanceGate":raw_pass,"alphaMin":min(mins,default=None),"alphaMax":max(maxs,default=None),"domainBoundsGate":bounded,
 "iterationCapFirstTen":[x for x in samples if x["iterations"]>=1000][:10],
 "worstRawTen":sorted(samples,key=lambda x:x["rawL1"],reverse=True)[:10],
 "limitations":"Diagnostic algebraic residual of alpha predictor only, not mass closure, pressure coupling, measured void or force qualification."}
(case/"alpha-norm-audit.json").write_text(json.dumps(out,indent=2,allow_nan=False));print(json.dumps(out,indent=2,allow_nan=False))
