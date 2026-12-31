"""Independent actual C3D10 same geometry/load/gauge coordinates. Compare signed
nodal averaged SXX at physical toe offsets (no peak or notch stress claim).
Native and CalculiX stress recovery differ; preserve discrepancies as HOLD."""
import csv,json,math,pathlib,re,subprocess,sys
root=pathlib.Path(sys.argv[1])
def rows(p,typ=float):
 with p.open() as f:return [[typ(x) for x in r] for r in csv.reader(f)]
def num(x):return f"{float(x):.12E}"
def norm(x):return math.hypot(*x)
def d(a,b):return [x-y for x,y in zip(a,b)]
def cross(a,b):return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
def frd_stress(path):
 # FRD -4 dataset header and -5 named components; record -1 contains 10-column
 # node identity followed by 12-character values. Parse globally by component name.
 active=False;columns=[];out={}
 for line in path.read_text().splitlines():
  if line.startswith(" -4"):
   active=line.split()[1].startswith("STRE");columns=[];continue
  if not active:continue
  if line.startswith(" -5"):columns.append(line.split()[1]);continue
  if line.startswith(" -3"):active=False;continue
  if line.startswith(" -1"):
   toks=re.findall(r"[-+]?\d+\.\d+[EeDd][-+]\d+",line[13:]);assert len(toks)>=6,(line,columns)
   nid=int(line[3:13]);data=[float(x.replace("D","E")) for x in toks]
   values=dict(zip(columns,data))
   # Standard FRD labels are SXX,SYY,SZZ,SXY,SYZ,SZX.
   out[nid]=[values["SXX"],values["SYY"],values["SZZ"],values["SXY"],values.get("SZX",values.get("SXZ")),values["SYZ"]]
 assert out
 return out
ledger=[]
for tag in ["2","1","0p5"]:
 folder=root/("fillet_h"+tag);p=rows(folder/"coords.csv");elements=rows(folder/"conn.csv",int);tris=rows(folder/"top-tri6.csv",int);fix=[r[0]+1 for r in rows(folder/"fixed.csv",int)];gauge=rows(folder/"gauges.csv")
 with (folder/"native-fillet-gauges.csv").open() as f:native=list(csv.DictReader(f))
 area=[.5*norm(cross(d(p[t[1]],p[t[0]]),d(p[t[2]],p[t[0]]))) for t in tris];assert abs(sum(area)-.004*.004)<1e-12
 for sign in [1,-1]:
  case=folder/("ccx_"+str(sign));case.mkdir(exist_ok=True);loads={}
  # Exact uniform traction on straight Tri6: corner shape-function integrals zero, each midside A/3.
  for t,a in zip(tris,area):
   for nid in t[3:6]:loads[nid+1]=loads.get(nid+1,0)+sign*100*a/(3*sum(area))
  assert abs(sum(loads.values())-sign*100)<1e-9
  deck=["*HEADING","Synthetic actual double-fillet T-joint, native Tet10 vs CalculiX","*NODE"]+[str(i+1)+","+",".join(map(num,v)) for i,v in enumerate(p)]
  # Native 9th/10th edge order opposite CalculiX.
  deck+=["*ELEMENT,TYPE=C3D10,ELSET=SOLID"]+[str(i+1)+","+",".join(str(v+1) for v in t[:8]+[t[9],t[8]]) for i,t in enumerate(elements)]
  deck+=["*MATERIAL,NAME=STEEL","*ELASTIC","2E11,0.3","*SOLID SECTION,ELSET=SOLID,MATERIAL=STEEL","*BOUNDARY"]+[f"{i},1,3,0" for i in fix]
  deck+=["*NSET,NSET=FIX"]+[",".join(map(str,fix[i:i+16])) for i in range(0,len(fix),16)]
  deck+=["*STEP","*STATIC","*CLOAD"]+[f"{i},1,{num(v)}" for i,v in loads.items()]
  deck+=["*EL FILE","S","*NODE PRINT,NSET=FIX,TOTALS=YES","RF","*END STEP"]
  (case/"case.inp").write_text("\n".join(deck)+"\n")
  try:
   with (case/"ccx.log").open("w") as log:r=subprocess.run(["ccx","-i","case"],cwd=case,stdout=log,stderr=subprocess.STDOUT,timeout=360)
  except subprocess.TimeoutExpired:
   ledger.append({"mesh":tag,"sign":sign,"status":"HOLD_EXECUTION","reason":"360s independent solver timeout"});continue
  if r.returncode!=0:ledger.append({"mesh":tag,"sign":sign,"status":"HOLD_EXECUTION","returncode":r.returncode});continue
  stress=frd_stress(case/"case.frd")
  dat=(case/"case.dat").read_text();m=re.search(r"total force[^\n]*\n\s*\n\s*([^\n]+)",dat,flags=re.I);assert m
  rf=list(map(float,m[1].replace("D","E").split()))
  balance=norm([rf[0]+100*sign,rf[1],rf[2]])/100
  packet=[]
  for row in gauge:
   nid=int(row[0]);a=next(x for x in native if float(x["sign"])==sign and int(x["node"])==nid);b=stress[nid+1]
   nt=[float(a[k]) for k in ["sxx","syy","szz","sxy","sxz","syz"]]
   err=100*abs(nt[0]-b[0])/max(abs(b[0]),1e-6)
   packet.append({"node":nid,"positionM":row[2:5],"distanceM":row[1],"nativeTensorPa":nt,"ccxTensorPa":b,"signedSxxErrorPct":err})
  nativeToe=2*packet[0]["nativeTensorPa"][0]-packet[1]["nativeTensorPa"][0];ccxToe=2*packet[0]["ccxTensorPa"][0]-packet[1]["ccxTensorPa"][0]
  toeErr=100*abs(nativeToe-ccxToe)/max(abs(ccxToe),1e-6)
  record={"mesh":tag,"sign":sign,"gauge":packet,"nativeToePa":nativeToe,"ccxToePa":ccxToe,"toeErrorPct":toeErr,"reactionForceN":rf,"forceBalanceRelative":balance,"nativeForceBalanceRelative":float(a["force_balance"]),"nativeMomentBalanceRelative":float(a["moment_balance"]),"status":"WITHIN_SIGNED_GAUGES" if max(toeErr,*(x["signedSxxErrorPct"] for x in packet))<=5 and balance<.01 else "HOLD_DIFFERENCE"}
  ledger.append(record);print(json.dumps(record),flush=True)
  (root/"fillet-gauge-comparison.json").write_text(json.dumps(ledger,indent=2))
