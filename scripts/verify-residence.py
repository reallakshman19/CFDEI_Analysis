"""Integrate raw OpenFOAM monitor files independently of the packaged browser."""
from pathlib import Path
import numpy as np
import json,csv,sys
root=Path('records')
out=Path('replay')
out.mkdir(exist_ok=True)
verify='--browser' in sys.argv
def same(x,y):
 assert np.isclose(x,y,atol=1e-7,rtol=1e-7),(tag,x,y)
def read(name):
 return json.loads((out/f'I-1366-1-{tag}-{name}.json').read_text())
def save(name,rows):
 with (out/(name+'.csv')).open('w') as f:
  w=csv.DictWriter(f,fieldnames=rows[0])
  w.writeheader()
  w.writerows(rows)
flux=[]
rows=[]
phase=[]
for kind,sizes in [('insert',[64,72,80]),('stratified',[80,96,120])]:
 ins=kind=='insert'
 rho,rhog=(997,.0173) if ins else (997.1,1.18)
 patches=['inlet'] if ins else ['inletWater','inletAir']
 x=np.array([0,.15,.2012895961470256,.31986723257055844,.5198672325705584] if ins else [0.,8.])
 d=np.array([.05,.05,.01667,.05,.05] if ins else [.078,.078])
 V=np.pi/24*np.dot(np.diff(x),d[1:]**2+d[:-1]**2+(d[1:]+d[:-1])**2)
 Q=np.pi/4*(13.7*.01667**2 if ins else 5.251*.078**2)
 tau=V/Q
 last={}
 for size in sizes:
  tag=kind+'-'+str(size)
  paired=read('pair') if verify else None
  results={}
  for step,suffix in [('coarse',''),('refined','-half')]:
   folder=root/('installed-residence-'+tag+suffix)
   log=(folder/'log.solve').read_text()
   assert 'Mesh OK' in (folder/'log.check').read_text() and 'End' in log[-2200:]
   t=np.array([float(l.split()[2]) for l in log.splitlines() if l.startswith('Time = ')])
   assert np.min(np.diff(t))>0 and t[-1]>=3*tau
   def raw(k):
    (f,)=(folder/'postProcessing'/k).glob('*/*.dat')
    a=np.loadtxt(f).T
    assert np.array_equal(t,a[0])
    return a[1:]
   def val(k):return raw(k)[0]
   def integ(y,a,b):
    w=np.maximum(0,np.minimum(t[1:],b)-np.maximum(t[:-1],a))
    same(sum(w),b-a)
    return y[...,1:]@w
   def full(y):return integ(y,t[0],t[-1])
   def rate(p):return (rho-rhog)*val('water_'+p)+rhog*val('flow_'+p)
   inv=val('inventory')
   I=-sum(raw('transport_'+p) for p in patches)
   O=raw('transport_outlet')
   assert len(I)==len(O)==(1 if ins else 2)
   mi=-sum(full(rate(p)) for p in patches)
   mo=full(rate('outlet'))
   stored=(rho-rhog)*(inv[-1]-inv[0])
   m=100*(mi-mo-stored)/mi
   native=None if ins else 100*(full(I[1]-O[1])-stored)/full(I[1])
   a=json.loads((folder/'audit.json').read_text())
   for ctrl in ([a,paired['comparison'][step]] if verify else [a]):
    same(m,ctrl['massPct'])
    assert bool(ctrl.get('transport'))!=ins
    if not ins:same(native,ctrl['transport']['massPct'])
   if verify:
    assert len(t)==len(paired['source' if step=='coarse' else 'fine']['rows'])
   flux.append(dict(tag=tag+suffix,steps=len(t),duration=t[-1],turns=t[-1]/tau,inKg=mi,outKg=mo,storedKg=stored,massPct=m,nativePct=native))
   print('BALANCE',tag+suffix,len(t),round(m,8),None if ins else round(native,8))
   P=np.stack([val('cross_'+str(j))-val('pressure_outlet') for j in range(3)])
   for window in ['0.1','0.25','1']:
    b=t[-1]
    a=b-float(window)*tau
    assert a>=t[0]
    c=(a+b)/2
    first=integ(P,a,c)/(c-a)
    second=integ(P,c,b)/(b-c)
    results[step,window]=integ(P,a,b)/(b-a),100*(second-first)/abs(first)
    storage=inv[-1]-np.interp(a,t,inv)
    pct=None if ins else 100*(integ(I[1]-O[1],a,b)-(rho-rhog)*storage)/integ(I[1],a,b)
    phase.append(dict(tag=tag+suffix,window=window,start=a,tau=tau,storage=storage,throughputs=integ(I[0],a,b)/V,nativePct=pct))
    if verify:
     z=read('window-'+window)['result']
     same(a,z['start'])
     same(tau,z['scale']['seconds'])
     assert not z['clipped']
     q=z[step]
     same(storage,q['waterChangeM3'])
     same(integ(I[0],a,b)/V,q['throughputs'])
     same(integ(O[0],a,b),q['volumeOutM3'])
     assert bool(q.get('transport'))!=ins
     if not ins:
      same(pct,q['transport']['massPct'])
      for values,s in [(I,'In'),(O,'Out')]:
       liq,gas=np.linalg.solve([[1.,1.],[rho,rhog]],integ(values,a,b))
       same(liq,q['transport']['liquid'+s])
       same(gas,q['transport']['gas'+s])
  for w in ['0.1','0.25','1']:
   coarse,u=results['coarse',w]
   fine,v=results['refined',w]
   delta=100*(coarse-fine)/abs(fine)
   mesh=100*(last[w]-fine)/abs(fine) if w in last else [None]*3
   last[w]=fine
   for j in range(3):
    ok=max(abs(delta[j]),abs(u[j]),abs(v[j]))<=5
    r=dict(tag=tag,window=w,plane=j,firstPa=coarse[j],secondPa=fine[j],deltaPct=delta[j],coarseDriftPct=u[j],fineDriftPct=v[j],priorMeshPct=mesh[j],stable=ok)
    if verify:
     item=read('window-'+w)['result']['pressure']['rows'][j]
     for k in ['firstPa','secondPa','deltaPct','coarseDriftPct','fineDriftPct']:same(r[k],item[k])
     assert ok!=item['review']
    rows.append(r)
    if w=='1':print('PLANE',tag,j,*[round(q,5) for q in (delta[j],u[j],v[j])],ok)
assert len(rows)==54 and len(flux)==12 and len(phase)==36
save('balance',flux)
save('windows',rows)
save('phase',phase)
for w in ['0.1','0.25','1']:
 t=[a for a in rows if a['window']==w]
 print('WINDOW',w,sum(a['stable'] for a in t),'of',len(t))
 for k in ('deltaPct','coarseDriftPct','fineDriftPct','priorMeshPct'):
  v=[abs(a[k]) for a in t if a[k] is not None]
  print(k,sum(q<=5 for q in v),'of',len(v),'worst',max(v))
print('NATIVE window max',max(abs(a['nativePct'] or 0) for a in phase))
print('Independent monitor reduction complete. Browser checked',verify)
