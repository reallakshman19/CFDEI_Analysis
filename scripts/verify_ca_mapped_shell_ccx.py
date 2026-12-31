"""Independent mapped wall-load controls. Try same-mesh S4 force/couple; retain any
rotational MPC failure. Independently solve C3D20R solid extrusion of exact fluid
interface and synthetic thickness with the same vertex forces at actual inner wall.
Compare solid midsurface edge nodes to native shell nodes. No local stress equivalence."""
import csv,json,math,pathlib,re,subprocess,sys
root=pathlib.Path(sys.argv[1])
def f(v):return f"{v:.12E}"
def norm(x):return math.hypot(*x)
def cross(a,b):return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
def setcards(name,ids):return ["*NSET,NSET="+name]+[",".join(map(str,ids[j:j+16])) for j in range(0,len(ids),16)]
def run(case,name,deck):
 (case/(name+".inp")).write_text("\n".join(deck)+"\n")
 try:
  with (case/(name+".log")).open("w") as log:
   r=subprocess.run(["ccx","-i",name],cwd=case,stdout=log,stderr=subprocess.STDOUT,timeout=360)
 except subprocess.TimeoutExpired:return None,None,{"status":"HOLD_EXECUTION","reason":"independent solve timed out after 360 s"}
 if r.returncode!=0:
  reason=[l.strip() for l in (case/(name+".log")).read_text().splitlines() if "*ERROR" in l]
  return None,None,{"status":"HOLD_EXECUTION","returncode":r.returncode,"errors":reason}
 text=(case/(name+".dat")).read_text();disp=re.split(r"\n\s*forces \(",text,flags=re.I,maxsplit=1)[0];actual={}
 for line in disp.splitlines():
  a=line.split()
  if len(a)==4 and a[0].isdigit():
   try:actual[int(a[0])]=[float(v.replace("D","E")) for v in a[1:]]
   except ValueError:pass
 r=re.search(r"total force[^\n]*\n\s*\n\s*([^\n]+)",text,flags=re.I);assert r,(case,name)
 rf=list(map(float,r[1].replace("D","E").split()));assert len(rf)==3
 return actual,rf,None
def compare(ref,actual,rf,force,fixed_load):
 assert len(actual)==len(ref)
 # CCX RF is the sum of applied forces and constraint reaction at the node.
 # Subtract exact CLOAD on the fixed node set to recover constraint reaction.
 reaction=[v-l for v,l in zip(rf,fixed_load)]
 bal=100*norm([x+y for x,y in zip(reaction,force)])/max(norm(force),1e-30)
 rms=100*math.sqrt(sum((a-b)**2 for i in ref for a,b in zip(ref[i],actual[i]))/sum(v*v for a in actual.values() for v in a))
 umax=max(map(norm,actual.values()));nmax=max(map(norm,ref.values()));maxerr=100*abs(nmax-umax)/umax
 return {"ccxExternalForceAtFixedN":rf,"appliedForceAtFixedN":fixed_load,"ccxReactionN":reaction,"ccxForceBalancePct":bal,"nativeMaxM":nmax,"ccxMaxM":umax,"maxDispErrorPct":maxerr,"fullFieldRmsPct":rms,"status":"WITHIN_DISPLACEMENT_ONLY" if max(bal,maxerr,rms)<=5 else "HOLD_DIFFERENCE"}
