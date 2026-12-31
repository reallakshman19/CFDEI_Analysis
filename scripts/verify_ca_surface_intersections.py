"""Independent emitted STL narrow-phase proper-crossing and coplanar-overlap control.
Shared endpoints/edges are not crossings. This is a floating-point diagnostic, not CAD-FVM authority.
"""
import numpy as np,glob,re,json,sys
eps=1e-10
def stl(path):
 p=np.array([tuple(map(float,a)) for a in re.findall(r'vertex\s+(\S+)\s+(\S+)\s+(\S+)',open(path).read())]).reshape(-1,3,3)
 return p
def coplanar_area(a,b,axis):
 a=np.delete(a,axis,axis=1);b=np.delete(b,axis,axis=1)
 def cross(x,y):return x[0]*y[1]-x[1]*y[0]
 sign=1 if cross(b[1]-b[0],b[2]-b[0])>=0 else -1
 poly=list(a)
 for i in range(3):
  c,d=b[i],b[(i+1)%3];new=[]
  if not poly:return 0
  for j,p in enumerate(poly):
   q=poly[(j+1)%len(poly)];fp=sign*cross(d-c,p-c);fq=sign*cross(d-c,q-c)
   if fp>=-1e-13:new.append(p)
   if (fp>=-1e-13)!=(fq>=-1e-13) and abs(fp-fq)>1e-18:new.append(p+(q-p)*(fp/(fp-fq)))
  poly=new
 return abs(sum(cross(poly[i],poly[(i+1)%len(poly)]) for i in range(len(poly))))/2 if len(poly)>2 else 0
def edgehit(a,b,n,shared):
 d=(a-b[0])@n
 for i in range(3):
  j=(i+1)%3;p,q=a[i],a[j];x,y=d[i],d[j]
  if abs(x-y)<1e-13 or (x>eps and y>eps) or (x<-eps and y<-eps):continue
  t=x/(x-y)
  if t< -eps or t>1+eps:continue
  hit=p+t*(q-p)
  e0=b[1]-b[0];e1=b[2]-b[0];z=hit-b[0]
  s00=e0@e0;s01=e0@e1;s11=e1@e1;z0=z@e0;z1=z@e1;D=s00*s11-s01*s01
  u=(s11*z0-s01*z1)/D;v=(s00*z1-s01*z0)/D
  if u>=-1e-8 and v>=-1e-8 and u+v<=1+1e-8 and not any(np.linalg.norm(hit-x)<1e-8 for x in shared):return hit
 return None
def intersections(T):
 lo=T.min(axis=1);hi=T.max(axis=1);norm=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]);norm/=np.linalg.norm(norm,axis=1)[:,None];hits=[]
 for i,a in enumerate(T):
  candidates=np.flatnonzero((np.arange(len(T))>i)&np.all(hi>=lo[i]-eps,axis=1)&np.all(lo<=hi[i]+eps,axis=1))
  for j in candidates:
   b=T[j];shared=[x for x in a if np.any(np.linalg.norm(b-x,axis=1)<1e-9)]
   dn=abs(norm[i]@norm[j])
   # Coplanar overlap needs testing even for a shared edge; shared boundary alone has zero area.
   if dn>1-1e-10 and np.max(np.abs((a-b[0])@norm[j]))<eps:
    area=coplanar_area(a,b,np.argmax(np.abs(norm[i])))
    if area>1e-12:hits.append((i,int(j),"coplanar",area))
   elif len(shared)<2:
    h=edgehit(a,b,norm[j],shared)
    if h is None:h=edgehit(b,a,norm[i],shared)
    if h is not None:hits.append((i,int(j),"cross",h.tolist()))
 return hits
# Independently constructed shared-vertex/edge, proper piercing and coplanar overlap controls.
a=[[0.,0.,0.],[1.,0.,0.],[0.,1.,0.]]
assert not intersections(np.array([a,[[1.,0.,0.],[0.,0.,0.],[0.,-1.,0.]]]))
assert not intersections(np.array([a,[[1.,0.,0.],[1.,1.,1.],[1.,-1.,1.]]]))
assert intersections(np.array([a,[[.25,.25,-1.],[.25,.25,1.],[.75,.25,0.]]]))
assert intersections(np.array([a,[[.2,.2,0.],[.8,.2,0.],[.2,.8,0.]]]))
assert intersections(np.array([a,[[0.,0.,0.],[1.,0.,0.],[.2,.3,0.]]]))
results=[]
for path in sorted(glob.glob(sys.argv[1]+"/surfaces/*.stl")):
 hits=intersections(stl(path))
 row={"name":path.split("/")[-1],"properIntersectionPairs":len(hits),"firstHits":hits[:10],"scope":"independent floating point narrow phase; surfaceCheck warnings remain separate"}
 print(json.dumps(row),flush=True);results.append(row)
assert len(results)==7
open(sys.argv[1]+"/independent-surface-intersections.json","w").write(json.dumps(results,indent=2))
assert all(r["properIntersectionPairs"]==0 for r in results)
