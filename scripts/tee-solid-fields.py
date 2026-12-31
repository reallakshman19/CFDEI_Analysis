"""Package HEX20 basis displacements in SI for the signed comparison UI.
Run with mesh.npz, gauge geometry JSON and output path. U[node,xyz,load]
uses 1 MPa bore pressure and three +500 Nm right-handed couples.
The solution producer must use the geometry, restraints and loads of the deck.
"""
import hashlib,json,sys
from pathlib import Path
import numpy as np
path,geometry,out=map(Path,sys.argv[1:])
doc=json.loads(geometry.read_text())
assert doc['meshHash']==hashlib.sha256(path.read_bytes()).hexdigest()
z=np.load(path)
rows=[];ids=set()
for a in doc['rows']:
 r={k:v for k,v in a.items() if k not in ('inner','outer')}
 for f in ['inner','outer']:ids.update(r[f+'Elements'])
 rows.append(r)
x,u,qmap=z['x'],z['U'],z['q']
cells={i:dict(x=x[q].tolist(),u=u[q].tolist()) for i in sorted(ids) for q in [qmap[i]]}
d=doc['deck'].copy()
for k in ('internalPressurePa','branchMomentNm'):del d[k]
out.write_text(json.dumps(dict(format='HEX20-SI-bore-MPa-500Nm-v1',deck=d,meshHash=doc['meshHash'],
 digest=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),rows=rows,cells=cells),separators=(',',':')))
