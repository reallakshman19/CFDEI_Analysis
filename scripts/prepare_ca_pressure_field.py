"""Actual v2512 cell pressure and centres, deliberately synthetic vapor threshold sensitivity (not phase-change physics)."""
import json,re,pathlib,sys
root=pathlib.Path(sys.argv[1]);folder=root/"plane_poiseuille_32"/"2000"
p=re.search(r"internalField\s+nonuniform List<scalar>\s+(\d+)\s*\((.*?)\)\s*;",(folder/"p").read_text(),re.S)
c=re.search(r"internalField\s+nonuniform List<vector>\s+(\d+)\s*\((.*?)\)\s*;",(folder/"C").read_text(),re.S)
assert p and c and "dimensions      [0 2 -2 0 0 0 0]" in (folder/"p").read_text()
vs=list(map(float,p.group(2).split()));cs=[list(map(float,x.split())) for x in re.findall(r"\(([^()]*)\)",c.group(2))]
assert len(vs)==len(cs)==int(p.group(1))==int(c.group(1))==1280
source={"sourceId":"Actual v2512 plane Poiseuille p field; synthetic absolute/vapor threshold sensitivity only","meshId":"plane_poiseuille_32_2000","fieldName":"p","basis":"KINEMATIC_GAUGE_M2S2","referenceAbsolutePa":100000,"densityKgM3":1000,"vaporPressurePa":100100,"temperatureK":373.15,"pressureUncertaintyPa":5,"fullFieldAndDatumReviewed":False,"expectedCellCount":1280,"cells":[{"cellId":str(i),"positionM":x,"volumeM3":.002/1280,"pressure":v} for i,(x,v) in enumerate(zip(cs,vs))]}
(root/"actual-pressure-source.json").write_text(json.dumps(source))
ref={"below":sum(v<.095 for v in vs),"uncertain":sum(.095<=v<=.105 for v in vs),"above":sum(v>.105 for v in vs),"minimumPa":min(vs)*1000+100000}
(root/"actual-pressure-reference.json").write_text(json.dumps(ref));print(ref)
