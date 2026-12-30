"""Independent consistent-mass 1D axial FE, same declared load/time law, no Rust matrices."""
import pathlib,json,sys,numpy as np
root=pathlib.Path(sys.argv[1])
def calc(name):
 p=root/name;r=json.loads((p/"native.json").read_text());cfg=json.loads((p/"config.json").read_text())
 E=200e9;rho=7850;A=.1*.01;dx=.125;n=9
 K=np.zeros((n,n));M=np.zeros((n,n))
 for i in range(n-1):
  K[i:i+2,i:i+2]+=E*A/dx*np.array([[1,-1],[-1,1]])
  M[i:i+2,i:i+2]+=rho*A*dx/6*np.array([[2,1],[1,2]])
 # Two rows fully fixed; uniform axial deformation over the width for nu=0.
 K=K[2:,2:];M=M[2:,2:];C=cfg["rayleigh_alpha_per_s"]*M+cfg["rayleigh_beta_s"]*K
 F=np.asarray(cfg["loads_6dof"])[:,::6].reshape(-1,9,3).sum(2)[:,2:];steps=cfg["substeps"];dt=cfg["dt_s"]/steps
 u=np.linalg.solve(K,F[0]);v=np.zeros(7);a=np.zeros(7);results=[]
 for i in range((len(F)-1)*steps+1):
  if i:
   j=(i-1)//steps;f=((i-1)%steps+1)/steps
   # Independent standard displacement Newmark form (not acceleration solve).
   load=F[j]*(1-f)+F[j+1]*f
   U=np.linalg.solve(K+4*M/dt**2+2*C/dt,load+M@(4*u/dt**2+4*v/dt+a)+C@(2*u/dt+v))
   anew=4*(U-u)/dt**2-4*v/dt-a;v+=dt/2*(a+anew);u=U;a=anew
  full=np.r_[0.,0.,u];strain=np.diff(full)/dx;sig=E*np.r_[strain[0],(strain[:-1]+strain[1:])/2,strain[-1]]
  results.append({"timeS":i*dt,"gaugeUxM":[full[4],full[8]],"signedSxxPa":[sig[4],sig[8]]})
 ua=np.asarray([q["gauge_u_m"] for q in r["points"]])[:,:,0]
 st=np.asarray([q["gauge_top_pa"] for q in r["points"]])[:,:,0]
 sb=np.asarray([q["gauge_bottom_pa"] for q in r["points"]])[:,:,0]
 ur=np.asarray([q["gaugeUxM"] for q in results]);sr=np.asarray([q["signedSxxPa"] for q in results])
 def error(x,y):return float(100*np.max(np.abs(x-y)/np.maximum(np.max(np.abs(y),axis=0),1e-30)))
 out={"case":name,"samples":len(results),"displacementPeakScaledPct":error(ua,ur),"topSignedStressPeakScaledPct":error(st,sr),"bottomSignedStressPeakScaledPct":error(sb,sr),"maxResidual":max(q["relative_equation_residual"] for q in r["points"])}
 print(json.dumps(out));assert max(out["displacementPeakScaledPct"],out["topSignedStressPeakScaledPct"],out["bottomSignedStressPeakScaledPct"])<5,out
 (p/"independent.json").write_text(json.dumps({"comparison":out,"history":results},indent=2))
 return out
rows=[calc(n) for n in ["coupon","coupon_fine","coupon_extra"]]
def convergence(a,b):
 x=json.loads((root/a/"native.json").read_text())["points"];y=json.loads((root/b/"native.json").read_text())["points"][::2];assert len(x)==len(y)
 def err(k):
  u=np.asarray([p[k] for p in x]);v=np.asarray([p[k] for p in y]);return 100*float(np.linalg.norm(u-v)/max(np.linalg.norm(v),1e-30))
 return {"case":a,"sharedTimes":len(x),"maxDisplacementRmsChangePct":err("max_displacement_m"),"signedTopTensorRmsChangePct":err("gauge_top_pa"),"signedBottomTensorRmsChangePct":err("gauge_bottom_pa")}
report={"independentCoupon":rows,"convergence":[convergence("coupon","coupon_fine"),convergence("coupon_fine","coupon_extra"),convergence("actual","actual_fine")],"actual":"Actual CFD field source; synthetic structural model; no independently matched industrial dynamic reference."}
print(json.dumps(report));(root/"comparison.json").write_text(json.dumps(report,indent=2))
