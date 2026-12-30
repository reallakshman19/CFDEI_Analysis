"""Bounded 81D comparison, NOT an equivalent camera measurement or force oracle."""
import bisect,json,math,pathlib,re,sys
from verify_ca_g_slug import fronts,pair,series,avg
THRESHOLDS=(.8,.85,.9)
def interp(rows,t,ts):
 i=bisect.bisect_left(ts,t)
 if i<len(rows) and abs(ts[i]-t)<1e-10:return rows[i][1]
 if i==0 or i==len(rows):raise ValueError("No bracket for source-window sample")
 a,x=rows[i-1];b,y=rows[i];return x+(y-x)*(t-a)/(b-a)
def down_after(trace,t,threshold,next_t):
 for (a,x),(b,y) in zip(trace,trace[1:]):
  if b<=t:continue
  if a>=next_t:break
  if x>=threshold and y<threshold:
   q=a+(b-a)*(threshold-x)/(y-x)
   if t<q<next_t:return q
 return None
def diagnostic(traces,stations,start,end,gap):
 um=2.954; idx=stations.index(5.994);dx=stations[idx+1]-stations[idx];stop=end-dx/um
 duration=stop-start;out={}
 if duration<30:raise ValueError("Less than 30 seconds after startup and transport-tail censoring")
 for level in THRESHOLDS:
  upstream=fronts(traces[idx],start,level,.5);downstream=fronts(traces[idx+1],start,level,.5)
  accepted=pair([t for t in upstream if t<=stop],downstream,dx,um,2*gap)
  for event in accepted:
   t=event["sourceTimeS"];stopnext=min((n for n in upstream if n>t),default=stop)
   rear=down_after(traces[idx],t,level,stopnext)
   event["bodyResidenceS"]=None if rear is None else rear-t
   event["lengthProxyM"]=None if rear is None else (rear-t)*event["speedMs"]
  lengths=[x["lengthProxyM"] for x in accepted if x["lengthProxyM"] is not None]
  v=[x["speedMs"] for x in accepted];frequency=len(accepted)/duration
  mean=lambda a:sum(a)/len(a) if a else None
  length=mean(lengths)
  halves=[sum(start+k*duration/2<=e["sourceTimeS"]<start+(k+1)*duration/2 for e in accepted)/(duration/2) for k in range(2)]
  out[str(level)]={"rawCrossings":sum(t<=stop for t in upstream),"speedQualifiedEvents":len(accepted),"frequencyHz":frequency,
    "signedFrequencyDeltaPct":100*(frequency/.671841-1),"meanFrontSpeedMs":mean(v),
    "speedSourceStationUnspecifiedMs":3.94,"meanTransitLengthProxyOverD":None if length is None else length/.074,
    "lengthProxyDeltaPct":None if length is None else 100*(length/(.074*6.459)-1),
    "lengthProxyNotCameraEquivalent":True,"halfwindowsHz":halves,"matchedEvents":accepted}
 return duration,out
