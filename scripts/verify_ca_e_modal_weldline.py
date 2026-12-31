"""Independent axial 1D FE modal reference + actual 3D solid transient.
CalculiX direct integration ALPHA=0 (classical Newmark), Rayleigh damping.
Manual https://www.dhondt.de/ccx_2.20.pdf#page=444 and #page=420.
"""
import json,pathlib,sys,subprocess,re,math,numpy as np
p=pathlib.Path(sys.argv[1])/"weldline";c=json.loads((p/"config.json").read_text());r=json.loads((p/"wasm-response.json").read_text())
xs=np.unique(np.array(c["node_coords"]).reshape(-1,3)[:,0]);E=c["youngs_modulus_pa"];rho=c["density_kg_m3"];t=c["thickness_m"];width=.02;A=t*width;n=len(xs)
K=np.zeros((n,n));M=K.copy()
for i,dx in enumerate(np.diff(xs)):
 K[i:i+2,i:i+2]+=E*A/dx*np.array([[1,-1],[-1,1]])
 M[i:i+2,i:i+2]+=rho*A*dx/6*np.array([[2,1],[1,2]])
K=K[2:,2:];M=M[2:,2:]
L=np.linalg.cholesky(M);inv=np.linalg.inv(L);w=np.sqrt(np.linalg.eigvalsh(inv@K@inv.T))
native=json.loads((p/"axial-modal.json").read_text())["modes"]
rows=[]
for j,m in enumerate(native):
 f=w[j]/(2*np.pi);z=c["rayleigh_alpha_per_s"]/(2*w[j])+c["rayleigh_beta_s"]*w[j]/2
 e=100*abs(m["frequency_hz"]-f)/f;z2=c["rayleigh_alpha_per_s"]/(2*m["omega_rad_s"])+c["rayleigh_beta_s"]*m["omega_rad_s"]/2
 rows.append({"mode":j+1,"referenceHz":float(f),"MITC4Hz":m["frequency_hz"],"errorPct":float(e),"referenceRayleigh":float(z),"MITC4Rayleigh":z2,"residual":m["residual_norm"]})
 assert e<5 and abs(z2-z)/z<.05
print("Independent modal",rows)
(p/"modal-comparison.json").write_text(json.dumps(rows,indent=2))
# Exact solid cross section and same x segmentation; consistent 3D C3D8 mesh.
# Each of 2x2 cross-section cells shares lumped face traction weights; total Fx same.
ys=[0,width/2,width];zs=[-t/2,0,t/2];nodes={};nid=lambda i,j,k:1+i*9+j*3+k
for i,x in enumerate(xs):
 for j,y in enumerate(ys):
  for k,z in enumerate(zs):nodes[nid(i,j,k)]=(x,y,z)
elems=[];eid=1
for i in range(n-1):
 for j in range(2):
  for k in range(2):
   elems.append([eid,nid(i,j,k),nid(i+1,j,k),nid(i+1,j+1,k),nid(i,j+1,k),nid(i,j,k+1),nid(i+1,j,k+1),nid(i+1,j+1,k+1),nid(i,j+1,k+1)]);eid+=1
def line(row):return ",".join(format(float(v),".12e") if isinstance(v,(float,np.floating)) else str(v) for v in row)
deck=["*HEADING","CA-E ideal dynamic weld-line solid (no bead)","*NODE"]+[line([id,*xyz]) for id,xyz in nodes.items()]
deck+=["*ELEMENT,TYPE=C3D8,ELSET=ALL"]+[line(e) for e in elems]
deck+=["*MATERIAL,NAME=MAT","*ELASTIC",line([E,0]),"*DENSITY",str(rho),"*SOLID SECTION,ELSET=ALL,MATERIAL=MAT","*DAMPING,ALPHA=%g,BETA=%g"%(c["rayleigh_alpha_per_s"],c["rayleigh_beta_s"]),"*BOUNDARY"]
deck += [f"{id},1,3" for id in nodes if id<=18]
# 1D coincident signed total forces; each original shell nodal force at each x group is proportional to same waveform.
F=np.array(c["loads_6dof"])[:,::6].reshape(-1,n,3).sum(axis=2)
ref=F[:, -1]+F[:,-2];scale=1000.;dt=c["dt_s"];step=dt/c["substeps"]
assert np.max(abs(F[:,-1]-ref/2))<1e-8 and np.max(abs(F[:,-2]-ref/2))<1e-8
deck+=["*AMPLITUDE,NAME=FORCE"]+[line([i*dt,v/scale]) for i,v in enumerate(ref)]
deck+=["*NSET,NSET=SAMPLE"]+[line([nid(i,1,1) for i in range(n)])]
deck+=["*STEP,INC=10000","*DYNAMIC,DIRECT,ALPHA=0",line([step,(len(ref)-1)*dt]),"*CLOAD,AMPLITUDE=FORCE"]
weights=[.25,.5,.25]
for i in [n-2,n-1]:
 for j in range(3):
  for k in range(3):deck.append(line([nid(i,j,k),1,scale*.5*weights[j]*weights[k]]))
