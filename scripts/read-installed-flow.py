"""Reduce one fresh OpenFOAM case directory. Preserve signed flux and every recorded time."""
import json,hashlib,sys
from pathlib import Path
root=Path(sys.argv[1] if len(sys.argv)>1 else '.')
digest=hashlib.sha256()
def load(p):
 b=(root/p).read_bytes()
 digest.update(str(p).encode()+b'\0'+hashlib.sha256(b).digest())
 return b
spec=json.loads(load("installed-boundaries.json"))["spec"]
mesh=hashlib.sha256(load("system/blockMeshDict")).hexdigest()
def series(name):
 paths=list((root/'postProcessing'/name).glob('*/*.dat'))
 if len(paths)!=1:raise ValueError(f'{name}: expected one uninterrupted history, found {paths}')
 out={}
 for line in load(paths[0].relative_to(root)).decode().splitlines():
  if line.strip() and not line.lstrip().startswith('#'):
   t,value=map(float,line.split())
   if t in out or (out and t<=next(reversed(out))):raise ValueError(f'{name}: unordered or duplicate time')
   out[t]=value
 return out
inventory=series('inventory')
inlets=['inletWater','inletAir'] if spec.get('stratifiedSlugControl') else ['inlet']
fields={k+'_'+p:series(k+'_'+p) for p in inlets+['outlet'] for k in ('water','flow','pressure')}
if not inventory or any(times.keys()!=inventory.keys() for times in fields.values()):raise ValueError('Missing or asynchronous fields')
# Adjustable output times can move a step above the requested maximum.
# Compare to the full solver clock instead of inferring gaps from the nominal limit.
log=load("log.solve").decode().splitlines()
times=[float(line.split()[2]) for line in log if line.startswith("Time = ")]
steps=[float(line.split()[2]) for line in log if line.startswith("deltaT = ")]
if "End" not in log or times!=list(inventory) or len(times)!=len(steps):
 raise ValueError("Incomplete solve or missing solver time")
rows=[]
for dt,(t,v) in zip(steps,inventory.items()):
 def inward(k):return -sum(fields[k+'_'+p][t] for p in inlets)
 rows.append(dict(timeS=t,deltaS=dt,waterM3=v,inM3s=inward('flow'),outM3s=fields['flow_outlet'][t],
    waterInM3s=inward('water'),waterOutM3s=fields['water_outlet'][t],
    inPa=fields['pressure_'+inlets[0]][t],outPa=fields['pressure_outlet'][t]))
data=dict(spec=spec,source=spec['caseName'],digest=digest.hexdigest(),meshDigest=mesh,rows=rows)
(root/'phase-series.json').write_text(json.dumps(data,allow_nan=False))
print(len(rows),'synchronous steps',rows[0]['timeS'],rows[-1]['timeS'],mesh)
