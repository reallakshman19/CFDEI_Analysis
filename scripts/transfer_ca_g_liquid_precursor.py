"""Carry the actual liquid-precursor fields forward without inventing an imposed cavity."""
import json,pathlib,sys,re,math,hashlib
pre=pathlib.Path(sys.argv[1]);target=pathlib.Path(sys.argv[2]);setup=json.loads((pre/"precursorSetup.json").read_text());gate=json.loads((pre/"alpha-norm-audit.json").read_text())
assert gate["trajectoryComplete"] and gate["rawBalanceGate"] and gate["domainBoundsGate"] and gate["alphaMin"]>=.999 and gate["alphaMax"]<=1.00001
assert hashlib.sha256((target/"system/blockMeshDict").read_bytes()).hexdigest()==setup["geometrySha256"]
assert (pre/"constant/polyMesh/points").read_bytes()==(target/"constant/polyMesh/points").read_bytes()
def times(p):
 return sorted((float(d.name),d) for d in p.iterdir() if d.is_dir() and re.fullmatch(r"\d+(?:\.\d+)?",d.name))
ts=times(pre);t,end=ts[-1];assert abs(t-1.8)<1e-8
prior=next(d for v,d in ts if abs(v-1.5)<1e-8)
older=next(d for v,d in ts if abs(v-1.2)<1e-8)
def vect(p):
 s=p.read_text();m=re.search(r"internalField\s+nonuniform\s+List<vector>\s+(\d+)\s*\((.*?)\)\s*;",s,re.S)
 assert m, p
 vals=[tuple(map(float,v)) for v in re.findall(r"\(([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)\)",m[2])]
 assert len(vals)==int(m[1]) and all(math.isfinite(x) for v in vals for x in v)
 return vals
a,b,old=vect(prior/"U"),vect(end/"U"),vect(older/"U");assert len(a)==len(b)==len(old)
def rms(u,v):return math.sqrt(sum((x-y)**2 for a,b in zip(u,v) for x,y in zip(a,b))/max(sum(x*x for a in v for x in a),1e-30))
du=rms(a,b);du_prior=rms(old,a)
# Actual settlement gate. Do not use an unsettled field as a developed reference.
assert max(du,du_prior)<=.05, f"precursor field RMS changes {du_prior:.6g}, {du:.6g} exceed 5%"
for f in ["U","k","omega","nut","alpha.water"]:
 s=(end/f).read_text();s,n=re.subn(r'location\s+"?'+re.escape(end.name)+r'"?;', 'location "0";',s,count=1);assert n==1
 (target/"0"/f).write_text(s)
# Keep source patch pressure semantics, transfer internal scalar field with explicit absolute offset.
p=(end/"p_rgh").read_text();shift=setup["pressureShiftPa"]
m=re.search(r"internalField\s+nonuniform\s+List<scalar>\s+(\d+)\s*\((.*?)\)\s*;",p,re.S)
if m:
 vals=[float(v) for v in m[2].split()];assert len(vals)==int(m[1]) and all(math.isfinite(v) for v in vals)
 new="internalField nonuniform List<scalar> "+m[1]+"\n(\n"+"\n".join(format(v-shift,".15g") for v in vals)+"\n);"
else:
 m=re.search(r"internalField\s+uniform\s+([-+\d.eE]+)\s*;",p);assert m
 new=f"internalField uniform {float(m[1])-shift:.15g};"
q=target/"0/p_rgh";s=q.read_text();s,n=re.subn(r"internalField\s+uniform\s+[-+\d.eE]+\s*;",lambda _:new,s,count=1);assert n==1;q.write_text(s)
(target/"precursorTransfer.json").write_text(json.dumps({"sourceTimeS":t,"priorTimeS":1.5,"olderTimeS":1.2,"cellVelocityRmsChangePct":100*du,"priorCellVelocityRmsChangePct":100*du_prior,"phaseGate":gate["status"],"pressureShiftPa":shift,"geometrySha256":setup["geometrySha256"],"transferredFields":["U","k","omega","nut","alpha.water","p_rgh"],"sourceBoundaryPreserved":True,"limitations":"Quasi-developed numerical precursor; inlet boundary itself is still uniform. No experimental profile claim."},indent=2))
