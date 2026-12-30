"""Compare actual source-station time averages and split-window stationarity.
No CT equivalence claim from two short windows or an assumed inlet profile."""
import sys,pathlib,json,re,math
case=pathlib.Path(sys.argv[1]);r=json.loads((case/"venturiBenchmark.json").read_text());out={"case":case.name,"physicalQualification":"HOLD_SOURCE_STATIONARITY_AND_MODEL_VALIDATION","records":[]}
try:
 a=json.loads((case/"alpha-norm-audit.json").read_text());assert a["trajectoryComplete"],"incomplete actual source trajectory"
 T=r["durationS"];assert T==.24
 def average(rows,t0,t1):
  assert rows[0][0]<=t0 and rows[-1][0]>=t1-10*r["maxDtS"]-1e-7
  # Interpolate boundaries deterministically; the last sample may be microscopically below exact end.
  end=min(t1,rows[-1][0]);grid=[t0]+[t for t,v in rows if t0<t<end]+[end]
  def at(t):
   for (a,x),(b,y) in zip(rows,rows[1:]):
    if a<=t<=b:return x+(y-x)*(t-a)/(b-a)
   raise ValueError("No interpolation bracket")
  values=[at(t) for t in grid]
  return sum((b-a)*(x+y)/2 for a,b,x,y in zip(grid,grid[1:],values,values[1:]))/(end-t0)
 for i,x in enumerate(r["reference"]["xOverL"]):
  fs=list((case/"postProcessing"/f"station_{i}").glob("*/*.dat"));assert len(fs)==1
  rows=[];area=None
  for l in fs[0].read_text().splitlines():
   if l.startswith("# Area"):area=float(l.split(":")[-1])*1e6
   elif l and not l.startswith("#"):
    v=l.split();rows.append((float(v[0]),1-float(v[-1])))
  assert area and len(rows)>2 and all(math.isfinite(t) and -1e-4<=v<=1.0001 for t,v in rows)
  assert all(b[0]>a[0] for a,b in zip(rows,rows[1:]))
  nominal=r["reference"]["nominalAreaMm2"][i];target=r["reference"]["vapourAreaMm2"][i]/nominal
  w1=average(rows,.12,.18)*area/nominal;w2=average(rows,.18,.24)*area/nominal
  out["records"].append({"xOverL":x,"areaErrorPct":100*(area-nominal)/nominal,"windowAIntegralOverNominal":w1,"windowBIntegralOverNominal":w2,"measuredIntegralOverNominal":target,"meanSignedErrorPct":100*((w1+w2)/2-target)/target})
 rows=out["records"];delta=[x["windowBIntegralOverNominal"]-x["windowAIntegralOverNominal"] for x in rows];den=sum(x["windowBIntegralOverNominal"]**2 for x in rows)
 out["relativeWindowRmsPct"]=100*math.sqrt(sum(d*d for d in delta)/max(den,1e-20));out["absoluteWindowDifferenceMax"]=max(map(abs,delta))
 out["stationarityGate"]=out["relativeWindowRmsPct"]<=5 and out["absoluteWindowDifferenceMax"]<=.02
 out["geometryBasisGate"]=all(abs(x["areaErrorPct"])<=5 for x in rows)
 out["numericalAlphaGate"]=a["rawBalanceGate"] and a["domainBoundsGate"] and a["iterationCapHits"]==0
 out["maxCTErrorPct"]=max(abs(x["meanSignedErrorPct"]) for x in rows)
 out["sourceSetup"]=json.loads((case/"sourceEntranceSetup.json").read_text())
 if (case/"precursorTransfer.json").exists():out["actualPrecursor"]=json.loads((case/"precursorTransfer.json").read_text())
 out["status"]="BOUNDED_SHORT_WINDOW_DIAGNOSTIC_PHYSICAL_HOLD" if out["stationarityGate"] and out["geometryBasisGate"] and out["numericalAlphaGate"] else "HOLD_NUMERICAL_OR_STATIONARITY_GATE"
except (OSError,ValueError,KeyError,AssertionError,ZeroDivisionError) as e:
 out["status"]="HOLD_MISSING_OR_INVALID_ACTUAL_TRAJECTORY";out["reason"]=str(e)
(case/"source-stationarity.json").write_text(json.dumps(out,indent=2,allow_nan=False));print(json.dumps({k:v for k,v in out.items() if k!="records"},indent=2))
