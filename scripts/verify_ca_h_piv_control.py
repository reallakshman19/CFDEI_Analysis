"""Verify actual sampled flow controls. Iterations, not physical time.
No figure data embedded; independent private comparator uses resulting receipt.
"""
import hashlib,json,math,pathlib,re,statistics,sys

def trace(p,group,name,columns):
 hits=list((p/'postProcessing'/group).glob('*/'+name));assert len(hits)==1,(group,hits)
 lines=hits[0].read_text().splitlines();rows={};headers=[];last=-1
 for l in lines:
  if l.startswith('#'):
   m=re.match(r'^#\s*Probe\s+(\d+)\s*\(([^)]+)\)',l)
   if m:headers.append((int(m[1]),tuple(map(float,m[2].split()))))
   continue
  if not l.strip():continue
  v=list(map(float,l.replace('(',' ').replace(')',' ').split()));assert len(v)==columns+1 and all(map(math.isfinite,v)),group
  t=round(v[0]);assert v[0]==t and t>last;rows[t]=v[1:];last=t
 return rows,headers

def verify(p):
 r=json.loads((p/'pivControl.json').read_text());assert r['Qm3s']==.00235 and r['sourceDoi']=='10.1007/s00348-019-2849-4'
 mesh=(p/'log.checkMesh').read_text();log=(p/'log.simpleFoam').read_text();assert 'Mesh OK' in mesh and re.search(r'(?m)^End\s*$',log)
 assert hashlib.sha256((p/'system/blockMeshDict').read_bytes()).hexdigest()==r['geometrySha256']
 cells=int(re.search(r'(?m)^\s*cells:\s+(\d+)\s*$',mesh)[1]);assert cells==r['cells']
 points=r['probeLocationsM'];assert len(points)==675 and len(r['probeRecords'])==25
 u,headers=trace(p,'PivVelocity','U',3*len(points));assert len(headers)==len(points),'probe header count'
 for idx,((i,actual),expected) in enumerate(zip(headers,points,strict=True)):
  assert i==idx and all(abs(a-b)<5e-8 for a,b in zip(actual,expected,strict=True)),(idx,actual,expected)
 qin,_=trace(p,'InletFlux','surfaceFieldValue.dat',1);qout,_=trace(p,'OutletFlux','surfaceFieldValue.dat',1)
 synchronized=set(u)&set(qin)&set(qout);blocks=[];bulk=r['Qm3s']/(math.pi*r['source_throat_d_m']**2/4)
 for a,b in r['blockWindowsIterations']:
  times=list(range(a+20,b+1,20));assert set(times)<=synchronized,'incomplete final iteration window'
  vals=[];errors=[]
  for idx in times:
   q=-qin[idx][0];assert q>0
   errors.append((100*abs(q/r['Qm3s']-1),100*abs(qout[idx][0]/q-1)))
  for rec in r['probeRecords']:
   center=statistics.mean(u[t][3*rec['center_id']] for t in times)
   averaged=statistics.mean(u[t][3*i] for i in rec['quadrature_ids'] for t in times)
   vals.append(dict(z_over_d=rec['z_over_d'],x_over_d=rec['x_over_d'],center_velocity_m_s=center,box_average_velocity_m_s=averaged))
  blocks.append(dict(windowIterations=[a,b],sampleCount=len(times),profile=vals,maxQErrorPct=max(x[0] for x in errors),maxFluxResidualPct=max(x[1] for x in errors)))
 drift=max(100*abs(x[k]-y[k])/bulk for a,b in zip(blocks,blocks[1:]) for x,y in zip(a['profile'],b['profile'],strict=True) for k in ('center_velocity_m_s','box_average_velocity_m_s'))
 residuals={}
 for name in ('p','Ux','Uy','Uz','k','omega'):
  seq=[float(v) for v in re.findall(r'Solving for '+name+r', Initial residual = [-+\d.eE]+, Final residual = ([-+\d.eE]+)',log)]
  if seq:residuals[name]=max(seq[-20:])
 gate_res=all(name in residuals and residuals[name]<=(1e-7 if name=='p' else 1e-6) for name in ('p','Ux','Uy','Uz','k','omega'))
 gate_flux=all(max(b['maxQErrorPct'],b['maxFluxResidualPct'])<=.5 for b in blocks)
 return dict(status='ACTUAL_STEADY_VELOCITY_DIAGNOSTIC_PHYSICAL_HOLD',executionComplete=True,control=r,cellCount=cells,blocks=blocks,
   stationarityScaledByThroatVelocityPct=drift,stationarityGate=drift<=2,fluxGate=gate_flux,finalResiduals=residuals,linearResidualGate=gate_res,
   numericalGates=drift<=2 and gate_flux and gate_res,physicalQualification='HOLD_NO_RAW_PIV_OR_MATCHED_INLET_TURBULENCE',
   limitations='Steady iteration-window sensitivity is not time averaging. Box observation is approximate, not exact PIV spatial weighting. No source K. No grid convergence from one mesh.')
if __name__=='__main__':
 p=pathlib.Path(sys.argv[1])
 try:r=verify(p)
 except (AssertionError,ValueError,KeyError,IndexError,OSError,TypeError) as e:r=dict(status='HOLD_INCOMPLETE',executionComplete=False,reason=repr(e))
 (p/'pivResult.json').write_text(json.dumps(r,indent=2,allow_nan=False)+'\n');print(r['status'])
 if not r['executionComplete']:sys.exit(1)
