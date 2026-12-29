"""Actual native MITC4 vs independent S4 and plane-strain membrane solution.
Signed equivalent planar-face pressure forces; smooth cylinder only.
"""
import csv, math, pathlib, subprocess, sys, json
root=pathlib.Path(sys.argv[1])
def rows(p):
    with p.open() as f:return list(csv.DictReader(f))
def real(v):return f"{float(v):.12E}"
def err(a,b):return abs(a-b)/abs(b)*100
out=[]
for case in sorted(root.glob("cylinder_*")):
    ns=rows(case/"nodes.csv"); es=rows(case/"elements.csv")
    bc=rows(case/"constraints.csv"); ls=rows(case/"loads.csv")
    native=rows(case/"native.csv"); pos={int(n["id"]):[float(n[k]) for k in ("x","y","z")] for n in ns}
    nc=int(case.name.split("_")[1]); p=1e5 if case.name.endswith("positive") else -1e5
    r=.25;t=.005;E=200e9;nu=.3
    theory_u=(1-nu*nu)*p*r*r/(E*t); hoop=p*r/t; theory_vm=abs(hoop)*math.sqrt(1-nu+nu*nu)
    deck=["*HEADING","Smooth cylinder plane-strain pressure control","*NODE"]
    deck += [",".join([n["id"],*(real(n[k]) for k in ("x","y","z"))]) for n in ns]
    deck += ["*ELEMENT,TYPE=S4,ELSET=CYL"]+[",".join(e[k] for k in ("id","n1","n2","n3","n4")) for e in es]
    deck += ["*MATERIAL,NAME=STEEL","*ELASTIC","2.E11,0.3","*SHELL SECTION,ELSET=CYL,MATERIAL=STEEL","0.005","*BOUNDARY"]
    deck += [f'{b["node"]},{b["dof"]},{b["dof"]},0' for b in bc]
    deck += ["*NSET,NSET=ALLN"]+[",".join(n["id"] for n in ns[i:i+16]) for i in range(0,len(ns),16)]
    deck += ["*STEP","*STATIC","*CLOAD"]+[",".join([v["node"],v["dof"],real(v["value"])]) for v in ls]
    deck += ["*NODE PRINT,NSET=ALLN","U","*EL PRINT,ELSET=CYL","S","*END STEP"]
    (case/"case.inp").write_text("\n".join(deck)+"\n")
    with (case/"ccx.log").open("w") as f:
        subprocess.run(["ccx","-i","case"],cwd=case,stdout=f,stderr=subprocess.STDOUT,check=True,timeout=120)
    dat=(case/"case.dat").read_text();disp={};stress=[]
    for line in dat.splitlines():
        a=line.split()
        if len(a)==4 and a[0].isdigit():
            try:disp[int(a[0])]=[float(v.replace("D","E")) for v in a[1:]]
            except ValueError:pass
        if (len(a)==8 or (len(a)==9 and a[8].startswith("_shell_"))) and a[0].isdigit() and a[1].isdigit():
            try:
                s=[float(v.replace("D","E")) for v in a[2:8]]
                stress.append(s)
            except ValueError:pass
    assert len(disp)==len(ns) and len(stress)==8*len(es),(case.name,len(disp),len(ns),len(stress))
    def radial(i,u):
        x,y,_=pos[i];return (x*u[0]+y*u[1])/r
    middle=range(2*nc+1,3*nc+1)
    un=sum(radial(i,[float(native[i-1][k]) for k in ("ux","uy","uz")]) for i in middle)/nc
    uc=sum(radial(i,disp[i]) for i in middle)/nc
    vmn=sum(float(native[i-1]["membrane_vm_pa"]) for i in middle)/nc
    def vm(s):
        x,y,z,xy,xz,yz=s
        return math.sqrt(.5*((x-y)**2+(y-z)**2+(z-x)**2)+3*(xy*xy+xz*xz+yz*yz))
    vmc=sum(map(vm,stress))/len(stress)
    # Verify force balance by actual per-node source loads.
    fx=sum(float(v["value"]) for v in ls if v["dof"]=="1")
    fy=sum(float(v["value"]) for v in ls if v["dof"]=="2")
    assert math.hypot(fx,fy)<1e-7
    errors={"nativeDisplacementVsTheoryPct":err(un,theory_u),"ccxDisplacementVsTheoryPct":err(uc,theory_u),
            "nativeVsCcxDisplacementPct":err(un,uc),"nativeMembraneVmVsTheoryPct":err(vmn,theory_vm),
            "ccxVmVsTheoryPct":err(vmc,theory_vm),"nativeVsCcxVmPct":err(vmn,vmc)}
    entry={"case":case.name,"nodes":len(ns),"quads":len(es),"pressurePa":p,"theoryRadialM":theory_u,
           "nativeRadialM":un,"ccxRadialM":uc,"theoryHoopPa":hoop,"theoryVmPa":theory_vm,
           "nativeMembraneVmPa":vmn,"ccxFullVmPa":vmc,"sourceNetForceN":[fx,fy],"errors":errors,
           "status":"WITHIN" if max(errors.values())<=5 else "HOLD_DIFFERENCE"}
    out.append(entry);print(json.dumps(entry))
assert len(out)==4
(root/"cylinder-pressure-comparison.json").write_text(json.dumps(out,indent=2))
# Preserve failures as explicit holds; execution is not numerical qualification.
