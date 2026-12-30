"""Reconcile four actual bounded WASP-inspired VOF histories.
A zero or ambiguous fast-front count is not validation of physical slug frequency.
Missing, timed-out or invalid runs remain explicit holds."""
import json,math,pathlib,sys
root=pathlib.Path(sys.argv[1])
tags=("coarse","fine","fine_time","fine_seed")
rows={};missing=[]
for tag in tags:
 files=list((root/f"ca-g-slug-{tag}").rglob("slug-comparison.json"))
 if len(files)!=1:
  missing.append({"tag":tag,"reason":"MISSING_OR_AMBIGUOUS_SOLVER_RECEIPT","files":len(files)})
  continue
 row=json.loads(files[0].read_text());rows[tag]=row
 if not row.get("numericalCompletion"):
  missing.append({"tag":tag,"reason":row.get("reason","HOLD_SOLVER_OR_DATA")})
 print(tag,row.get("status"),row.get("reason",""))
def compare(a,b,label):
 if not all(rows.get(tag,{}).get("numericalCompletion") for tag in [a,b]):
  return {"scope":label,"status":"HOLD_MISSING_ACTUAL_COMPARISON"}
 x,y=rows[a],rows[b]
 common={q["stationM"]:q for q in x["stationResults"]}
 comparisons=[]
 for q in y["stationResults"]:
  p=common.get(q["stationM"])
  if p is None:continue
  c1,c2=p["qualifiedFastFrontEvents"],q["qualifiedFastFrontEvents"]
  f1,f2=p["fastFrontFrequencyHz"],q["fastFrontFrequencyHz"]
  comparisons.append({"stationM":q["stationM"],"weightedHoldupDelta":q["weightedMeanHoldup"]-p["weightedMeanHoldup"],
   "fastFrontCounts":[c1,c2],"fastFrontFrequencyHz":[f1,f2],
   "differenceHz":f2-f1 if c1 and c2 and f1 is not None and f2 is not None else None,
   "frequencyStatus":"DIAGNOSTIC_SHORT_WINDOW_ONLY" if c1 and c2 else "HOLD_NO_MATCHED_FAST_FRONT_RATE"})
 if not comparisons:raise ValueError("No common station identity")
 den=sum(common[q["stationM"]]["weightedMeanHoldup"]**2 for q in comparisons)
 rms=100*math.sqrt(sum(q["weightedHoldupDelta"]**2 for q in comparisons)/max(den,1e-20))
 return {"scope":label,"status":"HOLD_FULL_LENGTH_DURATION_AND_SENSOR_EQUIVALENCE","weightedHoldupRmsPct":rms,"stations":comparisons}
result={"status":"HOLD_ACTUAL_RUNS_MISSING" if missing else "ACTUAL_MATRIX_COMPLETE_PHYSICAL_QUALIFICATION_HOLD",
 "missingOrIncomplete":missing,"runs":{t:{"status":r.get("status"),"numericalCompletion":r.get("numericalCompletion",False),
 "observationSeconds":r.get("observationEndS",0)-r.get("observationStartS",0),"oneEventFrequencyResolutionHz":1/(r["observationEndS"]-r["observationStartS"]) if r.get("numericalCompletion") else None,
 "inletFlow":r.get("inletFlow"),"totalVolumetricFluxResidualPct":r.get("totalVolumetricFluxResidualPct"),"stations":r.get("stationResults")} for t,r in rows.items()},
 "comparisons":[compare("coarse","fine","mesh refinement (same declared max dt)"),compare("fine","fine_time","same mesh timestep"),compare("fine","fine_seed","same mesh/time inlet perturbation")],
 "limitations":"8 m, short observation, simplified separated inlet, slab not identical sensor. Report event counts, not inferred measured signed force; a physically matched 37 m/300 s study is not claimed."}
(root/"slug-matrix-summary.json").write_text(json.dumps(result,indent=2))
print(result["status"])
if missing:sys.exit(1)
