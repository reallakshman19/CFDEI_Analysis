"""Source-aligned liquid velocity diagnostic; no source curve fitting.
Run after existing quality-checked geometry generator, prior to blockMesh.
Source: 10.1007/s00348-019-2849-4, Fig 2/6b, §§2.2/2.4.
No experimental curves embedded or redistributed.
"""
import hashlib,json,math,pathlib,re,sys,itertools
p=pathlib.Path(sys.argv[1]);tier=sys.argv[2];r=json.loads((p/'hydraulicControl.json').read_text())
assert r['tier']==tier and tier in ('40D_wall1','40D_guard10') and r['Qm3s']==.002948
sourceQ=.00235;D=.05;d=.01666;Re=60000;V=sourceQ/(math.pi*D**2/4);nu=V*D/Re
mfile=p/'system/blockMeshDict';text=mfile.read_text();assert hashlib.sha256(mfile.read_bytes()).hexdigest()==r['geometrySha256']
# Keep the existing nominal 16.67 mm throat (0.06% vs measured 16.66 mm); no hidden geometry tuning.
points=[tuple(map(float,row)) for row in re.findall(r'\(([-+\d.eE]+) ([-+\d.eE]+) ([-+\d.eE]+)\)',text.split('vertices (',1)[1].split('); blocks',1)[0])]
assert len(points)==40
planes=[]
for i in range(0,len(points),8):
 group=points[i:i+8];planes.append((group[0][0],max(math.hypot(y,z) for x,y,z in group)))
# Vertices of a curved O-grid may sit in a square core. Outer radius comes from outer vertices.
assert abs(planes[2][0])<1e-9 and abs(planes[2][1]-.008335)<5e-5, planes
assert abs(planes[1][1]-.025)<5e-5 and abs(planes[3][1]-.025)<5e-5, planes
angles=[math.degrees(math.atan((planes[1][1]-planes[2][1])/(planes[2][0]-planes[1][0]))),math.degrees(math.atan((planes[3][1]-planes[2][1])/(planes[3][0]-planes[2][0])))]
assert max(abs(angles[0]-18),abs(angles[1]-8))<.1, angles
f=p/'0/U';s=f.read_text();s,n=re.subn(r'internalField uniform \([^)]*\);',f'internalField uniform ({V:.14g} 0 0);',s);assert n==1
s,n=re.subn(r'volumetricFlowRate constant [^;]+;',f'volumetricFlowRate constant {sourceQ:.14g};',s);assert n==1
s,n=re.subn(r'(inlet\s*\{[^}]*?value\s+uniform )\([^)]*\)',lambda m:m[1]+f'({V:.14g} 0 0)',s);assert n==1;f.write_text(s)
f=p/'constant/transportProperties';s=f.read_text();s,n=re.subn(r'nu \[0 2 -1 0 0 0 0\] [^;]+;',f'nu [0 2 -1 0 0 0 0] {nu:.14g};',s);assert n==1;f.write_text(s)
# Source article signed x is CFD Z; streamwise article z is CFD X. 25 center coordinates.
# Also retain prescribed 3x3x3 box quadrature: sensitivity to approximate PIV observation volume,
# not a claim that published interrogation weighting is a uniform box.
records=[];allpoints=[];spacing=.00071;sheet=.001
for z in (-.7,0,.7,1.4,2.1):
 for x in (-.4,-.3,0,.3,.4):
  center=(z*d,0,x*d);ids=[]
  # Midpoint rule for a 0.71 mm x 0.71 mm x 1 mm rectangular volume.
  for i,j,k in itertools.product((-1,0,1),repeat=3):
   ids.append(len(allpoints));allpoints.append((center[0]+i*spacing/3,center[1]+j*sheet/3,center[2]+k*spacing/3))
  records.append(dict(z_over_d=z,x_over_d=x,center_m=center,quadrature_ids=ids,center_id=ids[13]))
f=p/'system/controlDict';s=f.read_text();mon='\nPivVelocity {type probes; libs (sampling); fields (U); interpolationScheme cellPoint; writeControl timeStep; writeInterval 20; probeLocations ('+' '.join('('+' '.join(f'{v:.12g}' for v in xyz)+')' for xyz in allpoints)+');}\n'
last=s.rfind('}');assert last>0;s=s[:last]+mon+s[last:];f.write_text(s)
record={**r,'sourceDoi':'10.1007/s00348-019-2849-4','Qm3s':sourceQ,'nuM2s':nu,'D_m':D,'source_throat_d_m':d,'actual_geometry_planes_m':planes,'actual_taper_angles_deg':angles,'velocity_inlet_mean_m_s':V,'source_rounded_Re':Re,'sourceScope':'Steady SST velocity-field diagnostic, PIV exact turbulence and fluid properties unavailable; approximation nu inferred from rounded Re. No raw source PIV data, physical HOLD. No pressure-loss comparison. Iterations are not physical acquisition time. 40D assumed provision for development. Source-to-model plane orientation mapping explicit.','sourceKReentrant':None,'probeRecords':records,'probeLocationsM':allpoints,'observationBoxM':[spacing,sheet,spacing],'blockWindowsIterations':[[1200,1400],[1400,1600],[1600,1800]]}
(p/'pivControl.json').write_text(json.dumps(record,indent=2)+'\n');print('PIV diagnostic:',tier,len(records),'locations',len(allpoints),'probes',r['cells'],'cells')
