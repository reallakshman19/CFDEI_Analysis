"""Score only matching area-integrated CT quantities; no fabricated experimental onset."""
import json, math, pathlib, sys, re
import numpy as np
def liquid_gate(station_max,domain_min_values):
 # Declared numerical control tolerance, not a measured onset criterion.
 if not domain_min_values or not math.isfinite(station_max):return "HOLD_LIQUID_DOMAIN_EVIDENCE_MISSING"
 if not all(math.isfinite(v) and -1e-4<=v<=1.0001 for v in domain_min_values):return "HOLD_INVALID_DOMAIN_PHASE_FRACTION"
 return "WITHIN_NUMERICAL_NONCAVITATING_CONTROL" if max(station_max,1-min(domain_min_values))<=1e-3 else "HOLD_UNEXPECTED_VAPOUR_IN_LIQUID_CONTROL"
if sys.argv[1]=="--self-test":
 assert liquid_gate(0,[1,1])=="WITHIN_NUMERICAL_NONCAVITATING_CONTROL"
 assert liquid_gate(.01,[.99])=="HOLD_UNEXPECTED_VAPOUR_IN_LIQUID_CONTROL"
 assert liquid_gate(0,[.99])=="HOLD_UNEXPECTED_VAPOUR_IN_LIQUID_CONTROL"
 assert liquid_gate(0,[])=="HOLD_LIQUID_DOMAIN_EVIDENCE_MISSING"
 print("four negative-control classifier falsifiers passed")
 raise SystemExit
def analyse(case):
 ref=json.loads((case/"venturiBenchmark.json").read_text())
 log=case/"log.interPhaseChangeFoam"
 log_text=log.read_text() if log.exists() else ""
 alpha_mode=ref.get("alphaAdvection","IMPLICIT_CORRECTED")
 solves=re.findall(r"Solving for alpha\.water, Initial residual = ([^,]+), Final residual = ([^,]+), No Iterations (\d+)",log_text)
 cap=sum(int(n)>=1000 for _,_,n in solves)
 unresolved=sum(not math.isfinite(float(v)) or float(v)>1e-6 for _,v,_ in solves)
 alpha_audit={"method":alpha_mode,"linearSolves":len(solves),"iterationCapHits":cap,"unresolvedResidualsAbove1e6":unresolved,"worstFinalResidual":max((float(v) for _,v,_ in solves if math.isfinite(float(v))),default=None),"actualMulesCorrectionCount":len(re.findall(r"MULES: (?:Correcting|Solving for) alpha\.water",log_text))}
 alpha_audit["status"]=("HOLD_ALPHA_LINEAR_SOLVER_NONCONVERGENCE" if unresolved or cap or not solves else "WITHIN_LINEAR_RESIDUAL_SCREEN") if alpha_mode=="IMPLICIT_CORRECTED" else ("EXPLICIT_MULES_BOUND_CHECK_ONLY" if alpha_audit["actualMulesCorrectionCount"] else "HOLD_EXPLICIT_MULES_EVIDENCE_MISSING")
 domain_min=[float(x) for x in re.findall(r"Min\(alpha\.water\)\s*=\s*([+\-0-9.eE]+)",log_text)]
 domain_max=[float(x) for x in re.findall(r"Max\(alpha\.water\)\s*=\s*([+\-0-9.eE]+)",log_text)]
 times=[float(v) for v in re.findall(r"(?m)^Time = ([+\-0-9.eE]+)\s*$",log_text)]
 row={"case":case.name,"alphaAudit":alpha_audit,"regime":ref["regime"],"method":ref["method"],"sigma":ref["computedSigma"],"cells":ref["mesh"]["cells"],"records":[],"trajectoryCompletion":False,"actualEndS":max(times,default=None),"domainMinimumAlphaWater":min(domain_min,default=None),"domainSamples":len(domain_min),"domainMaximumAlphaWater":max(domain_max,default=None)}
 if not re.search(r"(?m)^End\s*$",log_text) or not times or times[-1]<ref["durationS"]*(1-1e-6):
  return {**row,"status":"HOLD_INCOMPLETE_ACTUAL_SOLVER","reason":"Actual End marker or declared duration missing"}
 mesh=case/"log.checkMesh"
 if not mesh.exists() or "Mesh OK" not in mesh.read_text():
  return {**row,"status":"HOLD_CHECKED_MESH_EVIDENCE_MISSING"}
 records=[]
 for i,x in enumerate(ref["reference"]["xOverL"]):
  files=list((case/"postProcessing"/f"station_{i}").glob("*/*.dat"))
  samples=[]
  areas=[]
  for file in files:
   for line in file.read_text().splitlines():
    if line.startswith("# Area"):
     areas.append(float(line.split(":")[-1]));continue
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
  actual_area=areas[-1]*1e6 if areas else None
  area_error=None if target is None or actual_area is None else 100*(actual_area-ref["reference"]["nominalAreaMm2"][i])/ref["reference"]["nominalAreaMm2"][i]
  integral=None if target is None or actual_area is None else mean*actual_area/ref["reference"]["nominalAreaMm2"][i]
  comparable=integral is not None and abs(area_error)<=5
  records.append({"xOverL":x,"actualAreaMm2":actual_area,"areaErrorPct":area_error,"peakSampledVoid":float(np.max(a[:,1])),"computedAreaMeanVoid":mean,"computedIntegralOverSourceNominal":integral,"measuredAreaIntegralOverNominal":target,"comparisonStatus":"COMPARABLE_NUMERIC_AREA_CONTROL" if comparable else "HOLD_GEOMETRY_OR_NO_MEASURED_TARGET","errorPct":100*(integral-target)/target if comparable else None,"samples":len(chosen),"startS":float(chosen[0,0]),"endS":float(chosen[-1,0])})
 peak=max(x["peakSampledVoid"] for x in records)
 status="HOLD_SHORT_WINDOW_AND_MODEL_EQUIVALENCE" if ref["regime"]!="liquid" else liquid_gate(peak,domain_min)
 if alpha_audit["status"].startswith("HOLD"):status=alpha_audit["status"]
 if not domain_min or not domain_max or not all(math.isfinite(v) for v in domain_min+domain_max) or min(domain_min)<-1e-5 or max(domain_max)>1.00001:status="HOLD_INVALID_DOMAIN_PHASE_BOUND"
 return {**row,"records":records,"status":status,"trajectoryCompletion":True,"maxStationSampledVoid":peak,"maxReferenceAbsErrorPct":max((abs(x["errorPct"]) for x in records if x["errorPct"] is not None and x["actualAreaMm2"] is not None),default=None)}
