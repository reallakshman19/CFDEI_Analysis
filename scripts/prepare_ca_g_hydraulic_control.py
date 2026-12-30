"""Independent single-liquid source-geometry hydraulic controls; not a cavitation validation.
Geometry: Jahangir et al. 2018 DOI 10.1016/j.ijmultiphaseflow.2018.04.019 Fig.1/§2.1.
Source Q and liquid temperature: CC0 DOI 10.4121/uuid:a8a8eecd-c9ac-4699-b01d-98f3393713c9.
Use source flow for the re-entrant case, but no measured single-liquid K is available.
"""
import json, math, pathlib, re, sys, hashlib
p=pathlib.Path(sys.argv[1]); tier=sys.argv[2]
r=json.loads((p/"venturiBenchmark.json").read_text())
assert r["regime"]=="reentrant" and r["sourcePressureProxy"]["targetQm3s"]==.002948
configs={"10D_short":(10,False,4,2,1),"10D_full":(10,True,4,2,1),"40D_coarse":(40,True,4,2,1),"40D_medium":(40,True,6,3,1.5),"40D_fine":(40,True,8,4,2),"40D_medium_long":(40,True,6,3,1.5),"40D_wall1":(40,True,8,8,2),"40D_wall2":(40,True,8,12,3),"40D_guard10":(40,True,8,10,3),"40D_guard12":(40,True,8,10,3),"40D_guard18":(40,True,8,10,3)}
entrance,full,section,radial,scale=configs[tier]
iterations={"40D_medium_long":3000,"40D_wall1":1800,"40D_wall2":1800,"40D_guard10":1800,"40D_guard12":1800,"40D_guard18":1800}.get(tier,1200)
wallGrading={"40D_wall1":.15,"40D_wall2":.03,"40D_guard10":.10,"40D_guard12":.12,"40D_guard18":.18}.get(tier,1.)
mfile=p/"system/blockMeshDict";m=mfile.read_text()
points=re.findall(r"\(([-+\d.eE]+) ([-+\d.eE]+) ([-+\d.eE]+)\)",m.split("vertices (",1)[1].split("); blocks",1)[0]);assert len(points)==40
x0,x1,x3,x4=[points[i][0] for i in (0,8,24,32)]
newx0=float(x1)-entrance*.05;newx4=float(x3)+1.4 if full else .73
for old,new in [(x0,newx0),(x4,newx4)]:
 m,n=re.subn(r"\("+re.escape(old)+r"(?= )","("+format(new,".14g"),m);assert n==12
blocks=list(re.finditer(r"hex \(([^)]+)\) \((\d+) (\d+) (\d+)\)",m));assert len(blocks)==20
counts=[]
for i,b in reversed(list(enumerate(blocks))):
 g=i//5
 axial=[round(entrance*.05/.005376344086),round(9*scale),round(22*scale),round((newx4-float(x3))/.005357142857)][g]
 c1=section if i%5==0 else radial;c2=section
 counts.append(c1*c2*axial);m=m[:b.start()]+f"hex ({b[1]}) ({c1} {c2} {axial})"+m[b.end():]
if wallGrading!=1:
 blocks=list(re.finditer(r"hex \(([^)]+)\) \((\d+) (\d+) (\d+)\) simpleGrading \(1 1 1\)",m))
 assert len(blocks)==20
 for i,b in reversed(list(enumerate(blocks))):
  if i%5:m=m[:b.start()]+b[0].replace("simpleGrading (1 1 1)",f"simpleGrading ({wallGrading} 1 1)")+m[b.end():]
mfile.write_text(m)
def header(obj,cls="dictionary",loc="system"):
 return f'FoamFile {{version 2.0; format ascii; class {cls}; location "{loc}"; object {obj};}}\n'
