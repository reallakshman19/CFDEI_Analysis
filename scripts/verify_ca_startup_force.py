"""Independent analytic stationary-wall transient Couette traction vs actual v2512 output.
No turbulence, pressure fluctuations or general CFD force qualification.
"""
import json,math,pathlib,re,sys,csv
root=pathlib.Path(sys.argv[1])
def vector_rows(path):
    raw=path.read_text();header="\n".join(line for line in raw.splitlines() if line.lstrip().startswith("#"))
    # Current OpenFOAM emits force.dat (total, pressure, viscous[, porous]); older
    # forces.dat emits (pressure, viscous, porous) plus moment vectors. Refuse unrecognized headers.
    vectors=[]
    flat_header=any(line.lstrip("# ").split()==["Time","total_x","total_y","total_z","pressure_x","pressure_y","pressure_z","viscous_x","viscous_y","viscous_z"] for line in header.splitlines())
    if path.name=="force.dat" and "total" in header.lower() and "pressure" in header.lower() and "viscous" in header.lower():
        mode="v2512 flat total pressure viscous" if flat_header else "total pressure viscous"
    elif path.name=="forces.dat" and "pressure" in header.lower() and "viscous" in header.lower():
        mode="pressure viscous porous"
    else:raise ValueError(f"Unrecognized force header: {path}: {header}")
    for line in raw.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):continue
        time=float(line.split()[0]);groups=re.findall(r"\(([^()]*)\)",line)
        v=[list(map(float,g.split())) for g in groups]
        if any(len(x)!=3 for x in v):raise ValueError(line)
        if mode=="v2512 flat total pressure viscous":
            values=list(map(float,line.split()))
            assert len(values)==10,line
            total,pressure,viscous=values[1:4],values[4:7],values[7:10]
        elif mode=="total pressure viscous":
            assert len(v) in (3,4),line
            total,pressure,viscous=v[:3]
        else:
            assert len(v)==6,line
            pressure,viscous=v[:2];total=[sum(v[j][i] for j in range(3)) for i in range(3)]
        vectors.append((time,total,pressure,viscous))
    return vectors,mode
receipts=[]
for case in sorted(root.glob("startup_couette_*")):
    spec=json.loads((case/"channel_reference.json").read_text());dt=spec["timeStepS"];steps=spec["steps"]
    paths=sorted((case/"postProcessing"/"lowerWallForce").glob("*/force.dat"))
    if not paths: paths=sorted((case/"postProcessing"/"lowerWallForce").glob("*/forces.dat"))
    assert len(paths)==1,(case,paths)
    raw,mode=vector_rows(paths[0]);initial=[v for v in raw if v[0]==0];data=[v for v in raw if v[0]>0]
    assert len(data)==steps and len(initial)<=1,(case,len(raw),steps)
    fsteady=spec["expectedSteadyForceN"]; H=spec["gapM"];nu=spec["nu"]
    # Lower wall shear from exact Fourier separation solution of diffusion equation.
    def reference(t):return fsteady*(1+2*sum((-1)**n*math.exp(-n*n*math.pi**2*nu*t/H**2) for n in range(1,1000)))
    actual=[];expected=[]
    with (case/"reviewed_force_history_N.csv").open("w") as out:
        wr=csv.writer(out)
        for i,(t,total,pressure,viscous) in enumerate(data):
            assert abs(t-(i+1)*dt)<=dt*1e-6,(i,t,dt)
            assert all(map(math.isfinite,total+pressure+viscous))
            assert max(abs(pressure[0]),abs(total[1]),abs(total[2]),abs(total[0]-viscous[0]))<max(1e-8,fsteady*1e-5),(case,t,total,pressure,viscous)
            actual.append(total[0]);expected.append(reference(t));wr.writerow([t,*total])
    rms=math.sqrt(sum((a-b)**2 for a,b in zip(actual,expected))/sum(b*b for b in expected))*100
    final=abs(actual[-1]-expected[-1])/abs(expected[-1])*100
    rec={"case":case.name,"rawFile":str(paths[0].relative_to(case)),"format":mode,"initialSnapshotCount":len(initial),
         "samples":len(data),"dtS":dt,"signedFinalForceN":actual[-1],"analyticFinalForceN":expected[-1],"normalizedRmsErrorPct":rms,
         "finalErrorPct":final,"status":"WITHIN" if rms<=5 and final<=5 else "HOLD_DIFFERENCE",
         "scope":"laminar transient stationary-wall viscous force only; no turbulent or structural qualification"}
    print(json.dumps(rec));receipts.append(rec)
assert len(receipts)==3
(root/"startup-force-comparison.json").write_text(json.dumps(receipts,indent=2))
