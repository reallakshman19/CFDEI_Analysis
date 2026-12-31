"""Independent actual CalculiX C3D20R coupon, physical signed top/bottom SXX.
The synthetic clamped line represents ideal restraint only: no weld bead/notch.
Gauss numbering from CalculiX gauss.f (gauss3d2; x fastest, then y, then z).
"""
import pathlib,math,subprocess,csv,json,sys
root=pathlib.Path(sys.argv[1]);root.mkdir(exist_ok=True,parents=True)
L,W,T=.08,.02,.004;ny,nz=4,2
g=1/math.sqrt(3);gp=[(x*g,y*g,z*g) for z in [-1,1] for y in [-1,1] for x in [-1,1]]
corners=[(0,0,0),(2,0,0),(2,2,0),(0,2,0),(0,0,2),(2,0,2),(2,2,2),(0,2,2)]
edges=[(0,1),(1,2),(2,3),(3,0),(4,5),(5,6),(6,7),(7,4),(0,4),(1,5),(2,6),(3,7)]
local=corners+[tuple((a+b)//2 for a,b in zip(corners[i],corners[j])) for i,j in edges]
def f(x):return f"{x:.12E}"
def q8(x,y):
 return [.25*(1+a*x)*(1+b*y)*(a*x+b*y-1) for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]]+[.5*(1-x*x)*(1-y),.5*(1+x)*(1-y*y),.5*(1-x*x)*(1+y),.5*(1-x)*(1-y*y)]
gp3=[(-math.sqrt(3/5),5/9),(0,8/9),(math.sqrt(3/5),5/9)]
out=[]
for nx in [50,100,200]:
 dx,dy,dz=L/nx,W/ny,T/nz;nodes={};ids={};elements={};meta={}
 def node(k):
  if k not in ids:ids[k]=len(ids)+1;nodes[ids[k]]=[k[0]*dx/2,k[1]*dy/2-W/2,k[2]*dz/2-T/2]
  return ids[k]
 for i in range(nx):
  for j in range(ny):
   for k in range(nz):
    eid=len(elements)+1
    elements[eid]=[node((2*i+a,2*j+b,2*k+c)) for a,b,c in local]
    meta[eid]=(i,j,k)
 fix=[i for i,p in nodes.items() if abs(p[0])<1e-12]
 for sign in [1,-1]:
  case=root/f"solid_{nx}_{sign}";case.mkdir(exist_ok=True);loads={}
  # Q8 end-face consistent load for sigma_xx=N/A+M_y*z/I. Force and moment checked independently.
  for j in range(ny):
   for k in range(nz):
    coords=[(0,0),(2,0),(2,2),(0,2),(1,0),(2,1),(1,2),(0,1)]
    face=[ids[(2*nx,2*j+a,2*k+b)] for a,b in coords]
    for x,wx in gp3:
     for y,wy in gp3:
      z=-T/2+(k+(1+y)/2)*dz;traction=sign*(1000/(W*T)+z/(W*T**3/12))
      for nid,nv in zip(face,q8(x,y)):loads[nid]=loads.get(nid,0)+nv*traction*wx*wy*dy*dz/4
  assert abs(sum(loads.values())-sign*1000)<1e-9
  assert abs(sum(v*nodes[i][2] for i,v in loads.items())-sign)<1e-10
  deck=["*HEADING","Signed structural gauge solid coupon, ideal clamp","*NODE"]+[str(i)+","+",".join(map(f,p)) for i,p in nodes.items()]
  deck+=["*ELEMENT, TYPE=C3D20R, ELSET=SOLID"]
  for i,e in elements.items():deck.append(",".join(map(str,[i,*e[:15]]))+",");deck.append(",".join(map(str,e[15:])))
  deck+=["*MATERIAL,NAME=CONTROL","*ELASTIC","2.0E11,0.0","*SOLID SECTION,ELSET=SOLID,MATERIAL=CONTROL","*BOUNDARY"]
  deck.extend(f"{i},1,3,0" for i in fix)
  deck+=["*STEP","*STATIC","*CLOAD"]+[f"{i},1,{f(v)}" for i,v in loads.items()]+["*EL PRINT,ELSET=SOLID","S","*END STEP"]
  (case/"case.inp").write_text("\n".join(deck)+"\n")
  with (case/"ccx.log").open("w") as log:subprocess.run(["ccx","-i","case"],cwd=case,stdout=log,stderr=subprocess.STDOUT,check=True,timeout=180)
  vals={}
  for line in (case/"case.dat").read_text().splitlines():
   a=line.split()
   if len(a)==8 and a[0].isdigit() and a[1].isdigit():vals[int(a[0]),int(a[1])]=[float(v.replace("D","E")) for v in a[2:8]]
  assert len(vals)==8*len(elements),(len(vals),len(elements))
  for side,ks,z in [("TOP",nz-1,T/2),("BOTTOM",0,-T/2)]:
   expected=sign*(1000/(W*T)+z/(W*T**3/12))
   for dist in [.4*T,T]:
    picks=[]
    for eid,(i,j,k) in meta.items():
     if k!=ks or not (i*dx-1e-12<=dist<=(i+1)*dx+1e-12) or not (-W/2+j*dy-1e-12<=0<=-W/2+(j+1)*dy+1e-12):continue
     xi=2*(dist/dx-i)-1;eta=2*((W/2)/dy-j)-1;zeta=1 if side=="TOP" else -1
     # Tensor-product affine reconstruction at physical gauge position from eight GP values.
     picks.append([sum(vals[eid,k+1][comp]*(1+xi*x/(g*g))*(1+eta*y/(g*g))*(1+zeta*z0/(g*g))/8 for k,(x,y,z0) in enumerate(gp)) for comp in range(6)])
    assert picks
    tensor=[sum(v[i] for v in picks)/len(picks) for i in range(6)];value=tensor[0]
    out.append({"nx":nx,"sign":sign,"side":side,"distance_m":dist,"solid_s11_pa":value,"solid_tensor_pa":tensor,"reference_pa":expected,"solid_error_pct":100*abs(value-expected)/abs(expected),"adjacent_elements":len(picks)})
(root/"solid-weld-gauges.json").write_text(json.dumps(out,indent=2))
with (root/"native-weld-gauges.csv").open() as file:native=list(csv.DictReader(file))
for v in out:
 row=next(r for r in native if int(r["nx"])==v["nx"] and float(r["sign"])==v["sign"] and r["side"]==v["side"] and abs(float(r["distance_m"])-v["distance_m"])<1e-12)
 value=float(row["s11_pa"]);v["shell_s11_pa"]=value;v["shell_tensor_pa"]=[value,float(row["s22_pa"]),0.,float(row["t12_pa"]),0.,0.];v["shell_error_pct"]=100*abs(value-v["reference_pa"])/abs(v["reference_pa"]);v["shell_vs_solid_pct"]=100*abs(value-v["solid_s11_pa"])/abs(v["solid_s11_pa"]);v["status"]="WITHIN_SIGNED_COUPON" if max(v["shell_error_pct"],v["solid_error_pct"],v["shell_vs_solid_pct"])<=5 else "HOLD_DIFFERENCE"
 print(json.dumps(v))
(root/"signed-weld-gauge-comparison.json").write_text(json.dumps(out,indent=2))