nu=r["sourcePressureProxy"]["kinematicViscosityM2sApprox"]
(p/"constant/transportProperties").write_text(header("transportProperties",loc="constant")+f"transportModel Newtonian; nu [0 2 -1 0 0 0 0] {nu};\n")
(p/"constant/turbulenceProperties").write_text(header("turbulenceProperties",loc="constant")+"simulationType RAS; RAS {RASModel kOmegaSST; turbulence on; printCoeffs on;}\n")
(p/"0/p").write_text(header("p","volScalarField","0")+"dimensions [0 2 -2 0 0 0 0]; internalField uniform 0; boundaryField {inlet {type zeroGradient;} outlet {type fixedValue; value uniform 0;} walls {type zeroGradient;}}\n")
for f in (p/"0/p_rgh",p/"0/alpha.water"):f.unlink(missing_ok=True)
(p/"system/fvSchemes").write_text(header("fvSchemes")+"""ddtSchemes {default steadyState;} gradSchemes {default Gauss linear;}
divSchemes {default none; div(phi,U) bounded Gauss linearUpwind grad(U); div(phi,k) bounded Gauss upwind; div(phi,omega) bounded Gauss upwind; div((nuEff*dev2(T(grad(U))))) Gauss linear;}
laplacianSchemes {default Gauss linear corrected;} interpolationSchemes {default linear;} snGradSchemes {default corrected;} wallDist {method meshWave;}""")
(p/"system/fvSolution").write_text(header("fvSolution")+"""solvers {p {solver GAMG; tolerance 1e-10; relTol 0.01; smoother GaussSeidel;} "(U|k|omega)" {solver smoothSolver; smoother symGaussSeidel; tolerance 1e-10; relTol 0.1;}}
SIMPLE {nNonOrthogonalCorrectors 1; consistent yes;}
relaxationFactors {fields {p 0.3;} equations {U 0.5; k 0.5; omega 0.5;}}""")
mon="""yPlus {type yPlus; libs (fieldFunctionObjects); writeControl timeStep; writeInterval 20; log false;}
wallTaps {type patchProbes; libs (sampling); patch walls; fields (p); writeControl timeStep; writeInterval 20; probeLocations ((-0.31 0 0.025) (0.73 0 0.025));}
"""
locations=[]
for x in (0.0,.003,.006,.012,.025,.06,.10):
 radius=.008335+(.025-.008335)*x/float(x3)
 locations.append(f"({x} 0 {radius})")
mon+="throatWall {type patchProbes; libs (sampling); patch walls; fields (p); writeControl timeStep; writeInterval 20; probeLocations ("+" ".join(locations)+");}\n"
for name,x in [("P1",-0.31),("P2",.73),("Throat",0.0002)]:
 if name=="P2" and not full:
  region="regionType patch; name outlet;"
 else:
  region=f"regionType sampledSurface; name {name}plane; sampledSurfaceDict {{type cuttingPlane; planeType pointAndNormal; pointAndNormalDict {{point ({x} 0 0); normal (1 0 0);}} interpolate true;}}"
 mon+=f"{name} {{type surfaceFieldValue; libs (fieldFunctionObjects); writeControl timeStep; writeInterval 20; log false; {region} operation areaAverage; fields (p); writeFields false;}}\n"
for name,patch in [("InletFlux","inlet"),("OutletFlux","outlet")]:
 mon+=f"{name} {{type surfaceFieldValue; libs (fieldFunctionObjects); writeControl timeStep; writeInterval 20; log false; regionType patch; name {patch}; operation sum; fields (phi); writeFields false;}}\n"
(p/"system/controlDict").write_text(header("controlDict")+"application simpleFoam; startFrom startTime; startTime 0; stopAt endTime; endTime "+str(iterations)+"; deltaT 1; writeControl timeStep; writeInterval "+str(iterations)+"; purgeWrite 1; writeFormat ascii; writePrecision 12; writeCompression off; runTimeModifiable false; functions {\n"+mon+"}\n")
record={"tier":tier,"iterations":iterations,"wallGrading":wallGrading,"cells":sum(counts),"entranceDiameters":entrance,"outletXM":newx4,"P2Interior":full,"sectionCells":section,"radialCells":radial,"Qm3s":.002948,"rhoKgM3":998.3,"nuM2s":nu,"sourceKReentrant":r["sourcePressureProxy"]["measurement"]["K"],"sourceScope":"Single-liquid steady SST diagnostic; no measured liquid-only loss reference. Pressure datum arbitrary; recovery expansion omitted. P2 wall tap invalid for 10D_short; report plane only. No cavitation coefficients fitted.","sourceDoi":"10.1016/j.ijmultiphaseflow.2018.04.019","geometrySha256":hashlib.sha256(mfile.read_bytes()).hexdigest()}
(p/"hydraulicControl.json").write_text(json.dumps(record,indent=2));print(json.dumps(record))
