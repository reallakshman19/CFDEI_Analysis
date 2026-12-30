"""Independent vector-by-vector actual source decimation diagnostic; not physical broadband validation."""
import pathlib,sys,json,numpy as np
p=pathlib.Path(sys.argv[1]);h=json.loads((p/"sampling-history.json").read_text());r=json.loads((p/"sampling.json").read_text())
times=np.array([q["timeS"] for q in h["frames"]]);keys=["faceForcesN","referenceForceN","referenceMomentNm"];fields=["faceVectorRmsDifferencePct","forceVectorRmsDifferencePct","momentVectorRmsDifferencePct"]
expected=[]
for step,row in zip([1,2,4],r["comparisons"]):
 vals={}
 for k,field in zip(keys,fields):
  x=np.array([q[k] for q in h["frames"]]).reshape(len(times),-1)
  fitted=np.stack([np.interp(times,times[::step],c[::step]) for c in x.T],axis=1)
  value=100*np.linalg.norm(fitted-x)/max(np.linalg.norm(x),1e-30)
  assert abs(value-row[field])<1e-8,(value,row[field])
  vals[field]=float(value)
 expected.append({"stride":step,"sampleRateHz":1/(times[step]-times[0]),**vals})
(p/"sampling-independent.json").write_text(json.dumps({"status":"HOLD_SOURCE_BANDWIDTH","comparisons":expected,"scope":"Actual 3 retained sampling cadences from one fixed OpenFOAM source, finest retained field not independent continuous physical reference."},indent=2));print(expected)
