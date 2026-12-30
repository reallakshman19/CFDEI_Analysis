"""Conforming Tet10 synthetic double-filleted T-joint. No external model or weld code.
Explicit 45-degree solid fillet volumes; exact physical base-side toe and gauge nodes.
"""
import csv,json,math,pathlib,sys,collections,itertools
out=pathlib.Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
def write(p,rows):
 with p.open("w",newline="") as f:csv.writer(f).writerows(rows)
def cross(a,b):return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
def d(a,b):return tuple(x-y for x,y in zip(a,b))
def dot(a,b):return sum(x*y for x,y in zip(a,b))
# Coordinates in mm; x cross section, y extrusion, z vertical. All grid units integer half mm.
for h,ny in [(2,2),(1,2),(.5,4)]:
 tag=str(h).replace(".","p");folder=out/("fillet_h"+tag);folder.mkdir(exist_ok=True)
 nx=round(28/h);nz=round(16/h);dy=4/ny
 def xy(i,k):return (-14+i*h,k*h)
 def inside(x,z):
  return z<=4+1e-10 or abs(x)<=2+1e-10 or (z>=4-1e-10 and abs(x)>=2-1e-10 and abs(x)+z<=10+1e-10)
 tris=[]
 for i in range(nx):
  for k in range(nz):
   a,b,c,d0=(i,k),(i+1,k),(i+1,k+1),(i,k+1)
   # Diagonal follows each fillet slope. Shared square boundaries always conforming.
   candidates=[(a,b,d0),(b,c,d0)] if xy(i,k)[0]>=0 else [(a,b,c),(a,c,d0)]
   for t in candidates:
    pos=[xy(*v) for v in t];x=sum(v[0] for v in pos)/3;z=sum(v[1] for v in pos)/3
    if inside(x,z):tris.append(tuple(sorted(t)))
 p=[];vid={};tets=[];volume=0.
 def node(i,j,k):
  key=(i,j,k)
  if key not in vid:vid[key]=len(p);p.append(((-14+i*h)*1e-3,(-2+j*dy)*1e-3,k*h*1e-3))
  return vid[key]
 for j in range(ny):
  for tri in tris:
   a,b,c=[node(i,j,k) for i,k in tri];A,B,C=[node(i,j+1,k) for i,k in tri]
   for tet in [(a,b,c,C),(a,b,B,C),(a,A,B,C)]:
    tet=list(tet);x0,x1,x2,x3=[p[i] for i in tet];det=dot(d(x1,x0),cross(d(x2,x0),d(x3,x0)))
    assert abs(det)>1e-24
    if det<0:tet[1],tet[2]=tet[2],tet[1]
    volume+=abs(det)/6;tets.append(tet)
 # Native Tet10 order 01,12,20,03,23,13 (CalculiX last two reversed).
 mids={};conn=[]
 def mid(a,b):
  key=tuple(sorted((a,b)))
  if key not in mids:mids[key]=len(p);p.append(tuple((x+y)/2 for x,y in zip(p[a],p[b])))
  return mids[key]
 for a,b,c,d0 in tets:conn.append([a,b,c,d0,mid(a,b),mid(b,c),mid(c,a),mid(a,d0),mid(c,d0),mid(b,d0)])
 exact=(28*4+4*12+4*4)*4*1e-9
 assert abs(volume-exact)<1e-12,(h,volume,exact)
 ff=collections.defaultdict(list)
 for t in conn:
  for lf in [(0,2,1,6,5,4),(0,1,3,4,9,7),(1,2,3,5,8,9),(2,0,3,6,7,8)]:
   face=[t[i] for i in lf];ff[tuple(sorted(face[:3]))].append(face)
 assert all(len(v)<=2 for v in ff.values())
 top=[v[0] for v in ff.values() if len(v)==1 and all(abs(p[i][2]-.016)<1e-12 for i in v[0])]
 area=sum(math.hypot(*cross(d(p[t[1]],p[t[0]]),d(p[t[2]],p[t[0]])))/2 for t in top)
 assert abs(area-.004*.004)<1e-12
 fixed=[i for i,v in enumerate(p) if abs(abs(v[0])-.014)<1e-12]
 gauges=[]
 for dist in [.002,.004]:
  pos=(.006+dist,0.,.004);ids=[i for i,v in enumerate(p) if math.dist(v,pos)<1e-12];assert len(ids)==1,(h,pos,ids);gauges.append([ids[0],dist,*pos])
 write(folder/"coords.csv",p);write(folder/"conn.csv",conn);write(folder/"top-tri6.csv",top);write(folder/"fixed.csv",[[i] for i in fixed]);write(folder/"gauges.csv",gauges)
 info={"meshH_mm":h,"yElements":ny,"nodes":len(p),"tet10":len(conn),"volumeM3":volume,"exactVolumeM3":exact,"topAreaM2":area,"fixedNodes":len(fixed),"gaugePositionsM":[r[2:] for r in gauges],"toePositionM":[.006,0,.004],"wallThicknessM":.004,"material":{"E":200e9,"nu":.3,"rho":7850},"loadN":100,"scope":"Synthetic complete same-material fused double-fillet geometry; sharp toe, no actual weld metallurgy or code category. Far base ends fixed, web top transverse load."}
 (folder/"mesh-receipt.json").write_text(json.dumps(info,indent=2));print(info)