root=pathlib.Path(sys.argv[1])
expected=("bubbly_coarse","bubbly_coarse_time","bubbly_fine","bubbly_long","reentrant_coarse","reentrant_fine","liquid_control")
rows=[]
for name in expected:
 case=root/name
 try:
  rows.append(analyse(case))
 except (ValueError,RuntimeError,OSError,KeyError,ZeroDivisionError) as e:
  rows.append({"case":name,"status":"HOLD_INCOMPLETE_OR_INVALID_SOURCE_DATA","trajectoryCompletion":False,"records":[],"reason":str(e)})

def change(a_name,b_name):
 a=next((x for x in rows if x["case"]==a_name),None)
 b=next((x for x in rows if x["case"]==b_name),None)
 if not a or not b or not a.get('trajectoryCompletion') or not b.get('trajectoryCompletion'):return None
 x=np.array([v["computedAreaMeanVoid"] for v in a["records"]]);y=np.array([v["computedAreaMeanVoid"] for v in b["records"]])
 return {"rmsPct":float(100*np.linalg.norm(x-y)/max(np.linalg.norm(y),1e-12)),"maxAbsoluteVoidDifference":float(np.max(abs(x-y)))}
comparison={"sameMeshTimeRefinement":change("bubbly_coarse","bubbly_coarse_time"),"sameDtMeshRefinement":change("bubbly_coarse_time","bubbly_fine"),"extendedWindowSensitivity":change("bubbly_coarse","bubbly_long"),"reentrantCombinedSensitivity":change("reentrant_coarse","reentrant_fine")}
(root/"venturi-comparison.json").write_text(json.dumps({"cases":rows,"refinement":comparison,"status":"HOLD_PHYSICAL_QUALIFICATION", "claim":"Source-generated isothermal phase-change control only. No collapse-wave, measured inception or stationary phase-average claim."},indent=2))
print(json.dumps({"cases":[{k:v for k,v in x.items() if k!="records"} for x in rows],"refinement":comparison}))
