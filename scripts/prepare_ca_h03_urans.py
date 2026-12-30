"""Restart a quality-checked actual single-liquid steady checkpoint as physical time 0.
Fixed mesh and explicit time steps; no source coefficient tuning."""
import hashlib,json,math,pathlib,re,shutil,sys
p=pathlib.Path(sys.argv[1]);dt=float(sys.argv[2]);r=json.loads((p/"hydraulicControl.json").read_text())
assert dt in (.0001,.00005) and r["tier"] in ("40D_wall1","40D_guard10")
assert hashlib.sha256((p/"system/blockMeshDict").read_bytes()).hexdigest()==r["geometrySha256"]
assert "Mesh OK" in (p/"log.checkMesh").read_text() and re.search(r"(?m)^End\s*$",(p/"log.simpleFoam").read_text())
steady=p/str(r["iterations"]);assert all((steady/k).is_file() for k in ("p","U","omega","k","nut"))
assert not (p/"steady-initial0").exists()
for n in ("controlDict","fvSchemes","fvSolution"):shutil.copyfile(p/"system"/n,p/"system"/(n+".steady"))
(p/"0").rename(p/"steady-initial0")
(p/"0").mkdir()
for f in steady.iterdir():
 if f.is_file():shutil.copyfile(f,p/"0"/f.name)
hashes={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in steady.iterdir() if f.is_file()}
for f in (p/"0").iterdir():
 if f.is_file():
  data=f.read_text()
  data=re.sub(r'(location\s+)"?'+str(r["iterations"])+r'"?;',r'\g<1>"0";',data,count=1)
  f.write_text(data)
steady.rename(p/"steady-final")
if (p/"postProcessing").exists():(p/"postProcessing").rename(p/"steady-postProcessing")
def header(obj):return f'FoamFile {{version 2.0; format ascii; class dictionary; location "system"; object {obj};}}\n'
ctrl=(p/"system/controlDict.steady").read_text()
mon=ctrl.split("functions {",1)[1].rsplit("}",1)[0]
stride=round(.002/dt);mon=mon.replace("writeInterval 20",f"writeInterval {stride}")
# Separate diagnostics, existing physical pressure taps kept unchanged.
mon+="\nwallShearStress {type wallShearStress; libs (fieldFunctionObjects); patches (walls); writeControl timeStep; writeInterval "+str(stride)+";}\n"
diffuserEnd=r["outletXM"]-1.4
zoneXs=[0,.003,.025,.06,.10,.73]
zonePoints=[(x,0,.008335+(.025-.008335)*x/diffuserEnd if x<diffuserEnd else .025) for x in zoneXs]
mon+="zoneWall {type patchProbes; libs (sampling); patch walls; fields (yPlus wallShearStress); writeControl timeStep; writeInterval "+str(stride)+"; probeLocations ("+" ".join("("+ " ".join(map(str,point))+")" for point in zonePoints)+");}\n"
(p/"system/controlDict").write_text(header("controlDict")+f"application pimpleFoam; startFrom startTime; startTime 0; stopAt endTime; endTime 0.6; deltaT {dt}; adjustTimeStep no; writeControl adjustableRunTime; writeInterval 0.2; purgeWrite 1; writeFormat ascii; writePrecision 12; writeCompression off; runTimeModifiable false; functions {{\n{mon}\n}}\n")
(p/"system/fvSchemes").write_text(header("fvSchemes")+"""ddtSchemes {default backward;} gradSchemes {default Gauss linear;}
divSchemes {default none; div(phi,U) Gauss linearUpwind grad(U); div(phi,k) Gauss upwind; div(phi,omega) Gauss upwind; div((nuEff*dev2(T(grad(U))))) Gauss linear;}
laplacianSchemes {default Gauss linear corrected;} interpolationSchemes {default linear;} snGradSchemes {default corrected;} wallDist {method meshWave;}""")
(p/"system/fvSolution").write_text(header("fvSolution")+"""solvers {p {solver GAMG; tolerance 1e-10; relTol 0.01; smoother GaussSeidel;} pFinal {$p; relTol 0;} "(U|k|omega)" {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-10; relTol 0.1;} "(U|k|omega)Final" {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-10; relTol 0;}}
PIMPLE {nOuterCorrectors 2; nCorrectors 2; nNonOrthogonalCorrectors 1; momentumPredictor yes;}""")
(p/"uransControl.json").write_text(json.dumps({**r,"dtS":dt,"endTimeS":.6,"sampleIntervalS":.002,"zoneProbeLocationsM":zonePoints,"checkpointIterations":r["iterations"],"checkpointSHA256":hashes,"postStartupWindowsS":[[.3,.4],[.4,.5],[.5,.6]],"physicalQualification":"HOLD_NO_MEASURED_LIQUID_ONLY_K_AND_UNMATCHED_RECOVERY_EXPANSION","initialization":"actual same mesh steady field, iteration label reset to physical t=0"},indent=2))
print("URANS prepared",r["tier"],dt)
