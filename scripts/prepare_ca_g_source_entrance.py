"""Diagnostic-only source-aligned 10D entrance and optional settled liquid precursor.
No physical coefficient fitting, no imposed vapour. Preserve all downstream mesh cells.
Source: Jahangir et al. IJMF 2019 DOI 10.1016/j.ijmultiphaseflow.2019.103085.
"""
import pathlib,sys,json,re,shutil,hashlib
case=pathlib.Path(sys.argv[1]); mode=sys.argv[2]; assert mode in ("uniform","developed")
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
ref=case/"venturiBenchmark.json";r=json.loads(ref.read_text());assert r["mesh"]["cells"]==4608
mesh=case/"system/blockMeshDict";m=mesh.read_text()
# Original 3D=0.15 m entrance; only move the first plane to source 10D=0.5 m.
coords=re.findall(r"\(([-+\d.eE]+) ([-+\d.eE]+) ([-+\d.eE]+)\)",m.split("vertices (",1)[1].split("); blocks",1)[0]);assert len(coords)==40
old=coords[0][0];x0=float(old);assert all(float(a[0])==x0 for a in coords[:8])
assert abs(float(coords[8][0])-x0-.15)<1e-12
new=f"{x0-.35:.14g}";m,n=re.subn(r"\("+re.escape(old)+r"(?= )","("+new,m);assert n==12
# Retain the original downstream stations, all downstream cell spacing and radial section.
blocks=list(re.finditer(r"hex \(([^)]+)\) \((\d+) (\d+) (\d+)\)",m));assert len(blocks)==20
first=blocks[:5];nz=int(first[0][4]);assert all(int(z[4])==nz for z in first)
nnew=round(nz*10/3);extra=sum(int(z[2])*int(z[3])*(nnew-nz) for z in first)
for b in reversed(first):
 replacement=f"hex ({b[1]}) ({b[2]} {b[3]} {nnew})";m=m[:b.start()]+replacement+m[b.end():]
mesh.write_text(m);r["mesh"]["cells"]+=extra
r["mesh"]["sourceEntranceDiameters"]=10;r["mesh"]["originalEntranceCells"]=nz;r["mesh"]["sourceEntranceCells"]=nnew
r["durationS"]=.24;r["sourceEntranceDiagnostic"]={"mode":mode,"entranceM":.5,"sourceD":10,"sourceDoi":"10.1016/j.ijmultiphaseflow.2019.103085","scope":"Source entrance length; downstream extension and pressure tap equivalence still assumed; 0.24s candidate window."}
c=case/"system/controlDict";s=c.read_text();s,n=re.subn(r"\bendTime\s+[-+\d.eE]+;","endTime 0.24;",s);assert n==1
s,n=re.subn(r"\bwriteInterval\s+[-+\d.eE]+;","writeInterval 0.06;",s,count=1);assert n==1;c.write_text(s);ref.write_text(json.dumps(r,indent=2))
if mode=="developed":
 pre=case.parent/(case.name+"_precursor");shutil.copytree(case,pre)
 pr=pre/"venturiBenchmark.json";q=json.loads(pr.read_text());q["durationS"]=1.8;q["maxDtS"]=5e-5;q["regime"]="liquid";q["sourceEntranceDiagnostic"]["mode"]="liquid_precursor";pr.write_text(json.dumps(q,indent=2))
 p=pre/"0/p_rgh";p0=p.read_text();match=re.search(r"internalField uniform ([-+\d.eE]+);",p0);assert match
 outlet=float(match[1]);offset=300000-outlet;assert offset>0
 p0,n=re.subn(r"(?<=uniform )"+re.escape(match[1])+r"(?=;)", "300000",p0);assert n>=4;p.write_text(p0)
 f=pre/"system/fvSolution";v=f.read_text();v,n=re.subn(r"pRefValue [-+\d.eE]+;","pRefValue 300000;",v);assert n==1;f.write_text(v)
 pc=pre/"system/controlDict";v=pc.read_text().split("functions {",1)[0]+"functions {}\n";v=re.sub(r"\bendTime\s+[-+\d.eE]+;","endTime 1.8;",v);v=re.sub(r"\bmaxDeltaT\s+[-+\d.eE]+;","maxDeltaT 0.00005;",v);v=re.sub(r"\bwriteInterval\s+[-+\d.eE]+;","writeInterval 0.3;",v,count=1);pc.write_text(v)
 (pre/"precursorSetup.json").write_text(json.dumps({"targetCase":case.name,"pressureShiftPa":offset,"physicalOutletPa":outlet,"precursorOutletPa":300000,"durationS":1.8,"maxDeltaT":5e-5,"geometrySha256":digest(mesh)},indent=2))
(case/"sourceEntranceSetup.json").write_text(json.dumps({"mode":mode,"geometrySha256":digest(mesh),"meshCells":r["mesh"]["cells"],"sourceEntranceM":.5,"axialCellSizeM":.5/nnew,"originalAxialCellSizeM":.15/nz,"sourceQualification":"HOLD_UNTIL_ACTUAL_PRECURSOR_AND_STATIONARY_CT"},indent=2))
