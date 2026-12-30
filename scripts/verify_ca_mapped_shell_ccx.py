"""Independent identical mapped shell topology, signed CLOAD forces/couples and clamps.
Compare full nodal displacement and force equilibrium; stresses are confirmation only,
not local weld or code qualification."""
import csv,json,math,pathlib,re,subprocess,sys
root=pathlib.Path(sys.argv[1])
def f(v):return f"{v:.12E}"
def norm(x):return math.hypot(*x)
def cross(a,b):return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
results=[]
for name in ["bodyfit_elbow_8_pressure","bodyfit_elbow_8_total","bodyfit_elbow_12_total","bodyfit_elbow_16_total"]:
 case=root/name;cfg=json.loads((case/"shell-config.json").read_text());p=cfg["node_coords"];n=len(p)//3;quad=cfg["quad_conn"];clamps=sorted(v["node_index"]+1 for v in cfg["supports"])
 deck=["*HEADING","Exact mapped wall traction + moment, synthetic midsurface/material/clamp","*NODE"]
 deck.extend(f"{i+1},"+",".join(f(x) for x in p[3*i:3*i+3]) for i in range(n))
 deck+=["*ELEMENT, TYPE=S4, ELSET=SHELL"]+[f"{i//4+1},"+",".join(str(v+1) for v in quad[i:i+4]) for i in range(0,len(quad),4)]
 deck+=["*MATERIAL,NAME=STEEL","*ELASTIC",f(cfg["youngs_modulus_pa"])+","+f(cfg["poissons_ratio"]),"*SHELL SECTION,ELSET=SHELL,MATERIAL=STEEL",f(cfg["thickness_m"]),"*BOUNDARY"]
 deck.extend(f"{i},1,6,0" for i in clamps)
 deck+=["*NSET,NSET=ALLN"]+[",".join(str(i) for i in range(j,min(n+1,j+16))) for j in range(1,n+1,16)]
 deck+=["*NSET,NSET=FIX"]+[",".join(map(str,clamps[j:j+16])) for j in range(0,len(clamps),16)]
 deck+=["*STEP","*STATIC","*CLOAD"]+[f'{a["node_index"]+1},{j+1},{f(v)}' for a in cfg["nodal_loads"] for j,v in enumerate(a["load_6dof"]) if v!=0]
 deck+=["*NODE PRINT,NSET=ALLN","U","*NODE PRINT,NSET=FIX,TOTALS=YES","RF","*END STEP"]
 (case/"case.inp").write_text("\n".join(deck)+"\n")
 with (case/"ccx.log").open("w") as log:subprocess.run(["ccx","-i","case"],cwd=case,stdout=log,stderr=subprocess.STDOUT,check=True,timeout=240)
 text=(case/"case.dat").read_text();disp=re.split(r"\n\s*forces \(",text,flags=re.I,maxsplit=1)[0];actual={}
 for line in disp.splitlines():
  a=line.split()
  if len(a)==4 and a[0].isdigit():
   try:actual[int(a[0])]=[float(v.replace("D","E")) for v in a[1:]]
   except ValueError:pass
 with (case/"native.csv").open() as file:ref={int(x["id"]):[float(x[k]) for k in ["ux","uy","uz"]] for x in csv.DictReader(file)}
 assert len(actual)==len(ref)==n,(name,len(actual),n)
 r=re.search(r"total force[^\n]*\n\s*\n\s*([^\n]+)",text,flags=re.I);assert r,name
 rf=list(map(float,r[1].replace("D","E").split()));force=[math.fsum(v["load_6dof"][k] for v in cfg["nodal_loads"]) for k in range(3)]
 moment=[math.fsum(cross(p[3*v["node_index"]:3*v["node_index"]+3],v["load_6dof"][:3])[k]+v["load_6dof"][k+3] for v in cfg["nodal_loads"]) for k in range(3)]
 balance=100*norm([x+y for x,y in zip(rf,force)])/max(norm(force),1e-30)
 rms=100*math.sqrt(sum((a-b)**2 for i in ref for a,b in zip(ref[i],actual[i]))/sum(v*v for a in actual.values() for v in a))
 umax=max(map(norm,actual.values()));nmax=max(map(norm,ref.values()));maxerr=100*abs(nmax-umax)/umax
 row={"case":name,"nodes":n,"sourceForceN":force,"sourceMomentNm":moment,"ccxReactionN":rf,"ccxForceBalancePct":balance,"nativeMaxM":nmax,"ccxMaxM":umax,"maxDispErrorPct":maxerr,"fullFieldRmsPct":rms,"status":"WITHIN_DISPLACEMENT_ONLY" if max(balance,maxerr,rms)<=5 else "HOLD_DIFFERENCE"}
 print(json.dumps(row));results.append(row)
(root/"mapped-shell-ccx-comparison.json").write_text(json.dumps(results,indent=2))
