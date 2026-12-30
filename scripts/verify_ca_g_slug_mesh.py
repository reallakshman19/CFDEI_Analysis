"""Independent straight-hex corner orientation, face conformity and inlet split audit.
Curved actual face geometry quality is deliberately reserved to OpenFOAM checkMesh.
"""
import json,math,pathlib,re,sys
def sub(a,b):return [x-y for x,y in zip(a,b)]
def cross(a,b):return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
def dot(a,b):return sum(x*y for x,y in zip(a,b))
def audit(case):
    ref=json.loads((case/"slugGenerationReference.json").read_text())
    txt=(case/"system/blockMeshDict").read_text()
    verts=[list(map(float,x.split())) for x in re.findall(r"\(([^()]+)\)",txt.split("vertices (",1)[1].split(");",1)[0])]
    blocks=[(list(map(int,h.split())),z,list(map(int,d.split()))) for h,z,d in re.findall(r"hex \(([^()]+)\) (?:(slugStation\d+) )?\(([^()]+)\)",txt)]
    faces={};volumes=[];zones={}
    for h,z,d in blocks:
        assert len(set(h))==8 and all(q>0 for q in d)
        p0=verts[h[0]]
        jac=dot(sub(verts[h[1]],p0),cross(sub(verts[h[3]],p0),sub(verts[h[4]],p0)))
        assert jac>0,"Negative corner orientation"
        volumes.append(jac)
        if z:zones[z]=zones.get(z,0)+math.prod(d)
        for idx,dims in [([0,1,2,3],(0,1)),([4,5,6,7],(0,1)),([0,1,5,4],(0,2)),([1,2,6,5],(1,2)),([2,3,7,6],(0,2)),([3,0,4,7],(1,2))]:
            f=[h[j] for j in idx];key=tuple(sorted(f))
            counts={tuple(sorted((f[j],f[(j+1)%4]))):d[dims[j%2]] for j in range(4)}
            if key in faces:
                assert faces[key][0]==counts,"Nonconforming edge divisions"
                faces[key]=(counts,faces[key][1]+1)
            else:faces[key]=(counts,1)
    boundary=txt.split("boundary (",1)[1]
    ext={}
    for name,members in re.findall(r"(\w+)\s*\{type (?:wall|patch); faces \((.*?)\);\}",boundary,re.S):
        fv=[tuple(sorted(map(int,m.split()))) for m in re.findall(r"\((\d+ \d+ \d+ \d+)\)",members)]
        assert len(fv)==len(set(fv))
        ext[name]=fv
    all_ext=[k for fs in ext.values() for k in fs]
    assert max(v[1] for v in faces.values())==2
    assert len(all_ext)==len(set(all_ext)) and {k for k,v in faces.items() if v[1]==1}==set(all_ext)
    for name,sign in [("inletAir",1),("inletWater",-1)]:
        assert all(abs(verts[j][0])<1e-12 and sign*verts[j][1]>=-1e-12 for f in ext[name] for j in f)
    assert len(ext["inletAir"])==len(ext["inletWater"])
    assert all(abs(verts[j][0]-ref["geometry"]["lengthM"])<1e-10 for f in ext["outlet"] for j in f)
    assert set(zones)=={f"slugStation{i}" for i,_ in enumerate(ref["stationsM"])}
    cells=sum(math.prod(d) for _,_,d in blocks)
    assert cells==ref["cells"]
    return {"case":case.name,"vertices":len(verts),"blocks":len(blocks),"cells":cells,
            "minCornerDeterminantM3":min(volumes),"boundaryFaces":len(all_ext),"zoneCellCounts":zones,
            "scope":"Independent deck corner/face audit only, actual curved mesh check still required."}
root=pathlib.Path(sys.argv[1]);rows=[audit(p) for p in sorted(root.glob("slug_*"))]
assert len(rows)==4
(root/"slug-mesh-audit.json").write_text(json.dumps(rows,indent=2)+"\n")
print(json.dumps(rows,indent=2))
