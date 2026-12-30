"""Diagnostic only: keep the physical input bytes and all other solver settings identical."""
import hashlib,json,pathlib,sys
case=pathlib.Path(sys.argv[1]); mode=sys.argv[2]
assert mode in ("scaled_log","absolute","absolute_strict")
p=case/"system/fvSolution"; orig=p.read_text()
old='"alpha.water.*" {nAlphaCorr 2; nAlphaSubCycles 1; cAlpha 1; MULESCorr yes; nLimiterIter 3; solver smoothSolver; smoother symGaussSeidel; tolerance 1e-8; relTol 0;}'
# Exactly the alpha.water equation; never modify momentum or pressure settings.
assert orig.count(old)==1
tol=1e-8 if mode=="scaled_log" else 1e-10 if mode=="absolute" else 1e-11
norm="default" if mode=="scaled_log" else "none"
new=old.replace("tolerance 1e-8;",f"norm {norm}; log 2; tolerance {tol};")
hashes={str(f.relative_to(case)):hashlib.sha256(f.read_bytes()).hexdigest() for f in case.rglob("*") if f.is_file()}
p.write_text(orig.replace(old,new,1))
assert p.read_text().replace(new,old,1)==orig
for f,digest in hashes.items():
 if f!="system/fvSolution":assert hashlib.sha256((case/f).read_bytes()).hexdigest()==digest
(case/"alphaNormDiagnostic.json").write_text(json.dumps({"mode":mode,"norm":norm,"alphaTolerance":tol,"sourceHashes":hashes,"changedOnly":"system/fvSolution","purpose":"Separate residual normalization degeneracy from actual finite-volume balance. Not physical qualification."},indent=2))
