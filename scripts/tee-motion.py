"""Enrich a HEX20 UI packet with displacement bases along header shell directors.
Usage: python tee-motion.py solid.npz field.json exported-shear.json enriched.json
The five points are the endpoints, midwall and two half-radius offsets.
Requires the tee-solid-fields.py element convention and SI basis order.
"""
from pathlib import Path
import hashlib,json,sys
import numpy as np
from itertools import product
from scipy.optimize import root
from scipy.spatial import cKDTree

mesh,field,patch,out=map(Path,sys.argv[1:])
data=json.loads(field.read_text())
if data['meshHash']!=hashlib.sha256(mesh.read_bytes()).hexdigest():
 raise ValueError('Field and solid archive must match')
d=np.load(mesh)
X=d['x'][d['q']]
U=d['U']
centres=X.mean(1)
search=cKDTree(centres)
radii=np.linalg.norm(X-centres[:,None],axis=2).max(1)
lo=X.min(1)-.0001
hi=X.max(1)+.0001
powers=np.array([p for p in product(range(3),repeat=3) if p.count(2)<=1])
local=np.array([p[::-1] for p in product([-1.,0.,1.],repeat=3) if p.count(0.)<=1])
def basis(a):return np.prod(np.array(a)[...,None,:]**powers,axis=-1)
inverse=np.linalg.inv(basis(local))
def sample(p):
 ids=np.array(search.query_ball_point(p,radii.max()+.0001),dtype=int)
 found=[]
 for i in ids[np.all((lo[ids]<=p)&(hi[ids]>=p),axis=1)]:
  y=inverse@(X[i]-p)
  a=root(lambda v:basis(v)@y,np.zeros(3),tol=1e-11).x
  if max(abs(a))>1.03 or np.linalg.norm(basis(a)@y)>1e-10:continue
  gap=np.linalg.norm(basis(np.clip(a,-1,1))@y)
  found.append((gap,int(i),basis(a)@inverse))
 if not found: raise ValueError(f'No solid cell at {p}')
 gap=min(f[0] for f in found)
 if gap>wall*.01:raise ValueError('Outside physical wall')
 keep=[v for v in found if v[0]<gap+1e-9]
 u=np.mean([np.tensordot(w,U[d['q'][i]],axes=1) for _,i,w in keep],axis=0)
 return dict(ids=[i for _,i,_ in keep],gapM=gap,basis=u.tolist())
wall=data['deck']['mesh']['headerWallMm']/1000
nodes={}
for station in json.loads(patch.read_text())['headerPatches']:
 for node in station['nodes']:
  k=str(node['id'])
  if k in nodes:continue
  p=np.array(node['p'])
  n=p.copy();n[0]=0;n/=np.linalg.norm(n)
  nodes[k]=dict(p=p.tolist(),samples=[sample(p+z*wall*n) for z in [-.5,-.25,0,.25,.5]])
if not nodes:raise ValueError('Missing header patch')
data['motion']=dict(format='header-five-SI-v1',meshHash=data['meshHash'],nodes=nodes,
 sourceHash=hashlib.sha256(patch.read_bytes()).hexdigest(),scriptHash=hashlib.sha256(Path(__file__).read_bytes()).hexdigest())
out.write_text(json.dumps(data,allow_nan=False,separators=(',',':')))
