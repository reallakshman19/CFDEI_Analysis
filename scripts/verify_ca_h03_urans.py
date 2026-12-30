"""Actual transient liquid hydraulics: numerical stationarity and separate physical HOLD."""
import json,math,pathlib,re,statistics,sys

def load(root,name,file,cols):
 files=list((root/"postProcessing"/name).glob("*/"+file))
 if len(files)!=1:raise ValueError((name,files))
 rows=[]
 for l in files[0].read_text().splitlines():
  if not l.strip() or l.lstrip().startswith("#"):continue
  x=tuple(map(float,l.replace("("," ").replace(")"," ").split()))
  if len(x)!=cols+1 or not all(math.isfinite(v) for v in x) or (rows and x[0]<=rows[-1][0]):raise ValueError(name+" invalid series")
  rows.append(x)
 if len(rows)<30:raise ValueError(name+" too few rows")
 return {round(x[0],9):x[1:] for x in rows}

def analyse(p):
 r=json.loads((p/"uransControl.json").read_text())
 mesh=(p/"log.checkMesh").read_text();log=(p/"log.pimpleFoam").read_text()
 if "Mesh OK" not in mesh or (p/"transient-status.txt").read_text().strip()!="EXECUTED" or not re.search(r"(?m)^End\s*$",log):raise ValueError("Missing actual End or checked mesh")
 cells=int(re.search(r"(?m)^\s*cells:\s+(\d+)\s*$",mesh)[1]);assert cells==r["cells"]
 names=("P1","P2","Throat","InletFlux","OutletFlux")
 fields=[load(p,n,"surfaceFieldValue.dat",1) for n in names]
 taps=load(p,"wallTaps","p",2);throatwall=load(p,"throatWall","p",7)
 ys=load(p,"zoneWall","yPlus",6);ws=load(p,"zoneWall","wallShearStress",18)
 times=sorted(set.intersection(*(set(a) for a in fields+[taps,throatwall,ys,ws])))
 if len(times)<250 or abs(times[-1]-.6)>1e-7:raise ValueError("Incomplete synchronized full duration")
 p1,p2,throat,qin,qout=fields;blocks=[]
 for a,b in r["postStartupWindowsS"]:
  tt=[t for t in times if a<t<=b];assert len(tt)>=48
  data=[]
  for t in tt:
   q=-qin[t][0];u=4*q/(math.pi*(.05/3)**2);d=.5*u*u
   data.append(((p1[t][0]-p2[t][0])/d,(taps[t][0]-taps[t][1])/d,100*(q/r["Qm3s"]-1),100*(qout[t][0]/q-1),(throat[t][0]-p2[t][0])*r["rhoKgM3"],(min(throatwall[t])-p2[t][0])*r["rhoKgM3"]))
  blocks.append({"windowS":[a,b],"KplaneMean":statistics.mean(x[0] for x in data),"KplaneStd":statistics.pstdev(x[0] for x in data),"KwallMean":statistics.mean(x[1] for x in data),"maxQErrorPct":max(abs(x[2]) for x in data),"maxFluxResidualPct":max(abs(x[3]) for x in data),"throatPminusP2PaMean":statistics.mean(x[4] for x in data),"throatWallMinMinusP2PaMean":statistics.mean(x[5] for x in data),
   "zoneYPlusMean":[statistics.mean(ys[t][i] for t in tt) for i in range(6)],"zoneWallShearMagnitudePaMean":[r["rhoKgM3"]*statistics.mean(math.sqrt(sum(x*x for x in ws[t][3*i:3*i+3])) for t in tt) for i in range(6)]})
 changes=[100*abs(a["KplaneMean"]-b["KplaneMean"])/max(abs(b["KplaneMean"]),1e-12) for a,b in zip(blocks,blocks[1:])]
 co=[float(x) for x in re.findall(r"Courant Number mean:\s*[-+\d.eE]+\s+max:\s*([-+\d.eE]+)",log)];assert co
 residual={}
 for a in ("p","Ux","Uy","Uz","k","omega"):
  values=[float(x) for x in re.findall(r"Solving for "+a+r", Initial residual = [-+\d.eE]+, Final residual = ([-+\d.eE]+)",log)]
  if values:residual[a]=max(values[-20:])
 return {**r,"status":"ACTUAL_URANS_DIAGNOSTIC_PHYSICAL_HOLD","numericalCompletion":True,"actualCells":cells,"sampleCount":len(times),"blocks":blocks,"KblockChangesPct":changes,
  "stationarityGate":max(changes)<=2,"fluxGate":all(max(x["maxQErrorPct"],x["maxFluxResidualPct"])<=.5 for x in blocks),"maxCourant":max(co),"CourantGate":max(co)<=.8,
  "last20FinalResidualMaximum":residual,"linearResidualGate":all(a in residual and residual[a]<=(1e-7 if a=="p" else 1e-6) for a in ("p","Ux","Uy","Uz","k","omega")),
  "limitations":"Physical liquid-only K source unavailable, recovery expansion omitted. Steady iteration units separate from physical URANS; no phase-change calibration."}
if __name__=="__main__":
 p=pathlib.Path(sys.argv[1])
 try:r=analyse(p)
 except (ValueError,AssertionError,KeyError,OSError,ZeroDivisionError,IndexError) as e:r={"status":"HOLD_INVALID_OR_INCOMPLETE_ACTUAL_URANS","reason":repr(e),"numericalCompletion":False}
 (p/"h03-urans-result.json").write_text(json.dumps(r,indent=2,allow_nan=False));print(json.dumps(r,indent=2))
 if not r["numericalCompletion"]:sys.exit(1)
