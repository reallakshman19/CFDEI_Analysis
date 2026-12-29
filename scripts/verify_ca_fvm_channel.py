"""Reconstruct independent plane flows from actual OpenFOAM ASCII cell fields.
The analytic reference is calculated here from explicit case inputs, not exporter expected outputs.
"""
import pathlib, json, re, math, sys
def vectors(path, count):
 text=path.read_text()
 q=re.search(r"internalField\s+nonuniform\s+List<vector>\s+(\d+)\s*\((.*?)\)\s*;",text,re.S)
 if q:
  rows=[tuple(map(float,x)) for x in re.findall(r"\((\S+)\s+(\S+)\s+(\S+)\)",q.group(2))]
  assert len(rows)==int(q.group(1))==count,path
  return rows
 q=re.search(r"internalField\s+uniform\s+\((\S+)\s+(\S+)\s+(\S+)\)\s*;",text)
 assert q,path
 return [tuple(map(float,q.groups()))]*count
def scalars(path,count):
 text=path.read_text()
 q=re.search(r"internalField\s+nonuniform\s+List<scalar>\s+(\d+)\s*\((.*?)\)\s*;",text,re.S)
 if q:
  rows=list(map(float,q.group(2).split()));assert len(rows)==int(q.group(1))==count,path
  return rows
 q=re.search(r"internalField\s+uniform\s+(\S+)\s*;",text);assert q,path
 return [float(q.group(1))]*count
def linear_fit(x,y):
 mx=sum(x)/len(x);my=sum(y)/len(y)
 return sum((a-mx)*(b-my) for a,b in zip(x,y))/sum((a-mx)**2 for a in x)
def patch_flux(path,patch,count):
 text=path.read_text().split("boundaryField",1)[1]
 section=re.search(r"\b"+patch+r"\s*\{([^}]*)\}",text,re.S);assert section,patch
 q=re.search(r"value\s+nonuniform\s+List<scalar>\s+(\d+)\s*\((.*?)\)\s*;",section.group(1),re.S)
 if q:
  vals=list(map(float,q.group(2).split()));assert len(vals)==int(q.group(1))==count;return sum(vals)
 q=re.search(r"value\s+uniform\s+(\S+)\s*;",section.group(1));assert q,patch
 return float(q.group(1))*count
def main(root):
    results=[]
    for case in sorted(root.glob("plane_*")):
     s=json.loads((case/"channel_reference.json").read_text())
     n=s["nx"]*s["ny"];H=s["gapM"];L=s["lengthM"];u=s["UrefMs"];nu=s["nu"];rho=s["densityKgM3"]
     last=max((p for p in case.iterdir() if p.is_dir() and p.name.replace(".","",1).isdigit()),key=lambda p:float(p.name))
     C=vectors(last/"C",n);U=vectors(last/"U",n);p=scalars(last/"p",n)
     assert "Mesh OK" in (case/"log.checkMesh").read_text()
     selected=[i for i,c in enumerate(C) if .25*L<c[0]<.75*L]
     assert selected
     cyclic=s["kind"]=="couette";u_ref=lambda y:u*y/H if cyclic else 6*u*y/H*(1-y/H)
     expected_mean=u/2 if cyclic else u;expected_grad=0 if cyclic else 12*rho*nu*u/H**2
     expected_shear=rho*nu*u/H*(1 if cyclic else 6)
     profile_rms=100*math.sqrt(sum((U[i][0]-u_ref(C[i][1]))**2+U[i][1]**2+U[i][2]**2 for i in selected)/len(selected))/u
     mean=sum(U[i][0] for i in selected)/len(selected);mean_error=100*abs(mean-expected_mean)/expected_mean
     grad=-rho*linear_fit([C[i][0] for i in selected],[p[i] for i in selected])
     # Independent regression of velocity derivative at the wall: fit u/y versus y, constrained zero wall speed.
     lo=[i for i in selected if C[i][1] < H*.24]
     xs=[C[i][1] for i in lo];ys=[U[i][0]/C[i][1] for i in lo]
     slope=linear_fit(xs,ys);intercept=sum(ys)/len(ys)-slope*sum(xs)/len(xs);shear=rho*nu*intercept
     shear_error=100*abs(shear-expected_shear)/expected_shear
     grad_error=100*abs(grad-expected_grad)/expected_grad if expected_grad else None
     # Near-zero Couette pressure absolute tolerance scaled by Poiseuille gradient.
     pressure_ok=grad_error<=5 if grad_error is not None else abs(grad)<=.01*(12*rho*nu*u/H**2)
     inlet=patch_flux(last/"phi","inlet",s["ny"]);outlet=patch_flux(last/"phi","outlet",s["ny"])
     expected_q=expected_mean*H*(H/10)
     flux_error=100*abs((outlet-inlet)/2-expected_q)/expected_q
     flux_imbalance=100*abs(inlet+outlet)/expected_q
     result={"case":case.name,"signedInletM3s":inlet,"signedOutletM3s":outlet,"expectedFluxM3s":expected_q,"fluxErrorPct":flux_error,"fluxImbalancePct":flux_imbalance,"cells":n,"profileRmsPct":profile_rms,"meanErrorPct":mean_error,"computedGradientPaM":grad,"expectedGradientPaM":expected_grad,"gradientErrorPct":grad_error,"computedWallShearPa":shear,"expectedWallShearPa":expected_shear,"wallShearErrorPct":shear_error,"passed":profile_rms<=5 and mean_error<=5 and pressure_ok and shear_error<=5 and flux_error<=5 and flux_imbalance<=1 and inlet<0<outlet}
     print(json.dumps(result));results.append(result)
    assert len(results)==6,results
    (root/"fvm-verification.json").write_text(json.dumps(results,indent=2))
    assert all(x["passed"] for x in results),results
    # Distinguish topology PASS from unresolved OpenFOAM self-intersection warnings.
    # SurfaceCheck exits 0 even on reported intersections; never interpret its exit code as clearance.
    surfaces=[]
    for log in sorted((root/"surfaces").glob("*.surfaceCheck.log")):
     text=log.read_text()
     closed="Surface is closed. All edges connected to two faces." in text
     connected=bool(re.search(r"Number of unconnected parts\s*:\s*1\b",text))
     oriented=bool(re.search(r"Number of zones \(connected area with consistent normal\)\s*:\s*1\b",text))
     m=re.search(r"Surface is self-intersecting at (\d+) locations",text)
     no_intersection="Surface is not self-intersecting" in text
     intersections=int(m.group(1)) if m else 0 if no_intersection else None
     record={"geometry":log.name.split(".stl.")[0],"closed":closed,"connected":connected,"oriented":oriented,"surfaceCheckIntersectionReports":intersections,"geometryAuthority":"PASS_SURFACE_CHECK_ONLY" if closed and oriented and connected and intersections==0 else "HOLD_SELF_INTERSECTION_OR_TOPOLOGY"}
     print(json.dumps(record));surfaces.append(record)
    assert len(surfaces)==7 and all(x["closed"] and x["oriented"] and x["connected"] for x in surfaces),surfaces
    (root/"surface-check-status.json").write_text(json.dumps(surfaces,indent=2))

if __name__=="__main__": main(pathlib.Path(sys.argv[1]))