deck+=["*NODE PRINT,NSET=SAMPLE,FREQUENCY=1","U","*EL PRINT,ELSET=ALL,FREQUENCY=1","S","*END STEP"]
(p/"solid.inp").write_text("\n".join(deck)+"\n")
cp=subprocess.run(["ccx","-i","solid"],cwd=p,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True);(p/"solid.log").write_text(cp.stdout)
if cp.returncode!=0 or "*ERROR" in cp.stdout:
 raise RuntimeError("Actual solid dynamic solve failed; see raw log")
dat=(p/"solid.dat").read_text().splitlines()
hist={};cur=None
for l in dat:
 m=re.search(r"displacements.*time\s+([0-9.Ee+\-]+)",l,re.I)
 if m:cur=float(m[1]);hist[cur]={};continue
 if "stresses" in l.lower():cur=None
 if cur is not None:
  a=l.split()
  if len(a)==4 and a[0].isdigit():
   j=int(a[0]);hist[cur][j]=float(a[1])
# Axial strain recovery from physically matched centerline displacements, exact C3D8 linear x field.
hist[0.]={nid(i,1,1):0. for i in range(n)}
raw=[];shell=[];solid=[]
for q in r["points"]:
 ts=q["time_from_first_s"];time=min(hist,key=lambda x:abs(x-ts))
 assert abs(ts-time)<max(1e-9,step*1e-4) and len(hist[time])==n,(ts,time,len(hist[time]))
 u=np.array([hist[time][nid(i,1,1)] for i in range(n)])
 strain=np.diff(u)/np.diff(xs);st=E*np.r_[strain[0],(strain[:-1]*np.diff(xs)[:-1]+strain[1:]*np.diff(xs)[1:])/(np.diff(xs)[:-1]+np.diff(xs)[1:]),strain[-1]]
 a=st[[2,3]];b=np.array(q["gauge_top_pa"])[:,0]
 solid.append(a);shell.append(b);raw.append({"timeS":ts,"solidSignedPa":a.tolist(),"shellSignedPa":b.tolist()})
S=np.asarray(solid);H=np.asarray(shell)
err=100*np.linalg.norm(H-S,axis=0)/np.maximum(np.linalg.norm(S,axis=0),1e-30)
# Extrapolate exact local distances 0.4t/1t, compare signed histories (not absolute peak tuning).
toe=lambda q:(.004*q[:,0]-.0016*q[:,1])/(.004-.0016)
st=toe(S);ht=toe(H);toe_err=100*np.linalg.norm(ht-st)/max(np.linalg.norm(st),1e-30)
verdict="WITHIN_SYNTHETIC_GAUGE_ONLY" if max(err.max(),toe_err)<5 else "HOLD_DIFFERENCE"
out={"scope":"Idealized planar weld-line, actual CCX linear solid dynamic, signed axial tensor projected through displacement gradient, no weld bead or code qualification","samples":len(raw),"gaugeRmsPct":err.tolist(),"toeRmsPct":float(toe_err),"status":verdict,"histories":raw}
(p/"solid-comparison.json").write_text(json.dumps(out,indent=2))
print({k:v for k,v in out.items() if k!="histories"})
