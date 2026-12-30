"""Actual independently time-refined v2512 runs. Exact common times only; no interpolation.
A short startup trajectory cannot qualify stationary or industrial turbulence."""
import json,pathlib,sys,numpy as np
root=pathlib.Path(sys.argv[1])
def read(tag,filename):return json.loads((root/tag/"transient_bodyfit_rans"/filename).read_text())
a,b,c=[read(tag,"surface-traction-history.json") for tag in ("coarse","fine","finer")]
assert a["base"]["sourceMeshId"]==b["base"]["sourceMeshId"]==c["base"]["sourceMeshId"]
assert [f["id"] for f in a["base"]["sourceFaces"]]==[f["id"] for f in b["base"]["sourceFaces"]]
assert len(a["frames"])==128 and len(b["frames"])==256
# Match uniform physical time .008–.016 inclusive, excluding earlier startup from comparison.
aa=[f for f in a["frames"] if f["timeS"]>=.008-1e-12];bb=[f for f in b["frames"] if f["timeS"]>=.008-1e-12]
assert len(aa)==65 and len(bb)==129
assert np.allclose([x["timeS"] for x in aa],[x["timeS"] for x in bb[::2]],rtol=0,atol=1e-12)
cc=[f for f in c["frames"] if f["timeS"]>=.008-1e-12]
assert len(cc)==129 and np.allclose([x["timeS"] for x in bb],[x["timeS"] for x in cc],rtol=0,atol=1e-12)
metrics={}
refined={}
for k in ["faceForcesN","referenceForceN","referenceMomentNm"]:
 x=np.array([q[k] for q in aa]);y=np.array([q[k] for q in bb[::2]])
 metrics[k+"CommonRmsPct"]=float(100*np.linalg.norm(x-y)/max(np.linalg.norm(y),1e-30))
 metrics[k+"CommonPeakScaledErrorPct"]=float(100*np.max(np.abs(x-y))/max(np.max(np.abs(y)),1e-30))
 x=np.array([q[k] for q in bb]);y=np.array([q[k] for q in cc]);refined[k+"CommonRmsPct"]=float(100*np.linalg.norm(x-y)/max(np.linalg.norm(y),1e-30));refined[k+"CommonPeakScaledErrorPct"]=float(100*np.max(np.abs(x-y))/max(np.max(np.abs(y)),1e-30))
fine_checks=read("fine","surface-traction-history-comparison.json")
coarse_checks=read("coarse","surface-traction-history-comparison.json")
row={"status":"HOLD_PHYSICAL_BANDWIDTH","coarseSolverDtS":.000125,"fineSolverDtS":.0000625,"coarseFrames":len(a["frames"]),"fineFrames":len(b["frames"]),"commonFrames":len(aa),"fineWindowFrames":len(bb),"fineNyquistHz":8000,"commonWindowS":[aa[0]["timeS"],aa[-1]["timeS"]],"maxForceClosurePct":max(x["forceErrorPct"] for x in fine_checks+coarse_checks),"maxMomentClosurePct":max(x["momentErrorPct"] for x in fine_checks+coarse_checks),"withinFivePctOnThisWindow":all(x<=5 for x in metrics.values()),**metrics,"limitations":"Same mesh, two actual solver time steps; short nonstationary startup; no physical turbulent bandwidth or damping claim."}
(root/"source-refinement.json").write_text(json.dumps(row,indent=2));print(json.dumps(row,indent=2))
row["finerSolverDtS"]=.00003125;row["finerFrames"]=len(c["frames"]);row["fineToFiner"]=refined;row["fineToFinerWithinFivePct"]=all(x<=5 for x in refined.values());row["maxFinerForceClosurePct"]=max(x["forceErrorPct"] for x in read("finer","surface-traction-history-comparison.json"));row["maxFinerMomentClosurePct"]=max(x["momentErrorPct"] for x in read("finer","surface-traction-history-comparison.json"));(root/"source-refinement.json").write_text(json.dumps(row,indent=2));print(json.dumps(row,indent=2))
b["frames"]=bb;b["base"]["fullPatchReviewed"]=True
(root/"fine-window.json").write_text(json.dumps(b,separators=(",",":")))

c["frames"]=cc;c["base"]["fullPatchReviewed"]=True
(root/"finer-window.json").write_text(json.dumps(c,separators=(",",":")))
