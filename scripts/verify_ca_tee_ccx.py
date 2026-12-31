"""Generate and execute independent CalculiX S4 decks from actual authored native mesh receipts.
Equivalent signed axial branch load and restraints, no pressure or end-cap assumptions.
"""
import csv,pathlib,sys,subprocess,re,json,math
root=pathlib.Path(sys.argv[1])
def rows(p):
 with p.open() as f:return list(csv.DictReader(f))
def ccx_number(v):
 # CalculiX input uses a 20-character real field. Rust receipts retain 17 decimals;
 # explicitly project to a representable scientific token without materially changing geometry.
 value=float(v); token=f"{value:.12E}"
 assert len(token)<=20 and math.isclose(float(token),value,rel_tol=1e-12,abs_tol=1e-18),(v,token)
 return token
def vector_sub(a,b):return [x-y for x,y in zip(a,b)]
def cross(a,b):return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
def quality(nodes,elements):
 points={int(n["id"]):list(map(float,(n["x"],n["y"],n["z"]))) for n in nodes}; angles=[];aspect=[]
 for e in elements:
  a,b,c,d=[points[int(e[k])] for k in ("n1","n2","n3","n4")]
  n1,n2=cross(vector_sub(b,a),vector_sub(c,a)),cross(vector_sub(c,a),vector_sub(d,a))
  cosine=sum(x*y for x,y in zip(n1,n2))/(math.hypot(*n1)*math.hypot(*n2))
  angles.append(math.degrees(math.acos(max(-1,min(1,cosine)))))
  lengths=[math.dist(a,b),math.dist(b,c),math.dist(c,d),math.dist(d,a)];aspect.append(max(lengths)/min(lengths))
 angles.sort();aspect.sort()
 return {"warpageMaxDeg":max(angles),"warpageP95Deg":angles[math.ceil(.95*len(angles))-1],"warpageAbove20":sum(x>20 for x in angles),"aspectMax":max(aspect)}
results=[]
for case in sorted(root.glob("tee_*")):
 nodes=rows(case/"nodes.csv");elements=rows(case/"elements.csv");bc=rows(case/"constraints.csv");loads=rows(case/"loads.csv")
 tips={int(x["node"]) for x in loads};fixed={int(x["node"]) for x in bc}
 ref={int(x["id"]):[float(x[k]) for k in ("ux","uy","uz")] for x in rows(case/"native_displacements.csv")}
 assert abs(sum(float(x["value"]) for x in loads)-1000)<1e-8
 assert {round(float(x["thickness_m"]),9) for x in elements}=={.00953}
 deck=["*HEADING","CA-B07 exact same mesh branch axial flexibility","*NODE"]+[",".join([x["id"],*(ccx_number(x[k]) for k in ("x","y","z"))]) for x in nodes]
 deck+=["*ELEMENT, TYPE=S4, ELSET=TEE"]+[",".join(x[k] for k in ("id","n1","n2","n3","n4")) for x in elements]
 deck+=["*MATERIAL, NAME=STEEL","*ELASTIC","2.0E11,0.3","*SHELL SECTION, ELSET=TEE, MATERIAL=STEEL","0.00953","*BOUNDARY"]+[f'{x["node"]},{x["dof"]},{x["dof"]},0' for x in bc]
 deck+=["*NSET,NSET=ALLN"]+[",".join(x["id"] for x in nodes[i:i+16]) for i in range(0,len(nodes),16)]
 fixed_ids=sorted(fixed);deck+=["*NSET,NSET=FIX"]+[",".join(map(str,fixed_ids[i:i+16])) for i in range(0,len(fixed_ids),16)]
 deck+=["*STEP","*STATIC","*CLOAD"]+[",".join([x["node"],x["dof"],ccx_number(x["value"])]) for x in loads]
 deck+=["*NODE PRINT,NSET=ALLN","U","*NODE PRINT,NSET=FIX,TOTALS=YES","RF","*END STEP"]
 (case/"case.inp").write_text("\n".join(deck)+"\n")
 with (case/"ccx.log").open("w") as f:subprocess.run(["ccx","-i","case"],cwd=case,stdout=f,stderr=subprocess.STDOUT,check=True,timeout=180)
 dat=(case/"case.dat").read_text();blocks=re.split(r"\n\s*forces \(.*?\)",dat,flags=re.I,maxsplit=1);disp=blocks[0]
 vals={}
 for line in disp.splitlines():
  parts=line.split()
  if len(parts)==4 and parts[0].isdigit():
   try:vals[int(parts[0])]=[float(x.replace("D","E")) for x in parts[1:]]
   except ValueError:pass
 assert len(vals)==len(ref),(case.name,len(vals),len(ref))
 native_tip=sum(ref[i][1] for i in tips)/len(tips);ccx_tip=sum(vals[i][1] for i in tips)/len(tips)
 rel=100*abs(native_tip-ccx_tip)/abs(ccx_tip)
 rms=100*math.sqrt(sum((a-b)**2 for i in ref for a,b in zip(ref[i],vals[i]))/sum(b*b for x in vals.values() for b in x))
 reaction=re.search(r"total force[^\n]*\n\s*\n\s*([^\n]+)",dat,flags=re.I)
 assert reaction is not None,case.name
 rf=[float(x) for x in reaction.group(1).split()]
 assert len(rf)==3 and abs(rf[1]+1000)<1,(case.name,rf)
 out={"meshQuality":quality(nodes,elements),"ccxSignedReactionN":rf,"case":case.name,"nativeTipUyM":native_tip,"ccxTipUyM":ccx_tip,"tipErrorPct":rel,"nodalDisplacementRmsPct":rms,"sameMesh":True,"method":"native MITC4 vs CalculiX S4, signed axial branch load","status":"WITHIN" if rel<=5 and rms<=5 else "HOLD_DIFFERENCE"}
 print(json.dumps(out));results.append(out)
assert len(results)==8
(root/"tee-ccx-comparison.json").write_text(json.dumps(results,indent=2))
# Every difference is retained. Execution success is not numerical qualification; explicit case-status ledger governs adoption.
