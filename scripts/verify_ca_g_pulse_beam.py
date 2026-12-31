"""Independent continuous Euler–Bernoulli cantilever modal convolution.
No use of app FE matrices, mass assembly or Newmark implementation."""
from pathlib import Path
import json, sys
import numpy as np
from scipy.optimize import brentq
from numpy.polynomial.legendre import leggauss

root=Path(sys.argv[1])
L=.25; a=.15; EI=200e9*.1*.01**3/12; mu=7850*.1*.01
beta=np.array([brentq(lambda x: np.cos(x)+1/np.cosh(x),(j+.5)*np.pi-.7,(j+.5)*np.pi+.7) for j in range(24)])
# Stable hyperbolic part even at large mode number.
sigma=(np.cosh(beta)+np.cos(beta))/(np.sinh(beta)+np.sin(beta))
one_minus=(-np.exp(-beta)+np.sin(beta)-np.cos(beta))/(np.sinh(beta)+np.sin(beta))
def modes(x):
    q=beta[:,None]*np.atleast_1d(x)/L
    return one_minus[:,None]/2*np.exp(q)+(1+sigma[:,None])/2*np.exp(-q)-np.cos(q)+sigma[:,None]*np.sin(q)
g,w=leggauss(180)
phi=modes((g+1)*L/2)
modal_mass=mu*L/2*(phi**2@w)
participation=100*(L-a)/2*(modes(a+(g+1)*(L-a)/2)@w)/modal_mass
omega=beta**2*np.sqrt(EI/mu)/L**2
tip=modes(L).ravel()
def advance(q,v,f0,slope,t):
    c=np.cos(omega*t);s=np.sin(omega*t)
    return q*c+v*s/omega+f0*(1-c)/omega**2+slope*(t/omega**2-s/omega**3), -q*omega*s+v*c+f0*s/omega+slope*(1-c)/omega**2
zero=np.zeros_like(omega);q2,v2=advance(zero,zero,zero,participation/.002,.002)
def exact(t):
    if t<=.002:return float(tip@advance(zero,zero,zero,participation/.002,t)[0])
    return float(tip@advance(q2,v2,participation,-participation/.002,t-.002)[0])
report=[]
for n in [32,64,128,256,512,1024]:
    r=json.loads((root/f"beam-{n}.json").read_text())
    t=np.array([p["timeS"] for p in r["points"]]);u=np.array([p["tipYDisplacementM"] for p in r["points"]]);ref=np.array([exact(x) for x in t]);error=100*np.linalg.norm(u-ref)/np.linalg.norm(ref)
    report.append(dict(steps=n,rmsDeviationPct=float(error),maxPeakScaledPct=float(100*np.max(abs(u-ref))/np.max(abs(ref))),maxResidual=max(p["relativeResidual"] for p in r["points"]),nativeTipFinalM=float(u[-1]),independentTipFinalM=float(ref[-1])))
(root/"beam-modal-reference.json").write_text(json.dumps({"method":"24-mode continuous Euler Bernoulli cantilever exact piecewise-ramp convolution","results":report,"firstFrequencyHz":float(omega[0]/(2*np.pi))},indent=2))
print(json.dumps(report,indent=2))
assert report[-1]["rmsDeviationPct"]<5
