"""Independent 3D body-fit mesh and flux controls; pressure drop recorded, not source-qualified."""
import json, math, pathlib, re, sys
root=pathlib.Path(sys.argv[1]); ledger=[]
def last_value(case,name):
 files=list((case/'postProcessing'/name).rglob('*.dat'))
 if not files: raise ValueError(f'Missing {name}')
 samples=[]
 for f in files:
  for l in f.read_text().splitlines():
   if not l.strip() or l.lstrip().startswith('#'):continue
   fields=l.split()
   try:samples.append((float(fields[0]),float(fields[-1])))
   except ValueError:continue
 if not samples:raise ValueError(f'No numeric {name}')
 return max(samples,key=lambda x:x[0])
for case in sorted(root.glob('bodyfit_elbow_*')):
 rec={'case':case.name,'status':'HOLD'}
 try:
  spec=json.loads((case/'case-input.json').read_text());meta=json.loads((case/'bodyFitReceipt.json').read_text())
  log=(case/'log.checkMesh').read_text();assert 'Mesh OK' in log and '***Concave cells' not in log, 'strict mesh check not cleared'
  volume=float(re.search(r'Total volume\s*=\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)',log).group(1));cells=int(re.search(r'^\s*cells:\s+(\d+)',log,re.M).group(1));D=spec['pipeIdMm']/1000;r=D/2;R=D*spec['bendRadiusRatio'];ref_volume=math.pi*r*r*(7*D+math.pi/2*R)
  volume_error=100*abs(volume-ref_volume)/ref_volume;rec.update(cells=cells,volumeM3=volume,referenceVolumeM3=ref_volume,volumeErrorPct=volume_error)
  assert cells==meta['cells'],(cells,meta['cells'])
  if volume_error>1:rec['status']='HOLD_GEOMETRIC_VOLUME';raise ValueError(f'Independent volume error {volume_error:.6f}% > 1%')
  assert (case/'qualification-status.txt').read_text().strip()=='FLOW_EXECUTED','flow not executed'
  ti,qi=last_value(case,'signedInletFlux');to,qo=last_value(case,'signedOutletFlux');tp,pi=last_value(case,'meanInletPressure');tq,po=last_value(case,'meanOutletPressure');assert ti==to==tp==tq and qi<0<qo,'non-synchronous or wrong sign'
  qref=math.pi*r*r*math.sqrt(sum(v*v for v in spec['inletVelocityMs']));imbalance=100*abs(qi+qo)/qref;fluxerr=100*abs(abs(qi)-qref)/qref;dp=(pi-po)*spec['fluidDensityKgM3'];assert imbalance<=1 and fluxerr<=1 and dp>0,(imbalance,fluxerr,dp)
  rec.update(status='PASS_MESH_AND_MASS_CONTROLS_ONLY',signedInletM3s=qi,signedOutletM3s=qo,referenceFluxM3s=qref,fluxImbalancePct=imbalance,fluxErrorPct=fluxerr,pressureDropPa=dp,pressureDropAuthority='NOT_QUALIFIED_INDEPENDENTLY',lastTimeS=ti)
 except Exception as e:rec['reason']=str(e)
 ledger.append(rec);print(json.dumps(rec))
(root/'bodyfit-qualification.json').write_text(json.dumps(ledger,indent=2)+'\n')
assert len(ledger)==4 and all(x['status']==('HOLD_GEOMETRIC_VOLUME' if x['case']=='bodyfit_elbow_6' else 'PASS_MESH_AND_MASS_CONTROLS_ONLY') for x in ledger), 'Coarse falsifier or qualified body-fit control did not meet expected outcome'
