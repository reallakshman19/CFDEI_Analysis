"""Actual multiphase pressure-only source. Solver force and moment pressure components
are independent references. p_rgh equals absolute p here because gravity is zero.
No shear, external net operating pressure, or measured excitation is inferred."""
import hashlib,json,math,pathlib,re,sys
root=pathlib.Path(sys.argv[1])
ref=json.loads((root/"venturiBenchmark.json").read_text())
assert ref["pressureHistory"]["gravityZero"]
p_ref=ref["pressureHistory"]["pressureReferencePa"]
assert (root/"solver-version.txt").read_text().strip()=="2512" or "2512" in (root/"solver-version.txt").read_text()
assert "Mesh OK" in (root/"log.checkMesh").read_text()
assert re.search(r"(?m)^End\s*$",(root/"log.interPhaseChangeFoam").read_text())
def cross(a,b):return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
def sub(a,b):return [x-y for x,y in zip(a,b)]
def scale(a,s):return [x*s for x in a]
def sumv(v):return [math.fsum(q[i] for q in v) for i in range(3)]
def norm(x):return math.hypot(*x)
def data(p):
 txt=p.read_text();m=re.search(r"\n\s*(\d+)\s*\(\s*(.*?)\n\s*\)\s*\n",txt,re.S);assert m,p
 return int(m[1]),m[2]
def sha(ps):
 h=hashlib.sha256()
 for p in ps:h.update(p.read_bytes())
 return h.hexdigest()
def read_wall_pressure(p,n,owners):
 txt=p.read_text();assert re.search(r"dimensions\s*\[1\s+-1\s+-2\s+0\s+0\s+0\s+0\]",txt)
 patch=re.search(r"\bwalls\s*\{([^}]+)\}",txt.split("boundaryField",1)[1],re.S);assert patch,p
 v=re.search(r"\bvalue\s+nonuniform List<scalar>\s+(\d+)\s*\((.*?)\)\s*;",patch[1],re.S)
 if v:
  assert int(v[1])==n
  vals=list(map(float,v[2].split()))
 else:
  u=re.search(r"\bvalue\s+uniform\s+([^;]+);",patch[1])
  if u:vals=[float(u[1])]*n
  elif "zeroGradient" in patch[1]:
   iv=re.search(r"internalField\s+nonuniform List<scalar>\s+(\d+)\s*\((.*?)\)\s*;",txt,re.S);assert iv
   vals0=list(map(float,iv[2].split()));assert len(vals0)==int(iv[1]);vals=[vals0[i] for i in owners]
  else:raise ValueError(f"Cannot independently reconstruct wall absolute pressure: {p}")
 assert len(vals)==n and all(map(math.isfinite,vals))
 return vals
def force_reference(kind):
 path=next((root/"postProcessing/physicalWallForce").glob(f"*/{kind}.dat"))
 lines=path.read_text().splitlines()
 assert any(l.lstrip("# ").split()==["Time","total_x","total_y","total_z","pressure_x","pressure_y","pressure_z","viscous_x","viscous_y","viscous_z"] for l in lines if l.startswith("#"))
 values=[list(map(float,l.split())) for l in lines if l.strip() and not l.startswith("#")]
 assert all(len(r)==10 for r in values)
 return {round(r[0],10):r[4:7] for r in values}
mesh=root/"constant/polyMesh"
np,pts=data(mesh/"points");points=[list(map(float,x.split())) for x in re.findall(r"\(([^()]*)\)",pts)];assert len(points)==np
nf,fs=data(mesh/"faces");faces=[list(map(int,x.split())) for x in re.findall(r"\d+\s*\(([^()]*)\)",fs)];assert len(faces)==nf
no,ot=data(mesh/"owner");owner=list(map(int,ot.split()));assert len(owner)==no==nf
patch=re.search(r"\bwalls\s*\{([^}]+)\}",(mesh/"boundary").read_text(),re.S);assert patch
start=int(re.search(r"startFace\s+(\d+)",patch[1])[1]);n=int(re.search(r"nFaces\s+(\d+)",patch[1])[1])
used=set();records=[];areas=[]
for i,ids in enumerate(faces[start:start+n]):
 assert len(ids)==4 and len(set(ids))==4
 ps=[points[j] for j in ids];c=scale(sumv(ps),.25)
 tri=[cross(sub(ps[j],c),sub(ps[(j+1)%4],c)) for j in range(4)]
 ar=[norm(t) for t in tri];assert sum(ar)>0
 centroid=scale(sumv([scale(sumv([c,ps[j],ps[(j+1)%4]]),ar[j]/3) for j in range(4)]),1/sum(ar))
 areas.append(scale(sumv(tri),.5));used.update(ids)
 records.append({"id":f"face:{start+i}","vertices":[f"point:{j}" for j in ids],"centroidM":centroid})