results=[]
for name in ["bodyfit_elbow_8_pressure","bodyfit_elbow_8_total","bodyfit_elbow_12_total","bodyfit_elbow_16_total"]:
 case=root/name;cfg=json.loads((case/"shell-config.json").read_text());p=cfg["node_coords"];n=len(p)//3;quad=cfg["quad_conn"];clamps=sorted(v["node_index"]+1 for v in cfg["supports"])
 with (case/"native.csv").open() as file:ref={int(x["id"]):[float(x[k]) for k in ["ux","uy","uz"]] for x in csv.DictReader(file)}
 force=[math.fsum(v["load_6dof"][k] for v in cfg["nodal_loads"]) for k in range(3)]
 moment=[math.fsum(cross(p[3*v["node_index"]:3*v["node_index"]+3],v["load_6dof"][:3])[k]+v["load_6dof"][k+3] for v in cfg["nodal_loads"]) for k in range(3)]
 material=["*MATERIAL,NAME=STEEL","*ELASTIC",f(cfg["youngs_modulus_pa"])+","+f(cfg["poissons_ratio"])]
 deck=["*HEADING","Exact mapped wall traction + moment, synthetic midsurface/material/clamp","*NODE"]
 deck.extend(f"{i+1},"+",".join(f(x) for x in p[3*i:3*i+3]) for i in range(n))
 deck+=["*ELEMENT, TYPE=S4, ELSET=SHELL"]+[f"{i//4+1},"+",".join(str(v+1) for v in quad[i:i+4]) for i in range(0,len(quad),4)]
 deck+=material+["*SHELL SECTION,ELSET=SHELL,MATERIAL=STEEL",f(cfg["thickness_m"]),"*BOUNDARY"]
 deck.extend(f"{i},1,6,0" for i in clamps);deck+=setcards("ALLN",list(range(1,n+1)))+setcards("FIX",clamps)
 deck+=["*STEP","*STATIC","*CLOAD"]+[f'{a["node_index"]+1},{j+1},{f(v)}' for a in cfg["nodal_loads"] for j,v in enumerate(a["load_6dof"]) if v!=0]
 deck+=["*NODE PRINT,NSET=ALLN","U","*NODE PRINT,NSET=FIX,TOTALS=YES","RF","*END STEP"]
 fixed_load=[math.fsum(v["load_6dof"][k] for v in cfg["nodal_loads"] if v["node_index"]+1 in clamps) for k in range(3)]
 actual,rf,hold=run(case,"shell",deck);shell=hold or compare(ref,actual,rf,force,fixed_load)
 print(json.dumps({"case":name,"reference":"S4","result":shell}),flush=True)
 # Independent physical solid representation: thickness direction is explicit in the
 # source→target paired geometry. Mid-surface nodes are actual thickness-edge midsides.
 source=json.loads((case/"source.json").read_text());nodeids=json.loads((case/"node-ids.json").read_text());source_by_id={v["id"]:v["positionM"] for v in source["sourceVertices"]};target_by_id={v["id"]:v["sourceVertexId"] for v in source["targetNodes"]}
 nodes={};inner=[];outer=[];mid=[];fixed=set()
 def new(pos):
  i=len(nodes)+1;nodes[i]=pos;return i
 for i,id in enumerate(nodeids):
  pi=source_by_id[target_by_id[id]];pm=p[3*i:3*i+3];po=[2*b-a for a,b in zip(pi,pm)]
  inner.append(new(pi));outer.append(new(po));mid.append(new(pm))
  if i+1 in clamps:fixed.update([inner[-1],outer[-1],mid[-1]])
 edge_nodes={}
 def edge(i,j):
  key=tuple(sorted((i,j)))
  if key not in edge_nodes:
   edge_nodes[key]=new([(a+b)/2 for a,b in zip(nodes[i],nodes[j])])
   if i in fixed and j in fixed:fixed.add(edge_nodes[key])
  return edge_nodes[key]
 elems=[]
 for q in (quad[i:i+4] for i in range(0,len(quad),4)):
  a=[inner[i] for i in q];b=[outer[i] for i in q]
  ea=[edge(a[i],a[(i+1)%4]) for i in range(4)];eb=[edge(b[i],b[(i+1)%4]) for i in range(4)]
  elems.append(a+b+ea+eb+[mid[i] for i in q])
 # Same force at original real inner-surface point, no invented rotational constraints.
 force_at=[v["load_6dof"][:3] for v in cfg["nodal_loads"]]
 solid_moment=[math.fsum(cross(nodes[inner[i]],v)[k] for i,v in enumerate(force_at)) for k in range(3)]
 assert norm([x-y for x,y in zip(moment,solid_moment)])<1e-10
 deck=["*HEADING","Actual wall forces on exact inner surface; C3D20R solid synthetic thickness","*NODE"]+[str(i)+","+",".join(map(f,v)) for i,v in nodes.items()]
 deck+=["*ELEMENT,TYPE=C3D20R,ELSET=SOLID"]
 for i,e in enumerate(elems):deck.append(",".join(map(str,[i+1,*e[:15]]))+",");deck.append(",".join(map(str,e[15:])))
 deck+=material+["*SOLID SECTION,ELSET=SOLID,MATERIAL=STEEL","*BOUNDARY"]+[f"{i},1,3,0" for i in sorted(fixed)]
 deck+=setcards("MID",mid)+setcards("FIX",sorted(fixed))+["*STEP","*STATIC","*CLOAD"]
 deck += [f"{inner[i]},{j+1},{f(v)}" for i,a in enumerate(force_at) for j,v in enumerate(a) if v!=0]
 deck+=["*NODE PRINT,NSET=MID","U","*NODE PRINT,NSET=FIX,TOTALS=YES","RF","*END STEP"]
 actual,rf,hold=run(case,"solid",deck);solid=hold or compare(ref,{i+1:actual[k] for i,k in enumerate(mid)},rf,force,fixed_load)
 row={"case":name,"shellNodes":n,"solidNodes":len(nodes),"solidElements":len(elems),"sourceForceN":force,"sourceMomentNm":moment,"solidAppliedMomentNm":solid_moment,"independentS4":shell,"independentSolidC3D20R":solid,
 "scope":"Actual inner wall vertex forces and synthetic shell midsurface/solid thickness; C3D20R midsurface displacement, no independent stress or fatigue claim."}
 if actual is not None:
  refined_dir=root/(name+"_refined");refined_config=json.loads((refined_dir/"shell-config.json").read_text())
  # Same source loads, same original positions, only structural subdivision.
  assert refined_config["node_coords"][:3*n]==p and refined_config["nodal_loads"]==cfg["nodal_loads"]
  with (refined_dir/"native.csv").open() as file:refined={int(x["id"]):[float(x[k]) for k in ["ux","uy","uz"]] for x in csv.DictReader(file) if int(x["id"])<=n}
  row["structuralRefinementVsFixedSolid"]=compare(refined,{i+1:actual[k] for i,k in enumerate(mid)},rf,force,fixed_load)
  row["structuralRefinementVsFixedSolid"]["refinedNodes"]=len(refined_config["node_coords"])//3
 print(json.dumps(row),flush=True);results.append(row)
 (root/"mapped-shell-ccx-comparison.json").write_text(json.dumps(results,indent=2))
assert len(results)==4
