"""Read actual steady histories, report grid sensitivity only; not physical validation."""
import json,math,pathlib,re,sys,statistics
p=pathlib.Path(sys.argv[1]);r=json.loads((p/"hydraulicControl.json").read_text());out={**r,"status":"HOLD_UNVERIFIED"}
try:
 log=(p/"log.simpleFoam").read_text();mesh=(p/"log.checkMesh").read_text()
 assert "Mesh OK" in mesh and re.search(r"(?m)^End\s*$",log)
 actual=int(re.search(r"(?m)^\s*cells:\s+(\d+)\s*$",mesh)[1]);assert actual==r["cells"]
 def series(name,fields=1):
  files=list((p/"postProcessing"/name).glob("*/*"))
  if name in ("wallTaps","throatWall"):files=[f for f in files if f.name=="p"]
  else:files=[f for f in files if f.suffix==".dat"]
  assert len(files)==1,(name,files)
  rows=[tuple(map(float,s.split())) for s in files[0].read_text().splitlines() if s.strip() and not s.startswith("#")]
  assert all(len(x)==fields+1 and all(math.isfinite(v) for v in x) for x in rows) and len(rows)>=15
  return dict((int(x[0]),x[1:]) for x in rows)
 P1,P2,throat,qin,qout=[series(n) for n in ("P1","P2","Throat","InletFlux","OutletFlux")]
 taps=series("wallTaps",2) if r["P2Interior"] else None
 it=sorted(set.intersection(*(set(a) for a in (P1,P2,throat,qin,qout))))
 assert it[-1]==r.get("iterations",1200) and len(it)>=15
 def report(window):
  rows=[]
  for j in window:
   q=-qin[j][0];u=4*q/(math.pi*(.05/3)**2);k=(P1[j][0]-P2[j][0])/(.5*u*u)
   w=(taps[j][0]-taps[j][1])/(.5*u*u) if taps else None
   rows.append((k,w,100*(q/r["Qm3s"]-1),100*(qout[j][0]/q-1),(throat[j][0]-P2[j][0])*r["rhoKgM3"]))
  return {"endIteration":window[-1],"Kplane":statistics.mean(a[0] for a in rows),"Kwall":statistics.mean(a[1] for a in rows) if taps else None,"maxFlowErrorPct":max(abs(a[2]) for a in rows),"maxFluxResidualPct":max(abs(a[3]) for a in rows),"throatMinusP2Pa":statistics.mean(a[4] for a in rows)}
 blocks=[report(it[i:i+5]) for i in (-15,-10)] + [report(it[-5:])]
 changes=[100*abs(a["Kplane"]-b["Kplane"])/max(abs(b["Kplane"]),1e-12) for a,b in zip(blocks,blocks[1:])]
 res={}
 for name in ("p","Ux","Uy","Uz","k","omega"):
  rr=[float(v) for v in re.findall(r"Solving for "+name+r", Initial residual = ([-+\d.eE]+)",log)]
  if rr:res[name]=max(rr[-20:])
 residualGate=all(name in res and res[name]<=(1e-3 if name=="p" else 1e-4) for name in ("p","Ux","Uy","Uz","k","omega"))
 yfile=next((p/"postProcessing"/"yPlus").glob("*/*.dat"))
 yraw=[v.split() for v in yfile.read_text().splitlines() if v.strip() and not v.startswith("#")]
 last=yraw[-1];assert int(last[0])==it[-1] and last[1]=="walls"
 yplus=dict(zip(("min","max","mean"),map(float,last[2:5])))
 wall=series("throatWall",7);minimum=min(wall[it[-1]])-P2[it[-1]][0]
 out.update(yPlusFinal=yplus,throatWallMinMinusP2Pa=minimum*r["rhoKgM3"],residualLast20Max=res,residualGate=residualGate,actualCells=actual,blocks=blocks,steadyKChangePct=changes,numericalStationarityGate=max(changes)<=1,maxFlowFluxGate=all(max(b["maxFlowErrorPct"],b["maxFluxResidualPct"])<=.5 for b in blocks),status="ACTUAL_HYDRAULIC_DIAGNOSTIC_PHYSICAL_HOLD")
except (AssertionError,IndexError,KeyError,ValueError,OSError,ZeroDivisionError,TypeError) as e:out["reason"]=repr(e)
(p/"hydraulic-control-result.json").write_text(json.dumps(out,indent=2,allow_nan=False));print(json.dumps(out,indent=2))