assert len(ledger)==6
# Register refinement change on signed toe, not singular pointwise peak.
for sign in [1,-1]:
 selected=[r for r in ledger if r["sign"]==sign and "nativeToePa" in r]
 if len(selected)==3:
  for k in ["nativeToePa","ccxToePa"]:
   selected[-1][k+"FinalMeshChangePct"]=100*abs(selected[-1][k]-selected[-2][k])/max(abs(selected[-1][k]),1e-6)
(root/"fillet-gauge-comparison.json").write_text(json.dumps(ledger,indent=2))
# Actual finest solid signed-tensor source, including non-qualified discrepancy labels.
fine=next((r for r in ledger if r["mesh"]=="0p5" and r["sign"]==-1 and "gauge" in r),None)
if fine:
 spec={"sourceId":"Actual C3D10 synthetic double-fillet T joint","meshId":"fillet_h0p5","loadCaseId":"signed transverse -100N","frameId":"global XYZ SI","weldLineId":"right base toe x=6mm","evidenceRef":"Actual independent CalculiX C3D10, gauge comparison ledger; "+fine["status"],"methodBasis":"Explicit 0.5t/1.0t signed linear extrapolation, not a code hot-spot or fatigue verdict","reviewConfirmed":False,"wallThicknessM":.004,"toePositionM":[.006,0,.004],"onSurfacePathDirection":[1,0,0],"surfaceNormal":[0,0,1],"surface":"TOP","gauges":[{"positionM":g["positionM"],"stressPa":g["ccxTensorPa"]} for g in fine["gauge"]]}
 (root/"actual-fillet-gauge-source.json").write_text(json.dumps(spec))
 (root/"actual-fillet-gauge-reference.json").write_text(json.dumps({"signedToePa":fine["ccxToePa"],"qualification":fine["status"]}))
