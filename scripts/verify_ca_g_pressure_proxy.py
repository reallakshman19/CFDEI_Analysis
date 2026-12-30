"""Independent actual Q and K comparison; two measurement conditions explicitly distinct."""
import pathlib,json,re,math,sys,bisect
from ca_g_alpha_balance import raw_alpha_gate
p=pathlib.Path(sys.argv[1]);r=json.loads((p/"venturiBenchmark.json").read_text());proxy=r["sourcePressureProxy"];m=proxy["measurement"];T=r["durationS"];out={"source":proxy,"physicalQualification":"HOLD_2018_ADJACENT_2019_CT_REFERENCE_AND_P2_PLANE_APPROXIMATION"}
def series(name,void=False):
 files=list((p/"postProcessing"/name).glob("*/*.dat"));assert len(files)==1,name
 rows=[];area=None
 for l in files[0].read_text().splitlines():
  if l.startswith("# Area"):area=float(l.split(":")[-1])*1e6
  elif l.strip() and not l.startswith("#"):
   v=l.split();t,x=float(v[0]),float(v[-1]);assert math.isfinite(t) and math.isfinite(x) and (not rows or t>rows[-1][0])
   rows.append((t,1-x if void else x))
 assert len(rows)>2,name
 return rows,area
def time_mean(s,a,b):
 assert s[0][0]<=a and s[-1][0]>=b-10*r["maxDtS"]-1e-7
 b=min(b,s[-1][0]);tt=[t for t,v in s]
 def value(t):
  i=bisect.bisect_left(tt,t)
  if i==0:return s[0][1]
  if i==len(s):return s[-1][1]
  u,x=s[i-1];v,y=s[i];return x+(y-x)*(t-u)/(v-u)
 grid=[a]+[t for t,v in s if a<t<b]+[b];vals=[value(t) for t in grid]
 return sum((v-u)*(a+b)*.5 for u,v,a,b in zip(grid,grid[1:],vals,vals[1:]))/(b-a)
def cycles(s,a,b):
 vals=[(t,v) for t,v in s if a<=t<=b];x=[v for t,v in vals]
 low,high=min(x),max(x);amp=high-low
 if amp<.02:return {"status":"HOLD_NO_RESOLVED_AMPLITUDE","amplitude":amp,"completeCycles":0}
 lo=low+.4*amp;hi=low+.6*amp;armed=False;times=[]
 for t,v in vals:
  if v<=lo:armed=True
  if armed and v>=hi:times.append(t);armed=False
 n=max(0,len(times)-1)
 return {"status":"DIAGNOSTIC" if n>=3 else "HOLD_FEW_COMPLETE_CYCLES","amplitude":amp,"completeCycles":n,"frequencyHz":n/(times[-1]-times[0]) if n else None,"crossingTimesS":times}
try:
 log=(p/"log.interPhaseChangeFoam").read_text();mesh=(p/"log.checkMesh").read_text();d=(p/"system/fvSolution").read_text()
 assert re.search(r"(?m)^End\s*$",log) and "Mesh OK" in mesh
 a=raw_alpha_gate(log,mesh,d,r["maxDtS"],r["alphaNumericalControls"])
 num=r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?"
 mn=[float(x) for x in re.findall(r"Min\(alpha\.water\)\s*=\s*("+num+r")",log)];mx=[float(x) for x in re.findall(r"Max\(alpha\.water\)\s*=\s*("+num+r")",log)]
 out["rawAlphaAudit"]=a;out["domainBoundsGate"]=bool(mn and mx) and min(mn)>=-1e-5 and max(mx)<=1.00001
 out["alphaRange"]=[min(mn),max(mx)]
 qin,_=series("sourceInletFlux");qout,_=series("sourceOutletFlux");p1,_=series("sourceP1");p2,_=series("sourceP2")
 def hydraulic(a,b):
  Q=-time_mean(qin,a,b);Qo=time_mean(qout,a,b);P1=time_mean(p1,a,b);P2=time_mean(p2,a,b)
  U=Q/(math.pi*(.05/3)**2/4);K=(P1-P2)/(.5*proxy["liquidDensityKgM3"]*U*U)
  return {"timeS":[a,b],"Qm3s":Q,"outletQm3s":Qo,"flowErrorPct":100*(Q/proxy["targetQm3s"]-1),"volumetricFluxResidualPct":100*(Qo/Q-1),"P1PlaneKPa":P1/1000,"P2PrescribedPlaneKPa":P2/1000,"realizedK":K,"KErrorPct":100*(K/m["K"]-1),"throatVelocityFromQMs":U}
 out["hydraulicBlocks"]=[hydraulic(a,b) for a,b in [(.2,.3),(.3,.4),(.4,.5)]]
 out["hydraulicLateMean"]=hydraulic(.2,.5)
 rows=[]
 for i,x in enumerate(r["reference"]["xOverL"]):
  s,area=series(f"station_{i}",True);nom=r["reference"]["nominalAreaMm2"][i];target=r["reference"]["vapourAreaMm2"][i]/nom
  means=[time_mean(s,a,b)*area/nom for a,b in [(.2,.3),(.3,.4),(.4,.5)]]
  rows.append({"xOverL":x,"areaErrorPct":100*(area/nom-1),"lateBlockMeans":means,"adjacent2019CTTarget":target,"signedCTErrorPct":100*(sum(means)/len(means)/target-1)})
  if i==0:out["nearThroatCycleDiagnostic"]=cycles(s,.2,.5)
 out["CTStations"]=rows;out["maxAdjacentCTErrorPct"]=max(abs(x["signedCTErrorPct"]) for x in rows)
 out["blockComparisonRmsPct"]=[100*math.sqrt(sum((x["lateBlockMeans"][i]-x["lateBlockMeans"][i-1])**2 for x in rows)/max(sum(x["lateBlockMeans"][i]**2 for x in rows),1e-20)) for i in [1,2]]
 out["status"]="ACTUAL_SOURCE_PRESSURE_DIAGNOSTIC_PHYSICAL_HOLD"
except (OSError,ValueError,KeyError,AssertionError,ZeroDivisionError) as e:out["status"]="HOLD_INCOMPLETE_OR_INVALID_ACTUAL_PRESSURE_PROXY";out["reason"]=repr(e)
(p/"source-pressure-comparison.json").write_text(json.dumps(out,indent=2,allow_nan=False));print(json.dumps({k:v for k,v in out.items() if k not in ("CTStations","source")},indent=2))
