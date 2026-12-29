"""Independent Hagen–Poiseuille actual OpenFOAM wedge verification."""
import pathlib,math,json,sys
from verify_ca_fvm_channel import vectors,scalars,patch_flux,linear_fit
root=pathlib.Path(sys.argv[1]);results=[]
for case in sorted(root.glob("round_pipe_*")):
 s=json.loads((case/"round_pipe_reference.json").read_text())
 D,L,U,nu,rho=s["diameterM"],s["lengthM"],s["referenceMeanMs"],s["nu"],s["densityKgM3"]
 R=D/2;n=s["nx"]*s["nr"]
 last=max((p for p in case.iterdir() if p.is_dir() and p.name.replace(".","",1).isdigit()),key=lambda p:float(p.name))
 assert "Mesh OK" in (case/"log.checkMesh").read_text()
 C=vectors(last/"C",n);V=vectors(last/"U",n);p=scalars(last/"p",n)
 sel=[i for i,c in enumerate(C) if .25*L<c[0]<.75*L];assert sel
 rad=[math.hypot(C[i][1],C[i][2]) for i in sel]
 expected=[2*U*(1-(r/R)**2) for r in rad]
 profile=100*math.sqrt(sum((V[i][0]-e)**2+V[i][1]**2+V[i][2]**2 for i,e in zip(sel,expected))/len(sel))/U
 gradient=-rho*linear_fit([C[i][0] for i in sel],[p[i] for i in sel]);grad_ref=32*rho*nu*U/D**2
 # Fit centerline amplitude to independent circular solution; infer wall shear from its derivative.
 xs=[1-(r/R)**2 for r in rad];amp=sum(x*V[i][0] for i,x in zip(sel,xs))/sum(x*x for x in xs)
 shear=2*rho*nu*amp/R;shear_ref=8*rho*nu*U/D
 wedge_factor=180/s["wedgeHalfAngleDeg"]
 inlet=patch_flux(last/"phi","inlet",s["nr"])*wedge_factor;outlet=patch_flux(last/"phi","outlet",s["nr"])*wedge_factor
 q_ref=math.pi*R*R*U
 err=lambda a,b:100*abs(a-b)/abs(b)
 result={"case":case.name,"cells":n,"profileRmsPct":profile,"gradientPaM":gradient,"gradientRefPaM":grad_ref,"gradientErrorPct":err(gradient,grad_ref),"pressureDropPaOverHalfMetre":gradient*.5,"kinematicDropM2s2OverHalfMetre":gradient/rho*.5,"wallShearPa":shear,"wallShearRefPa":shear_ref,"wallShearErrorPct":err(shear,shear_ref),"centerlineMs":amp,"centerlineErrorPct":err(amp,2*U),"signedInletM3s":inlet,"signedOutletM3s":outlet,"flowRefM3s":q_ref,"flowErrorPct":err((outlet-inlet)/2,q_ref),"fluxImbalancePct":100*abs(inlet+outlet)/q_ref}
 result["passed"]=all(result[k]<=5 for k in ["profileRmsPct","gradientErrorPct","wallShearErrorPct","centerlineErrorPct","flowErrorPct"]) and result["fluxImbalancePct"]<=1 and inlet<0<outlet
 print(json.dumps(result));results.append(result)
assert len(results)==3
(root/"round-pipe-verification.json").write_text(json.dumps(results,indent=2))
assert all(r["passed"] for r in results),results