def analyse(root):
 ref=json.loads((root/"slugGenerationReference.json").read_text());g=ref["geometry"];layout=ref["virtualProbeLayout"];T=g["durationS"]
 if g.get("sourceCase")!="MOHMMED_81D_MIDDLE" or not ref["sourceMatchedReportedInputs"] or ref["sourceMatchedPrimitiveInputs"]:raise ValueError("Invalid geometry/report provenance")
 if ref["initialization"]!="FLAT_LAYER_NO_PLUG" or g["perturbationMs"]!=0:raise ValueError("Not an unseeded natural-generation case")
 if (root/"qualification-status.txt").read_text().strip()!="FLOW_EXECUTED" or "Mesh OK" not in (root/"log.checkMesh").read_text() or not re.search(r"(?m)^End\s*$",(root/"log.interFoam").read_text()):raise ValueError("Incomplete actual FVM")
 stations=layout["stationsM"];n=layout["pointsPerStation"];points=layout["points"];start=layout["commonObservationStartS"];hz=layout["comparisonSampleHz"]
 files=list(root.glob("postProcessing/virtualChord/*/alpha.water"))
 if len(files)!=1:raise ValueError("Missing or discontinuous probe files")
 headers={};rows=[]
 for line in files[0].read_text().splitlines():
  m=re.match(r"#\s*Probe\s+(\d+)\s+\(([^)]+)\)",line)
  if m:headers[int(m[1])]=list(map(float,m[2].split()))
  elif line and not line.lstrip().startswith("#"):
   a=list(map(float,line.split()))
   if len(a)!=1+len(points) or not all(math.isfinite(x) for x in a) or any(x< -1e-5 or x>1+1e-5 for x in a[1:]) or (rows and a[0]<=rows[-1][0]):raise ValueError("Invalid chord sample")
   rows.append((a[0],[sum(a[i:i+n])/n for i in range(1,len(a),n)]))
 if len(headers)!=len(points) or any(max(abs(a-b) for a,b in zip(headers[i],xyz))>1e-6 for i,xyz in enumerate(points)):raise ValueError("Wrong probe locations")
 if len(rows)<3 or abs(rows[-1][0]-T)>1e-7:raise ValueError("Incomplete time history")
 gap=max(b[0]-a[0] for a,b in zip(rows,rows[1:]))
 if gap>g["maxDtS"]*1.0001:raise ValueError("Raw sample gap too large")
 tgrid=[k/hz for k in range(math.ceil(start*hz),math.floor(T*hz)+1)]
 ts=[r[0] for r in rows];traces=[]
 for i in range(len(stations)):
  s=[(t,a[i]) for t,a in rows];traces.append([(t,interp(s,t,ts)) for t in tgrid])
 duration,results=diagnostic(traces,stations,start,T,max(gap,1/hz))
 fs={a:series(root,a+"Flux","surfaceFieldValue") for a in ("inletAir","inletWater","outlet")}
 if any(abs(s[-1][0]-T)>1e-7 for s in fs.values()):raise ValueError("Incomplete flow histories")
 area=math.pi*.074**2/4;gas=-avg(fs["inletAir"],start);liq=-avg(fs["inletWater"],start);out=avg(fs["outlet"],start)
 flux={"gasActualM3s":gas,"liquidActualM3s":liq,"gasErrorPct":100*(gas/(area*2.094)-1),"liquidErrorPct":100*(liq/(area*.86)-1),"volumeFluxResidualPct":100*abs(out-liq-gas)/(liq+gas)}
 return {"status":"ACTUAL_MOHMMED_81D_DIAGNOSTIC_PHYSICAL_HOLD","numericalCompletion":True,"model":g,"source":ref["source"],"observationSeconds":duration,"rawSamples":len(rows),"maxRawGapS":gap,
  "resampled500HzCount":len(tgrid),"thresholdSensitivity":results,"oneEventResolutionPct":100/duration/.671841,"flux":flux,"limitations":"Nominal fluid properties, simplified separated inlet, chord/time-residence length proxy not source camera segmentation. Speed source station unspecified. No physical force/fatigue qualification."}
def selftest():
 stations=[5.846,5.994,6.142];ts=[i*.002 for i in range(21051)]
 # Independent analytic 0.5 Hz rectangular pulses with known 4 m/s lag and 0.12 s body transit.
 def sig(x):
  lag=(x-5.994)/4
  return [(t,1. if .25 <= (t-lag)%2 < .37 else .3) for t in ts]
 d,o=diagnostic([sig(x) for x in stations],stations,10,40.1,.002)
 assert d>=30 and 0.48<o["0.85"]["frequencyHz"]<.52
 assert abs(o["0.85"]["meanFrontSpeedMs"]-4)<.25
 assert abs(o["0.85"]["meanTransitLengthProxyOverD"]-0.48/.074)<.6
 d,z=diagnostic([[(t,.5) for t in ts] for _ in stations],stations,10,40.1,.002)
 assert z["0.85"]["meanTransitLengthProxyOverD"] is None and z["0.85"]["speedQualifiedEvents"]==0
 print("frequency, sign, matched transport and missing-event falsifiers PASS")
if __name__=="__main__":
 if sys.argv[1]=="--self-test":selftest();sys.exit(0)
 root=pathlib.Path(sys.argv[1])
 try:r=analyse(root)
 except (ValueError,OSError,AssertionError,KeyError,ZeroDivisionError) as e:r={"status":"HOLD_INCOMPLETE_OR_INVALID_ACTUAL_H02","numericalCompletion":False,"reason":repr(e)}
 (root/"h02-comparison.json").write_text(json.dumps(r,indent=2,allow_nan=False))
 print(json.dumps(r,indent=2))
 if not r["numericalCompletion"]:sys.exit(1)
