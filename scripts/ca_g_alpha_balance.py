"""Read solver-reported raw L1 residual; do not equate it to physical convergence."""
import math,re
NUM=r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?"
ALPHA=r"Solving for alpha\.water, Initial residual = ([^,]+), Final residual = ([^,]+), No Iterations (\d+)"
def raw_alpha_gate(log,mesh,dict_text,max_dt,declared):
 expected={"norm":"none","rawL1ToleranceM3s":1e-10,"limiterIterations":8,"localStorageRatioLimit":1e-6,"qualification":"CANDIDATE_NUMERICAL_CONTROL_PHYSICAL_HOLD"}
 block=re.search(r'"alpha\.water\.\*"\s*\{([^}]*)\}',dict_text)
 declared_ok=declared==expected and block is not None and all(k in block[1] for k in ("MULESCorr yes;","nLimiterIter 8;","norm none;","log 2;","tolerance 1e-10;","relTol 0;"))
 samples=[];factor=None;bad=0;count=0
 for line in log.splitlines():
  f=re.search(r"Normalisation factor\s*=\s*("+NUM+r")",line)
  if f:factor=float(f[1])
  m=re.search(ALPHA,line)
  if m:
   count+=1
   try:
    residual=float(m[2]);n=int(m[3])
    if factor is None or not math.isfinite(residual) or residual<0 or factor!=1:raise ValueError()
    samples.append((residual*factor,n))
   except ValueError:bad+=1
   factor=None
 v=re.search(r"Min volume\s*=\s*("+NUM+r")",mesh)
 rate=float(v[1])/max_dt if v and math.isfinite(max_dt) and max_dt>0 and float(v[1])>0 else None
 raw=max((x for x,n in samples),default=None)
 ratio=raw/rate if raw is not None and rate else None
 caps=sum(n>=1000 for x,n in samples)
 passed=bool(declared_ok and count and bad==0 and len(samples)==count and caps==0 and raw<=1e-10*1.000001 and ratio is not None and ratio<=1e-6)
 return {"rawNormFactorCount":len(samples),"rawDeclaredControlsMatch":declared_ok,"rawL1MaxM3s":raw,"relativeToMinCellStorageRate":ratio,"rawBalanceGate":passed,"status":"WITHIN_RAW_ALPHA_BALANCE_SCREEN" if passed else "HOLD_RAW_ALPHA_BALANCE_OR_METHOD_EVIDENCE"}
