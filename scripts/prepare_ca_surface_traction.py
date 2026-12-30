"""Read actual ASCII v2512 face topology, pressure or total force field and independent
forces/moments outputs. No invented face loads. Export only explicit conforming interface."""
import json,math,pathlib,re,sys,hashlib
root=pathlib.Path(sys.argv[1]);total="--total" in sys.argv
def a(x,y):return [p+q for p,q in zip(x,y)]
def d(x,y):return [p-q for p,q in zip(x,y)]
def s(x,c):return [p*c for p in x]
def cross(x,y):return [x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]]
def norm(x):return math.hypot(*x)
def sumv(v):return [math.fsum(x[i] for x in v) for i in range(3)]
def list_data(p):
 txt=p.read_text();m=re.search(r"\n\s*(\d+)\s*\(\s*(.*?)\n\s*\)\s*\n",txt,re.S);assert m,p;return int(m[1]),m[2]
def boundary_data(p,patch,n,dim,owner=None):
 b=p.read_text().split("boundaryField",1)[1];m=re.search(r"\b"+re.escape(patch)+r"\s*\{([^}]+)\}",b,re.S);assert m,(p,patch)
 val=re.search(r"\bvalue\s+nonuniform List<(?:scalar|vector)>\s+(\d+)\s*\((.*?)\)\s*;",m[1],re.S)
 if val:
  assert int(val[1])==n
  vals=[list(map(float,x.split())) for x in re.findall(r"\(([^()]*)\)",val[2])] if dim==3 else [[float(x)] for x in val[2].split()]
 elif owner is not None and dim==1 and re.search(r"\btype\s+zeroGradient\s*;",m[1]):
  q=re.search(r"internalField\s+nonuniform List<scalar>\s+(\d+)\s*\((.*?)\)\s*;",p.read_text(),re.S);assert q,p
  iv=list(map(float,q[2].split()));assert len(iv)==int(q[1]);vals=[[iv[j]] for j in owner]
 else:
  q=re.search(r"\bvalue\s+uniform\s+([^;]+);",m[1]);assert q,(p,m[1][:300]);vals=[list(map(float,q[1].strip("()").split()))]*n
 assert len(vals)==n and all(len(v)==dim and all(map(math.isfinite,v)) for v in vals)
 return vals
def receipt(case,kind):
 path=next((case/"postProcessing/physicalWallForce").glob(f"*/{kind}.dat"));lines=path.read_text().splitlines()
 assert any(l.lstrip("# ").split()==["Time","total_x","total_y","total_z","pressure_x","pressure_y","pressure_z","viscous_x","viscous_y","viscous_z"] for l in lines if l.startswith("#"))
 vals=list(map(float,[l for l in lines if l.strip() and not l.startswith("#")][-1].split()));assert len(vals)==10
 return vals[0],vals[1:4] if total else vals[4:7]
def quad(points):
 c=s(sumv(points),.25);tri=[cross(d(p,c),d(points[(i+1)%4],c)) for i,p in enumerate(points)];weights=[norm(v) for v in tri];area=math.fsum(weights)
 assert area>0
 # Independent polygon centroid via triangle center and actual triangle areas.
 cent=s(sumv([s(s(a(a(c,points[i]),points[(i+1)%4]),1/3),w) for i,w in enumerate(weights)]),1/area)
 return s(sumv(tri),.5),cent
def sha(files):
 h=hashlib.sha256()
 for p in files:h.update(p.read_bytes())
 return h.hexdigest()
