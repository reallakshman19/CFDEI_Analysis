"""Independent source-pressure proxy: 2018 measured Q/P2; 2019 CT 10D inlet.
A pressure-recovery section is not represented. P2 is a prescribed boundary,
not a predicted P3. No coefficient fitting or imposed vapour.
Sources: 10.4121/uuid:a8a8eecd-c9ac-4699-b01d-98f3393713c9 (CC0 DATA.txt);
10.1016/j.ijmultiphaseflow.2018.04.019 §2.1; 10.1016/j.ijmultiphaseflow.2019.103085.
"""
import pathlib,sys,json,re,math,hashlib
p=pathlib.Path(sys.argv[1]);rfile=p/"venturiBenchmark.json";r=json.loads(rfile.read_text())
measured={
 "bubbly":{"row":8,"column":8,"globalPressureKPa":40,"flowLs":2.994,"temperatureC":19.1271,"P1KPa":110.3836,"P2KPa":25.7015,"K":.9008069186568328,"frequencyHz":46.0206,"sourceSigmaApprox":.4020304618128088},
 "reentrant":{"row":3,"column":2,"globalPressureKPa":90,"flowLs":2.948,"temperatureC":14.7543,"P1KPa":108.1665,"P2KPa":79.8256,"K":.3109584515817873,"frequencyHz":191.47,"sourceSigmaApprox":.969154033504383}
}[r["regime"]]
assert r["mesh"]["cells"]==4608 and r["alphaNumericalMode"]=="RAW_L1_LIMITER8"
digests={str(f.relative_to(p)):hashlib.sha256(f.read_bytes()).hexdigest() for f in p.rglob("*") if f.is_file()}
mfile=p/"system/blockMeshDict";m=mfile.read_text()
points=re.findall(r"\(([-+\d.eE]+) ([-+\d.eE]+) ([-+\d.eE]+)\)",m.split("vertices (",1)[1].split("); blocks",1)[0]);assert len(points)==40
x0=points[0][0];x4=points[32][0];assert abs(float(points[8][0])-float(x0)-.15)<1e-12 and abs(float(x4)-float(points[24][0])-.2)<1e-12
m,n=re.subn(r"\("+re.escape(x0)+r"(?= )","("+format(float(x0)-.35,".14g"),m);assert n==12
m,n=re.subn(r"\("+re.escape(x4)+r"(?= )","(0.73",m);assert n==12
blocks=list(re.finditer(r"hex \(([^)]+)\) \((\d+) (\d+) (\d+)\)",m));assert len(blocks)==20
extra=0;newcounts={}
for group,newlength,oldlength in [(blocks[15:20],.73-float(points[24][0]),.2),(blocks[:5],.5,.15)]:
 oldn=int(group[0][4]);newn=round(oldn*newlength/oldlength)
 assert all(int(b[4])==oldn for b in group)
 for b in reversed(group):
  extra+=int(b[2])*int(b[3])*(newn-oldn);m=m[:b.start()]+f"hex ({b[1]}) ({b[2]} {b[3]} {newn})"+m[b.end():]
 newcounts[str(newlength)]=newn
