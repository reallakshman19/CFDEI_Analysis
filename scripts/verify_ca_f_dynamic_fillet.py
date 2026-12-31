"""Actual independent direct CalculiX C3D10 dynamics with same explicit weld geometry,
consistent face resultant, zero initial state, and matched signed gauge stations.
The sharp toe singular peak is not a design stress."""
import csv,json,math,pathlib,re,subprocess,sys
import numpy as np
root=pathlib.Path(sys.argv[1])
def rows(p,typ=float):
 with p.open() as f:return [[typ(x) for x in r] for r in csv.reader(f)]
def line(row):return ",".join(format(float(v),".12e") if isinstance(v,(float,np.floating)) else str(v) for v in row)
def parse_frd(path,gauges):
 # Read the explicit time on each result dataset, preserve multiple signed snapshots.
 time=None;active=False;columns=[];out={};cur={}
 for l in path.read_text().splitlines():
  if l.startswith("  100CL"):
   q=l.split();time=float(q[2]);continue
  if l.startswith(" -4"):
   active=l.split()[1].startswith("STRE");columns=[];cur={};continue
  if not active:continue
  if l.startswith(" -5"):columns.append(l.split()[1]);continue
  if l.startswith(" -3"):
   active=False;assert time is not None and len(cur)==len(gauges),(time,cur)
   out[time]=[cur[i] for i in gauges];continue
  if l.startswith(" -1"):
   j=int(l[3:13])
   if j in gauges:
    v=[float(x.replace("D","E")) for x in re.findall(r"[-+]?\d+\.\d+[EeDd][-+]\d+",l[13:])]
    cur[j]=v[columns.index("SXX")]
 return out
ledger=[]
for tag in ["2","1","0p5"]:
 p=root/("fillet_h"+tag);coords=np.asarray(rows(p/"coords.csv"));conn=rows(p/"conn.csv",int);tris=rows(p/"top-tri6.csv",int);fix=[r[0]+1 for r in rows(p/"fixed.csv",int)];gs=[int(r[0])+1 for r in rows(p/"gauges.csv")];weights={}
 area=[np.linalg.norm(np.cross(coords[t[1]]-coords[t[0]],coords[t[2]]-coords[t[0]]))/2 for t in tris]
 assert abs(sum(area)-.004*.004)<1e-12
 for t,a in zip(tris,area):
  for j in t[3:]:weights[j+1]=weights.get(j+1,0)+100*a/(3*sum(area))
 assert abs(sum(weights.values())-100)<1e-9
 for sub in [1,2]:
  r=json.loads((p/f"dynamic-native-{sub}.json").read_text());dt=r["dt_s"];loads=r["loads"];case=p/f"dynamic_ccx_{sub}";case.mkdir(exist_ok=True)
  deck=["*HEADING","Synthetic explicit 3D double-fillet T-joint direct dynamic","*NODE"]+[line([i+1,*v]) for i,v in enumerate(coords)]
  deck+=["*ELEMENT,TYPE=C3D10,ELSET=SOLID"]+[line([i+1,*[v+1 for v in t[:8]+[t[9],t[8]]]]) for i,t in enumerate(conn)]
  deck+=["*MATERIAL,NAME=STEEL","*ELASTIC","2E11,0.3","*DENSITY","7850","*SOLID SECTION,ELSET=SOLID,MATERIAL=STEEL","*DAMPING,ALPHA=20,BETA=1E-6","*BOUNDARY"]+[f"{i},1,3" for i in fix]
  deck+=["*AMPLITUDE,NAME=FORCE"]+[line([i*dt,v[0]/100]) for i,v in enumerate(loads)]
  deck+=["*STEP,INC=10000","*DYNAMIC,DIRECT,ALPHA=0",line([dt,(len(loads)-1)*dt]),"*CLOAD,AMPLITUDE=FORCE"]+[line([i,1,v]) for i,v in weights.items()]
  deck+=["*NODE FILE,FREQUENCY=1","U","*EL FILE,FREQUENCY=1","S","*END STEP"]
  (case/"case.inp").write_text("\n".join(deck)+"\n")
  with (case/"ccx.log").open("w") as log:cp=subprocess.run(["ccx","-i","case"],cwd=case,stdout=log,stderr=subprocess.STDOUT,timeout=1200 if tag=="0p5" and sub==2 else 480)
  if cp.returncode!=0 or "*ERROR" in (case/"ccx.log").read_text():raise RuntimeError(f"Independent solid dynamic failed: {tag}/{sub}")
  hist=parse_frd(case/"case.frd",gs);hist[0.]=[0,0]
  matched=[];native=[];ccx=[]
  for q in r["points"]:
   t=q["time_s"];rt=min(hist,key=lambda x:abs(x-t));assert abs(t-rt)<max(1e-9,dt*1e-4),(tag,sub,t,rt)
   a=[v[0] for v in q["signed_gauge_stress_pa"]];b=hist[rt];native.append(a);ccx.append(b);matched.append({"timeS":t,"nativeSignedPa":a,"ccxSignedPa":b})
  a=np.array(native);b=np.array(ccx);err=100*np.linalg.norm(a-b,axis=0)/np.maximum(np.linalg.norm(b,axis=0),1e-30)
  at=2*a[:,0]-a[:,1];bt=2*b[:,0]-b[:,1];toe=float(100*np.linalg.norm(at-bt)/max(np.linalg.norm(bt),1e-30));entry={"mesh":tag,"substeps":sub,"samples":len(matched),"status":"WITHIN_SIGNED_GAUGE_CONTROL" if max(*err,toe)<=5 else "HOLD_DIFFERENCE","gaugeRmsPct":err.tolist(),"toeRmsPct":toe,"maxResidual":max(p["relative_residual"] for p in r["points"]),"nativeMassKg":r["mass_kg"],"histories":matched};ledger.append(entry);print({k:v for k,v in entry.items() if k!="histories"},flush=True);(root/"dynamic-fillet-comparison.json").write_text(json.dumps(ledger,indent=2))
# Time and mesh convergence on exact common physical sample times; no pointwise singular peak.
def toe(entry,key):return np.array([2*r[key][0]-r[key][1] for r in entry["histories"]])
for key in ["nativeSignedPa","ccxSignedPa"]:
 for tag in ["2","1","0p5"]:
  a,b=[r for r in ledger if r["mesh"]==tag];fine=toe(b,key)[::2]
  b[key+"TimeChangePct"]=float(100*np.linalg.norm(toe(a,key)-fine)/max(np.linalg.norm(fine),1e-30))
 a,b=[r for r in ledger if r["mesh"] in ["1","0p5"] and r["substeps"]==2];v=toe(b,key)
 b[key+"MeshChangePct"]=float(100*np.linalg.norm(toe(a,key)-v)/max(np.linalg.norm(v),1e-30))
(root/"dynamic-fillet-comparison.json").write_text(json.dumps(ledger,indent=2))