rf,rm=force_reference("force"),force_reference("moment")
frames=[];checks=[]
for tdir in sorted((x for x in root.iterdir() if x.is_dir() and (x/"p_rgh").exists() and x.name!="0"),key=lambda x:float(x.name)):
 t=round(float(tdir.name),10)
 if t<.008-1e-10:continue
 assert t in rf and t in rm,(tdir,t,len(rf))
 p=tdir/"p_rgh";pv=read_wall_pressure(p,n,owner[start:start+n])
 ff=[scale(a,v-p_ref) for a,v in zip(areas,pv)];F=sumv(ff);M=sumv([cross(r["centroidM"],f) for r,f in zip(records,ff)])
 eF=100*norm(sub(F,rf[t]))/max(norm(rf[t]),1e-6);eM=100*norm(sub(M,rm[t]))/max(norm(rm[t]),1e-8)
 assert eF<=1 and eM<=1,(t,eF,eM,F,rf[t],M,rm[t])
 assert all(abs(x-y)<=1e-8+.01*abs(y) for x,y in zip(F,rf[t])) and all(abs(x-y)<=1e-10+.01*abs(y) for x,y in zip(M,rm[t]))
 frames.append({"sourceId":f"v2512:venturi:{t}:{sha([p])}","timeS":t,"faceForcesN":ff,"referenceForceN":rf[t],"referenceMomentNm":rm[t]})
 checks.append({"timeS":t,"forceErrorPct":eF,"momentErrorPct":eM})
assert len(frames)==33 and all(abs(f["timeS"]-(.008+i*.001))<1e-10 for i,f in enumerate(frames)),[f["timeS"] for f in frames]
mesh_id=sha([mesh/x for x in ["points","faces","owner","boundary"]]);vertices=[{"id":f"point:{j}","positionM":points[j]} for j in sorted(used)]
first=frames[0]
base={"sourceId":first["sourceId"],"sourceMeshId":mesh_id,"targetMeshId":"EXACT_INTERFACE:"+mesh_id,"frameId":"OpenFOAM global XYZ SI","patchId":"walls","evidenceRef":"Actual v2512 cavitating venturi pressure field and independent forces pressure components (outlet relative), no shear","timeS":first["timeS"],"loadBasis":"PRESSURE_ONLY","pressureBasis":f"Absolute Pa minus explicit {p_ref} Pa outlet reference, gravity zero; not net operating pressure","fullPatchReviewed":False,"expectedFaceCount":n,"maxOffsetM":0,"momentOriginM":[0,0,0],"sourceVertices":vertices,"sourceFaces":[{**r,"forceN":f} for r,f in zip(records,first["faceForcesN"])],"targetNodes":[{"id":"interface:"+x["id"],"sourceVertexId":x["id"],"positionM":x["positionM"]} for x in vertices],"targetFaces":[{"sourceFaceId":r["id"],"nodes":["interface:"+x for x in r["vertices"]]} for r in records],"referenceForceN":first["referenceForceN"],"referenceMomentNm":first["referenceMomentNm"]}
(root/"actual-venturi-pressure-history.json").write_text(json.dumps({"base":base,"historyEvidenceRef":"Actual isothermal multiphase FVM pressure trajectory, 33 independent simultaneous observations, no experimental force qualification","frames":frames},separators=(",",":")))
(root/"actual-venturi-pressure-comparison.json").write_text(json.dumps({"faceCount":n,"frames":len(frames),"checks":checks,"worstForceErrorPct":max(x["forceErrorPct"] for x in checks),"worstMomentErrorPct":max(x["momentErrorPct"] for x in checks),"status":"HOLD_EXPERIMENTAL_FORCE_PRESSURE_BASIS_AND_FATIGUE"},indent=2))