ledger=[]
# The 8/12/16 steady geometry passed earlier and both transient grids are 8.
for case in [root/n for n in (["transient_bodyfit_rans"] if "--single-history-case" in sys.argv else ["bodyfit_elbow_8","bodyfit_elbow_12","bodyfit_elbow_16","transient_bodyfit_laminar","transient_bodyfit_rans"])]:
 spec=json.loads((case/"case-input.json").read_text());meta=json.loads((case/"physicalBoundaryForceSource.json").read_text());patch=meta["patches"]["wall"];rho=spec["fluidDensityKgM3"]
 assert (case/"qualification-status.txt").read_text().strip()=="FLOW_EXECUTED"
 mesh=case/"constant/polyMesh";np,ptext=list_data(mesh/"points");points=[list(map(float,x.split())) for x in re.findall(r"\(([^()]*)\)",ptext)];assert len(points)==np
 nf,ftext=list_data(mesh/"faces");faces=[list(map(int,x.split())) for x in re.findall(r"(?:\d+)\s*\(([^()]*)\)",ftext)];assert len(faces)==nf
 b=mesh.joinpath("boundary").read_text();m=re.search(r"\b"+re.escape(patch)+r"\s*\{([^}]+)\}",b,re.S);assert m
 start=int(re.search(r"startFace\s+(\d+)",m[1])[1]);n=int(re.search(r"nFaces\s+(\d+)",m[1])[1])
 time,refF=receipt(case,"force");time2,refM=receipt(case,"moment");assert time==time2
 last=max((p for p in case.iterdir() if p.is_dir() and re.fullmatch(r"[0-9]+(?:\.[0-9]+)?",p.name)),key=lambda p:float(p.name));assert abs(float(last.name)-time)<1e-8
 no,otext=list_data(mesh/"owner");owner=list(map(int,otext.split()));assert len(owner)==no==nf
 p=last/"p";pv=boundary_data(p,patch,n,1,owner[start:start+n]);assert re.search(r"dimensions\s*\[0\s+2\s+-2\s+0\s+0\s+0\s+0\]",p.read_text())
 # Only actual total integrated face-force field, no shear inferred from aggregate or p alone.
 force_path=last/"force";moment_path=last/"moment"
 if total:
  # v2512 writes the unscoped field names force/moment for this single writer.
  control=(case/"system/controlDict").read_text();writers=re.findall(r"([A-Za-z0-9_]+)\s*\{([^{}]*\bwriteFields\s+true\s*;[^{}]*)\}",control,re.S)
  assert len(writers)==1 and writers[0][0]=="physicalWallFaceFields" and "type forces;" in writers[0][1],writers
  assert force_path.exists() and moment_path.exists(),(force_path,moment_path)
  assert re.search(r"\bobject\s+force\s*;",force_path.read_text()) and re.search(r"\bobject\s+moment\s*;",moment_path.read_text())
  assert re.search(r"dimensions\s*\[1\s+2\s+-2\s+0\s+0\s+0\s+0\]",moment_path.read_text())
  assert re.search(r"dimensions\s*\[1\s+1\s+-2\s+0\s+0\s+0\s+0\]",force_path.read_text()),force_path
  total_forces=boundary_data(force_path,patch,n,3);total_moments=boundary_data(moment_path,patch,n,3)
 used=set();records=[];F=[];M=[]
 for i,face in enumerate(faces[start:start+n]):
  assert len(face)==4 and len(set(face))==4,face
  used.update(face);area,cent=quad([points[j] for j in face]);force=total_forces[i] if total else s(area,rho*pv[i][0])
  if total:assert norm(d(cross(cent,force),total_moments[i]))<=1e-12+1e-7*norm(total_moments[i]),(case,i)
  F.append(force);M.append(cross(cent,force));records.append({"id":f"face:{start+i}","vertices":[f"point:{j}" for j in face],"forceN":force,"centroidM":cent})
 F=sumv(F);M=sumv(M);ef=100*norm(d(F,refF))/max(norm(refF),1e-6);em=100*norm(d(M,refM))/max(norm(refM),1e-8)
 row={"case":case.name,"kind":"TOTAL_TRACTION" if total else "PRESSURE_ONLY","faces":n,"vertices":len(used),"forceErrorPct":ef,"momentErrorPct":em,"sourceForceN":F,"sourceMomentNm":M,"referenceForceN":refF,"referenceMomentNm":refM}
 print(json.dumps(row));assert ef<=1 and em<=1,row
 mesh_id=sha([mesh/"points",mesh/"faces",mesh/"boundary",mesh/"owner"]);field_id=sha([p,force_path,moment_path] if total else [p]);v=[{"id":f"point:{i}","positionM":points[i]} for i in sorted(used)]
 packet={"sourceId":f"v2512:{case.name}:{time}:{field_id}","sourceMeshId":mesh_id,"targetMeshId":"EXACT_INTERFACE:"+mesh_id,"frameId":"OpenFOAM global XYZ SI (identity only)","patchId":patch,"evidenceRef":"actual OpenFOAM v2512 force.dat/moment.dat and archived face field; reference origin (0,0,0)","timeS":time,"loadBasis":row["kind"],"pressureBasis":"kinematic gauge p x rhoInf; zero external reference in this control; not operating absolute pressure","fullPatchReviewed":False,"expectedFaceCount":n,"maxOffsetM":0,"momentOriginM":[0,0,0],"sourceVertices":v,"sourceFaces":records,"targetNodes":[{"id":"interface:"+x["id"],"sourceVertexId":x["id"],"positionM":x["positionM"]} for x in v],"targetFaces":[{"sourceFaceId":f["id"],"nodes":["interface:"+k for k in f["vertices"]]} for f in records],"referenceForceN":refF,"referenceMomentNm":refM}
 name="surface-traction-total-source.json" if total else "surface-traction-pressure-source.json"
 (case/name).write_text(json.dumps(packet,separators=(",",":")));ledger.append(row)
 if total and case.name=="transient_bodyfit_rans" and spec.get("forceFieldWriteIntervalSteps"):
  def by_time(kind):
   path=next((case/"postProcessing/physicalWallForce").glob(f"*/{kind}.dat"))
   rows=[list(map(float,l.split())) for l in path.read_text().splitlines() if l.strip() and not l.startswith("#")]
   assert all(len(r)==10 for r in rows)
   return {r[0]:r[1:4] for r in rows}
  rf,rm=by_time("force"),by_time("moment")
  frames=[];checks=[]
  for tdir in sorted((q for q in case.iterdir() if q.is_dir() and (q/"force").exists() and (q/"moment").exists()),key=lambda q:float(q.name)):
   ts=float(tdir.name);assert ts in rf and ts in rm,(tdir,ts)
   fp,mp=tdir/"force",tdir/"moment"
   ff=boundary_data(fp,patch,n,3);mm=boundary_data(mp,patch,n,3)
   assert all(norm(d(cross(r["centroidM"],f),m))<=1e-12+1e-7*norm(m) for r,f,m in zip(records,ff,mm))
   F2=sumv(ff);M2=sumv([cross(r["centroidM"],f) for r,f in zip(records,ff)])
   eF=100*norm(d(F2,rf[ts]))/max(norm(rf[ts]),1e-6);eM=100*norm(d(M2,rm[ts]))/max(norm(rm[ts]),1e-8)
   assert eF<=1 and eM<=1,(ts,eF,eM)
   frames.append({"sourceId":f"v2512:{case.name}:{ts}:{sha([fp,mp])}","timeS":ts,"faceForcesN":ff,"referenceForceN":rf[ts],"referenceMomentNm":rm[ts]})
   checks.append({"timeS":ts,"forceErrorPct":eF,"momentErrorPct":eM})
  assert len(frames)==spec["maxIterations"]//spec["forceFieldWriteIntervalSteps"],len(frames)
  (case/"surface-traction-history.json").write_text(json.dumps({"base":packet,"historyEvidenceRef":"Actual v2512 simultaneous full force/moment fields, independently recorded total wall patch loads at each exact retained source time; startup record, not stationary turbulence.","frames":frames},separators=(",",":")))
  (case/"surface-traction-history-comparison.json").write_text(json.dumps(checks,indent=2))

(root/("surface-traction-total-comparison.json" if total else "surface-traction-pressure-comparison.json")).write_text(json.dumps(ledger,indent=2))
