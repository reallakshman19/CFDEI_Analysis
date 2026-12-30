"""Isolate t≈11.3 ms phase-bound excursion; prefix only, not CT qualification."""
import pathlib,sys,json,re,hashlib
p=pathlib.Path(sys.argv[1]);variant=sys.argv[2]
assert variant in ("reference_prefix","limiter8","subcycles2","half_dt")
sol=p/"system/fvSolution";control=p/"system/controlDict";rec=p/"venturiBenchmark.json";audit=p/"alphaNormDiagnostic.json"
s=sol.read_text();c=control.read_text();r=json.loads(rec.read_text());a=json.loads(audit.read_text())
assert r["durationS"]==.06 and r["regime"]=="bubbly" and r["mesh"]["cells"]==36864
assert r["maxDtS"]==1.25e-5 and a["norm"]=="none" and a["alphaTolerance"]==1e-10
assert "endTime 0.06;" in c
c=c.replace("endTime 0.06;","endTime 0.02;",1);r["durationS"]=.02
if variant=="limiter8":
 assert s.count("nLimiterIter 3;")==1;s=s.replace("nLimiterIter 3;","nLimiterIter 8;",1)
elif variant=="subcycles2":
 assert s.count("nAlphaSubCycles 1;")==1;s=s.replace("nAlphaSubCycles 1;","nAlphaSubCycles 2;",1)
elif variant=="half_dt":
 c,n=re.subn(r"\bdeltaT\s+[-+\d.eE]+;","deltaT 6.25e-7;",c);assert n==1
 c,n=re.subn(r"\bmaxDeltaT\s+[-+\d.eE]+;","maxDeltaT 6.25e-6;",c);assert n==1;r["maxDtS"]=6.25e-6
sol.write_text(s);control.write_text(c);rec.write_text(json.dumps(r,indent=2))
for f,h in a["sourceHashes"].items():
 if f not in ("system/fvSolution","system/controlDict","venturiBenchmark.json"):assert hashlib.sha256((p/f).read_bytes()).hexdigest()==h
a["phaseBoundVariant"]=variant;a["physicalObservation"]={"status":"HOLD_PREFIX_DIAGNOSTIC","durationS":.02,"knownExcursionS":[.0112867,.0113993]};a["changedOnly"]=["system/fvSolution","system/controlDict","venturiBenchmark.json"]
audit.write_text(json.dumps(a,indent=2))
