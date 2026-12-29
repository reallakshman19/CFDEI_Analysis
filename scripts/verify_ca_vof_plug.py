"""Actual 3D VOF transport vs exact nonwrapping advection; not physical slug generation."""
import math,json,pathlib,re,sys
root=pathlib.Path(sys.argv[1]);ledger=[]
for case in sorted(root.glob("vof_plug_*")):
 ref=json.loads((case/"vofPlugReference.json").read_text());g=ref["geometry"];dx=g["lengthM"]/g["nx"];volume=dx*(g["widthM"]/g["crossCells"])**2
 final=max((p for p in case.iterdir() if p.is_dir() and re.fullmatch(r"[0-9]+(?:\.[0-9]+)?",p.name)),key=lambda p:float(p.name))
 rec={"case":case.name,"scope":"prescribed periodic 3D plug transport only; no physical slug/phase-change vibration"}
 try:
  assert (case/"qualification-status.txt").read_text().strip()=="FLOW_EXECUTED"
  assert abs(float(final.name)-ref["durationS"])<1e-9
  a=re.search(r"internalField\s+nonuniform List<scalar>\s+(\d+)\s*\((.*?)\)\s*;",(final/"alpha.water").read_text(),re.S)
  c=re.search(r"internalField\s+nonuniform List<vector>\s+(\d+)\s*\((.*?)\)\s*;",(final/"C").read_text(),re.S);assert a and c
  alpha=list(map(float,a.group(2).split()));centers=[list(map(float,z.split())) for z in re.findall(r"\(([^()]*)\)",c.group(2))]
  assert len(alpha)==len(centers)==g["nx"]*g["crossCells"]**2
  x0=g["startM"]+ref["velocityMs"]*ref["durationS"];x1=g["endM"]+ref["velocityMs"]*ref["durationS"]
  exact=[max(0.,min(x1,p[0]+dx/2)-max(x0,p[0]-dx/2))/dx for p in centers]
  mass=sum(alpha)*volume;err=abs(mass/ref["initialVolumeM3"]-1)*100
  centroid=sum(v*p[0] for v,p in zip(alpha,centers))/sum(alpha);cerr=100*abs(centroid-ref["expectedCentroidM"])/ref["expectedCentroidM"]
  l1=100*sum(abs(v-w) for v,w in zip(alpha,exact))*volume/ref["initialVolumeM3"]
  bounded=min(alpha)>=-1e-6 and max(alpha)<=1+1e-6
  rec.update(status="WITHIN" if err<=1 and cerr<=2 and l1<=5 and bounded else "HOLD_INTERFACE_DIFFERENCE",
   cells=len(alpha),massVolumeM3=mass,referenceVolumeM3=ref["initialVolumeM3"],volumeErrorPct=err,centroidM=centroid,centroidErrorPct=cerr,
   interfaceL1Pct=l1,minAlpha=min(alpha),maxAlpha=max(alpha))
 except Exception as e:rec.update(status="HOLD",reason=repr(e))
 ledger.append(rec);print(json.dumps(rec))
(root/"vof-plug-comparison.json").write_text(json.dumps(ledger,indent=2));assert len(ledger)==3