mfile.write_text(m)
rho=998.3;temp=measured["temperatureC"];pv=133.322368*10**(8.07131-1730.63/(233.426+temp));mu=2.414e-5*10**(247.8/(temp+273.15-140));nu=mu/rho
Q=measured["flowLs"]*.001;V=Q/(math.pi*.05**2/4);P2=measured["P2KPa"]*1000
oldP=40000 if r["regime"]=="bubbly" else 90000
f=p/"0/p_rgh";s=f.read_text();s,n=re.subn(r"(?<=uniform )"+str(oldP)+r"(?=;)",format(P2,".14g"),s);assert n>=4;f.write_text(s)
f=p/"0/U";s=f.read_text();s,n=re.subn(r"internalField uniform \([^)]*\);",f"internalField uniform ({V:.14g} 0 0);",s);assert n==1
s,n=re.subn(r"inlet \{type fixedValue; value uniform \([^)]*\);\}",f"inlet {{type flowRateInletVelocity; volumetricFlowRate constant {Q:.14g}; value uniform ({V:.14g} 0 0);}}",s);assert n==1;f.write_text(s)
# Keep the vapour properties and nucleation law fixed; measured 2018 liquid temperature supplies Pv and viscosity approximation.
f=p/"constant/transportProperties";s=f.read_text();s,n=re.subn(r"pSat \[1 -1 -2 0 0 0 0\] [-+\d.eE]+;",f"pSat [1 -1 -2 0 0 0 0] {pv:.14g};",s);assert n==1
s,n=re.subn(r"water \{transportModel Newtonian; nu \[0 2 -1 0 0 0 0\] [-+\d.eE]+; rho \[1 -3 0 0 0 0 0\] [-+\d.eE]+;\}",f"water {{transportModel Newtonian; nu [0 2 -1 0 0 0 0] {nu:.14g}; rho [1 -3 0 0 0 0 0] {rho};}}",s);assert n==1;f.write_text(s)
f=p/"system/fvSolution";s=f.read_text();s,n=re.subn(r"pRefValue [-+\d.eE]+;",f"pRefValue {P2:.14g};",s);assert n==1;f.write_text(s)
f=p/"system/controlDict";s=f.read_text();s,n=re.subn(r"\bendTime\s+[-+\d.eE]+;","endTime 0.5;",s);assert n==1;s,n=re.subn(r"\bwriteInterval\s+[-+\d.eE]+;","writeInterval 0.125;",s,count=1);assert n==1
monitor='''\nsourceP1 {type surfaceFieldValue; libs ("libfieldFunctionObjects.so"); writeControl timeStep; writeInterval 10; log false; regionType sampledSurface; name p1plane; operation areaAverage; fields (p); writeFields false; sampledSurfaceDict {type cuttingPlane; planeType pointAndNormal; pointAndNormalDict {point (-0.31 0 0); normal (1 0 0);} interpolate true;}}
sourceP2 {type surfaceFieldValue; libs ("libfieldFunctionObjects.so"); writeControl timeStep; writeInterval 10; log false; regionType patch; name outlet; operation areaAverage; fields (p); writeFields false;}
sourceInletFlux {type surfaceFieldValue; libs ("libfieldFunctionObjects.so"); writeControl timeStep; writeInterval 10; log false; regionType patch; name inlet; operation sum; fields (phi); writeFields false;}
sourceOutletFlux {type surfaceFieldValue; libs ("libfieldFunctionObjects.so"); writeControl timeStep; writeInterval 10; log false; regionType patch; name outlet; operation sum; fields (phi); writeFields false;}
'''
last=s.rfind("}");assert last>0;s=s[:last]+monitor+s[last:];f.write_text(s)
r["durationS"]=.5;r["mesh"]["cells"]+=extra;r["mesh"]["sourceEntranceDiameters"]=10;r["mesh"]["P2BoundaryXM"]=.73;r["vapourPressurePa"]=pv;r["computedSigma"]=None;r["sourceSigmaApprox"]=measured["sourceSigmaApprox"]
r["sourcePressureProxy"]={"measurement":measured,"sourceDoi":"10.4121/uuid:a8a8eecd-c9ac-4699-b01d-98f3393713c9","sourceSha256":"fbbf91a5141f77ece969ab33e3fe1c28e5a659962c42de2c50c6ec28fc89c5d3","P1PlaneXM":-.31,"P2BoundaryXM":.73,"P3":"outside domain, after pressure recovery","liquidDensityKgM3":rho,"kinematicViscosityM2sApprox":nu,"temperaturePvAntoineApproxPa":pv,"targetQm3s":Q,"AxialCellCounts":newcounts,"sourceScope":"2018 40D measured Q/P2 and frequency, 2019 10D geometry proxy; K equivalence qualitative; original CT is an adjacent distinct condition; P1 plane not actual wall tap."}
rfile.write_text(json.dumps(r,indent=2))
(p/"sourcePressureSetup.json").write_text(json.dumps({"sourceHashes":digests,"changedOnly":["0/U","0/p_rgh","constant/transportProperties","system/blockMeshDict","system/controlDict","system/fvSolution","venturiBenchmark.json"],"sourcePressureProxy":r["sourcePressureProxy"]},indent=2))
for k,v in digests.items():
 if k not in json.loads((p/"sourcePressureSetup.json").read_text())["changedOnly"]:assert hashlib.sha256((p/k).read_bytes()).hexdigest()==v
