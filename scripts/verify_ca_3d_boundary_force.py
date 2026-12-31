"""Independent signed control-volume momentum check: actual v2512 closed wall plus
inlet/outlet traction sum vs face flux U and transient fluid momentum derivative.
Transient candidate is not statistically stationary turbulence or structural transfer."""
import csv,json,math,pathlib,re,sys
root=pathlib.Path(sys.argv[1])
def vector(v):return [float(x) for x in v.split()]
def force_rows(case,name):
 p=list((case/"postProcessing"/name).glob("*/force.dat"));assert len(p)==1,(case,name,p)
 raw=p[0].read_text();assert any(l.lstrip("# ").split()==["Time","total_x","total_y","total_z","pressure_x","pressure_y","pressure_z","viscous_x","viscous_y","viscous_z"] for l in raw.splitlines() if l.startswith("#"))
 rows=[]
 for line in raw.splitlines():
  if not line.strip() or line.startswith("#"):continue
  x=vector(line);assert len(x)==10 and all(map(math.isfinite,x)),line
  assert all(abs(x[j+1]-x[j+4]-x[j+7])<=1e-10+1e-8*abs(x[j+1]) for j in range(3))
  rows.append((x[0],x[1:4]))
 return rows
def patch_vals(path,patch,n,dim):
 s=path.read_text().split("boundaryField",1)[1]
 m=re.search(r"\b"+re.escape(patch)+r"\s*\{([^}]+)\}",s,re.S);assert m,patch
 b=m.group(1)
 if dim==3 and re.search(r"\btype\s+noSlip\s*;",b):return [[0.,0.,0.]]*n
 # Match value keyword, not inletValue.
 q=re.search(r"\bvalue\s+uniform\s+([^;]+);",b)
 if q:
  v=vector(q.group(1).strip("()"));assert len(v)==dim
  return [v]*n
 q=re.search(r"\bvalue\s+nonuniform List<(?:scalar|vector)>\s+(\d+)\s*\((.*?)\)\s*;",b,re.S);assert q,b[:300]
 assert int(q.group(1))==n
 vals=[vector(x) for x in re.findall(r"\(([^()]*)\)",q.group(2))] if dim==3 else [[float(x)] for x in q.group(2).split()]
 assert len(vals)==n and all(len(x)==dim for x in vals)
 return vals
def momentum_rows(case):
 p=list((case/"postProcessing"/"fluidMomentumIntegral").glob("*/*.dat"));assert len(p)==1,p
 out=[]
 for l in p[0].read_text().splitlines():
  if not l.strip() or l.startswith("#"):continue
  a=vector(l.replace("("," ").replace(")"," "));assert len(a)==4,l;out.append((a[0],a[1:4]))
 return out
ledger=[]
for case in sorted([*root.glob("bodyfit_elbow_*"),*root.glob("transient_bodyfit_*")]):
 if not (case/"physicalBoundaryForceSource.json").exists():continue
 spec=json.loads((case/"case-input.json").read_text());meta=json.loads((case/"physicalBoundaryForceSource.json").read_text());rho=spec["fluidDensityKgM3"];patches=meta["patches"]
 rec={"case":case.name,"status":"HOLD"}
 try:
  assert (case/"qualification-status.txt").read_text().strip()=="FLOW_EXECUTED"
  allforce=[force_rows(case,k) for k in ("physicalInletForce","physicalOutletForce","physicalWallForce")]
  tr=spec["solver"]=="pimpleFoam";time=allforce[0][-1][0];assert all(r[-1][0]==time for r in allforce)
  times=[p for p in case.iterdir() if p.is_dir() and re.fullmatch(r"[0-9]+(?:\.[0-9]+)?",p.name)];last=max(times,key=lambda p:float(p.name))
  assert abs(float(last.name)-time)<1e-8,(case,time,last)
  b=(case/"constant/polyMesh/boundary").read_text();flux=[0.,0.,0.];mass=0.;mag=0.
  for patch in patches.values():
   m=re.search(r"\b"+re.escape(patch)+r"\s*\{[^}]*nFaces\s+(\d+)",b,re.S);assert m,patch
   n=int(m.group(1));ph=patch_vals(last/"phi",patch,n,1);u=patch_vals(last/"U",patch,n,3)
   mass+=sum(v[0] for v in ph);mag+=sum(abs(v[0]) for v in ph)
   for i in range(n):
    for k in range(3):flux[k]+=rho*ph[i][0]*u[i][k]
  deriv=[0.,0.,0.]
  if tr:
   m=momentum_rows(case);assert m[-1][0]==time;dt=m[-1][0]-m[-2][0];assert abs(dt-spec["forceTimeStepS"])<1e-9
   deriv=[rho*(a-b)/dt for a,b in zip(m[-1][1],m[-2][1])]
   rows=allforce[-1];assert len(rows)==spec["maxIterations"]
   with (case/"wall_force_history_N.csv").open("w") as f:
    w=csv.writer(f)
    for i,(ti,v) in enumerate(rows):
     assert abs(ti-(i+1)*dt)<1e-8
     w.writerow([ti,*v])
  sums=[sum(r[-1][1][k] for r in allforce) for k in range(3)];balance=[sums[k]+flux[k]+deriv[k] for k in range(3)]
  error=100*math.hypot(*balance)/max(1e-10,math.hypot(*flux),math.hypot(*deriv),math.hypot(*sums));merr=100*abs(mass)/max(mag,1e-20)
  rec.update(status="WITHIN_CONTROL_VOLUME" if error<=5 and merr<=1 else "HOLD_MOMENTUM_DIFFERENCE",time=time,wallForceN=allforce[-1][-1][1],inletForceN=allforce[0][-1][1],outletForceN=allforce[1][-1][1],
   momentumFluxN=flux,fluidMomentumRateN=deriv,residualN=balance,momentumErrorPct=error,massImbalancePct=merr,scope="SI wall/port force source only; transient RANS/laminar not statistically stationary qualified turbulence")
 except Exception as e:rec["reason"]=repr(e)
 ledger.append(rec);print(json.dumps(rec))
(root/"3d-boundary-force-comparison.json").write_text(json.dumps(ledger,indent=2))
assert len(ledger)==6,"Missing source force cases"
