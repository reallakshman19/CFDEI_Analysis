"""Actual line-probe surrogate distinct from slab holdup; no claim of calibrated twin wire."""
import json,pathlib,sys,re,math,bisect
from verify_ca_g_slug import fronts,pair
def surrogate(samples):
 if not samples or not all(math.isfinite(v) and -1e-5<=v<=1.00001 for v in samples):raise ValueError("Invalid or out-of-domain virtual chord sample")
 return sum(samples)/len(samples)
def interp(series,t,times=None):
 if times is None:times=[r[0] for r in series]
 i=bisect.bisect_left(times,t)
 if i<len(series) and abs(times[i]-t)<1e-10:return series[i][1]
 if i==0 or i==len(series):raise ValueError("No time bracket")
 a,x=series[i-1];b,y=series[i];return x+(y-x)*(t-a)/(b-a)
def analyse(root):
 ref=json.loads((root/"slugGenerationReference.json").read_text());l=ref["virtualProbeLayout"];g=ref["geometry"];T=g["durationS"];start=l["commonObservationStartS"];dt=1/l["comparisonSampleHz"];N=l["pointsPerStation"]
 assert (root/"qualification-status.txt").read_text().strip()=="FLOW_EXECUTED" and re.search(r"(?m)^End\s*$",(root/"log.interFoam").read_text())
 assert "Mesh OK" in (root/"log.checkMesh").read_text()
 f=list(root.glob("postProcessing/virtualChord/*/alpha.water"));assert len(f)==1
 hdr={};rows=[]
 for line in f[0].read_text().splitlines():
  m=re.match(r"#\s*Probe\s+(\d+)\s+\(([^)]+)\)",line)
  if m:hdr[int(m[1])]=[float(v) for v in m[2].split()]
  elif line and not line.lstrip().startswith("#"):
   vals=[float(v) for v in line.split()];assert len(vals)==1+len(l["points"]);assert math.isfinite(vals[0]) and (not rows or vals[0]>rows[-1][0])
   rows.append((vals[0],[surrogate(vals[i:i+N]) for i in range(1,len(vals),N)]))
 assert len(hdr)==len(l["points"]) and all(max(abs(a-b) for a,b in zip(hdr[i],xyz))<=1e-6 for i,xyz in enumerate(l["points"]))
 assert len(rows)>2 and abs(rows[-1][0]-T)<1e-7
 actualGap=max(b[0]-a[0] for a,b in zip(rows,rows[1:]));assert actualGap<=g["maxDtS"]*1.0001
 tgrid=[k*dt for k in range(math.ceil(start/dt),math.floor(T/dt)+1) if k*dt>=rows[0][0] and k*dt<=rows[-1][0]+1e-10]
 # Resample explicitly at the published 500 Hz; no 500Hz claim for original adaptive samples.
 # A chord mean equals h/D only for a sharp stratified flat interface; bubbles/droplets differ.
 traces=[]
 for i in range(len(l["stationsM"])):
  s=[(t,x[i]) for t,x in rows];tt=[t for t,v in s];traces.append([(t,interp(s,t,tt)) for t in tgrid])
 um=g["superficialLiquidMs"]+g["superficialGasMs"];out=[]
 for i,x in enumerate(l["stationsM"]):
  s=traces[i];counts={};r={"stationM":x,"chordMean":sum(v for _,v in s)/len(s),"chordPeak":max(v for _,v in s)}
  for threshold in l["thresholds"]:
   a=fronts(s,start,threshold,.5);v={"crossings":len(a),"frequencyHz":len(a)/(T-start),"matchedFastFrontEvents":None}
   if i+1<len(traces):
    dx=l["stationsM"][i+1]-x;end=T-dx/um;b=fronts(traces[i+1],start,threshold,.5);m=pair([t for t in a if t<=end],b,dx,um,2*max(dt,actualGap));v.update({"matchedFastFrontEvents":len(m),"matchedFrequencyHz":len(m)/max(end-start,1e-9),"events":m})
   counts[str(threshold)]=v
  r["thresholdSensitivity"]=counts;out.append(r)
 return {"status":"ACTUAL_VIRTUAL_CHORD_DIAGNOSTIC_PHYSICAL_HOLD","numericalCompletion":True,"geometry":g,"samplesAt500Hz":len(tgrid),"actualMaximumSampleGapS":actualGap,"commonObservationStartS":start,"endS":T,"stations":out,"limitations":"Not calibrated twin-wire impedance; no equivalent 37m/300s inlet plate or bend-force measurement. Candidate counts alone are not qualified slug frequency."}
if __name__=="__main__":
 if sys.argv[1]=="--self-test":
  assert surrogate([1]*16+[0]*16)==.5
  assert surrogate([1]*26+[0]*6)==.8125
  try:surrogate([0,1e300]);raise AssertionError("must reject out-of-domain")
  except ValueError:pass
  assert interp([(0,0),(1,1)],.5)==.5
  print("surrogate flat-layer, height, out-of-domain and resample falsifiers passed")
 else:
  root=pathlib.Path(sys.argv[1])
  try:r=analyse(root)
  except (OSError,ValueError,AssertionError,KeyError,ZeroDivisionError) as e:r={"status":"HOLD_INVALID_OR_MISSING_ACTUAL_CHORD","numericalCompletion":False,"reason":repr(e)}
  (root/"slug-chord-comparison.json").write_text(json.dumps(r,indent=2,allow_nan=False));print(json.dumps(r,indent=2))
