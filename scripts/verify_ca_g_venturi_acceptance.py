"""Promote numerical evidence only; never convert a CT mismatch to physical PASS."""
import json,math,pathlib,sys
EXPECTED={"bubbly_coarse","bubbly_coarse_time","bubbly_fine","bubbly_long","reentrant_coarse","reentrant_fine","liquid_control"}
def validate(d):
 rows=d.get("cases",[])
 if len(rows)!=7 or {r.get("case") for r in rows}!=EXPECTED:raise ValueError("Incomplete seven-case actual candidate matrix")
 for r in rows:
  a=r.get("alphaAudit") or {};mn=r.get("domainMinimumAlphaWater");mx=r.get("domainMaximumAlphaWater")
  if not (r.get("trajectoryCompletion") is True and a.get("method")=="RAW_L1_LIMITER8" and a.get("rawBalanceGate") is True and a.get("iterationCapHits")==0 and a.get("rawNormFactorCount")==a.get("linearSolves") and a.get("linearSolves",0)>0):
   raise ValueError(f"{r.get('case')}: actual raw predictor gate not demonstrated")
  raw=a.get("rawL1MaxM3s");ratio=a.get("relativeToMinCellStorageRate")
  if not all(isinstance(v,(int,float)) and math.isfinite(v) for v in (raw,ratio,mn,mx)) or not (0<=raw<=1e-10*1.000001 and 0<=ratio<=1e-6 and -1e-5<=mn<=mx<=1.00001):
   raise ValueError(f"{r['case']}: numerical residual or phase bound failed")
  if r["case"]=="liquid_control":
   if r.get("status")!="WITHIN_NUMERICAL_NONCAVITATING_CONTROL":raise ValueError("Unexpected vapour in numerical liquid control")
  elif not r.get("status","").startswith("HOLD"):raise ValueError("Physical cavitation result must remain held")
if __name__=="__main__":
 if sys.argv[1]=="--self-test":
  import copy
  d={"cases":[{"case":k,"trajectoryCompletion":True,"alphaAudit":{"method":"RAW_L1_LIMITER8","rawBalanceGate":True,"iterationCapHits":0,"rawNormFactorCount":2,"linearSolves":2,"rawL1MaxM3s":1e-11,"relativeToMinCellStorageRate":1e-7},"domainMinimumAlphaWater":0,"domainMaximumAlphaWater":1,"status":"WITHIN_NUMERICAL_NONCAVITATING_CONTROL" if k=="liquid_control" else "HOLD_PHYSICAL"} for k in EXPECTED]}
  validate(d)
  for mutation in (lambda x:x["cases"].pop(),lambda x:x["cases"][0]["alphaAudit"].update(rawBalanceGate=False),lambda x:x["cases"][0].update(domainMaximumAlphaWater=1.001),lambda x:x["cases"][0]["alphaAudit"].update(iterationCapHits=1000)):
   bad=copy.deepcopy(d);mutation(bad)
   try:validate(bad)
   except ValueError:continue
   raise AssertionError("Numerical falsifier was incorrectly accepted")
  print("Four negative numerical acceptance falsifiers passed")
 else:
  validate(json.loads(pathlib.Path(sys.argv[1]).read_text()));print("7/7 bounded numerical candidate controls; physical qualification not asserted.")
