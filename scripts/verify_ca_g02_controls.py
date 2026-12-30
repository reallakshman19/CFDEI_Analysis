"""Independent reconstruction of bounded compressible-FV control receipts."""
from pathlib import Path
import json
import math
import sys

def read(path):
    return json.loads(Path(path).read_text())

def require(condition, msg):
    if not condition:
        raise ValueError(msg)

def probe_delta(p, index):
    p0 = p["history"][0]["absolutePressurePa"][index]
    return [h["absolutePressurePa"][index]-p0 for h in p["history"]]

def rms_error(a,b):
    return 100*math.sqrt(sum((x-y)**2 for x,y in zip(a,b))/max(1e-30,sum(y*y for y in b)))

def compare(a,b):
    ha,hb=a["history"],b["history"]
    require(len(ha)==len(hb)==161,"Common history length missing")
    require(all(abs(x["timeS"]-y["timeS"])<1e-12 for x,y in zip(ha,hb)),"Nonmatching common time")
    vals=[]
    for i in range(len(a["probesM"])):
        da,db=probe_delta(a,i),probe_delta(b,i)
        vals.append({"probe_m":a["probesM"][i],"delta_pressure_RMS_pct":rms_error(da,db),
                     "peak_abs_delta_pct":100*abs(max(map(abs,da))/max(1e-30,max(map(abs,db)))-1)})
    result={"coarser_cells":a["cells"],"finer_cells":b["cells"],"cfl_a":a["source"]["cfl"],"cfl_b":b["source"]["cfl"],"pressures":vals}
    if a["source"]["kind"]=="RADIAL_CAVITY":
        ra,rb=[x["radiusM"] for x in ha],[x["radiusM"] for x in hb]
        result.update({"radius_RMS_pct":rms_error(ra,rb),"last_radius_pct":100*abs(ra[-1]/rb[-1]-1)})
    return result

def planar_ref(p):
    s=p["source"];m=s["material"];r0=m["liquidDensityKgM3"]-(m["liquidDensityKgM3"]-m["vaporDensityKgM3"])*s["preVoid"]
    r1=m["liquidDensityKgM3"]-(m["liquidDensityKgM3"]-m["vaporDensityKgM3"])*s["postVoid"]
    dp=(r1-r0)*m["mixtureSoundMs"]**2
    # Independent mass and momentum balances: dp = m_dot²(1/r0 - 1/r1)
    mdot=math.sqrt(dp/(1/r0-1/r1));speed=mdot/r0
    p0=m["vaporPressurePa"]+(r0-m["vaporDensityKgM3"])*m["mixtureSoundMs"]**2
    p50=p0+dp/2
    expected=[(x-s["initialFrontM"])/speed for x in p["probesM"]]+[dp]
    calculated=[]
    for i in range(len(p["probesM"])):
        for k,(h0,h1) in enumerate(zip(p["history"],p["history"][1:])):
            a,b=h0["absolutePressurePa"][i],h1["absolutePressurePa"][i]
            if a<p50<=b:
                calculated.append(h0["timeS"]+(h1["timeS"]-h0["timeS"])*(p50-a)/(b-a))
                break
        else:
            raise ValueError(f"Probe {i} crossing absent")
    calculated.append(p["history"][-1]["absolutePressurePa"][0]-p0)
    err=[100*(a/b-1) for a,b in zip(calculated,expected)]
    require(all(abs(x-y)<1e-8*max(1,abs(y)) for x,y in zip(calculated,p["reference"]["calculated"])),"Receipt parity")
    return {"cells":p["cells"],"cfl":s["cfl"],"shock_speed_ms":speed,"expected":expected,"actual":calculated,"signed_error_pct":err,
            "mass_closure":p["massClosureRelative"],"momentum_closure":p["momentumClosureRelative"]}

def main():
    root=Path(sys.argv[1])
    planar=read(root/"planar-front-qualification.json")
    radial=read(root/"radial-collapse-qualification.json")
    for p in planar+radial:
        require(p["method"]=="SYMMETRY_BAROTROPIC_CONSERVATIVE_FVM","Method not executed")
        require(p["massClosureRelative"]<1e-9 and p["momentumClosureRelative"]<1e-9,"Conservation failure")
        require(p["steps"]>0 and p["maxCFL"]<=p["source"]["cfl"]+1e-12,"Time integration missing")
        require(len(p["history"])==161 and all(x>0 and math.isfinite(x) for h in p["history"] for x in h["absolutePressurePa"]),"Invalid pressure history")
        require(all(a["timeS"]<b["timeS"] for a,b in zip(p["history"],p["history"][1:])),"Time ordering failure")
    refs=list(map(planar_ref,planar))
    require(max(abs(x) for ref in refs[-2:] for x in ref["signed_error_pct"])<5,"Planar RH control failed")
    final_mesh=compare(planar[-3],planar[-2])
    final_time=compare(planar[-2],planar[-1])
    require(all(v["delta_pressure_RMS_pct"]<=5 for c in [final_mesh,final_time] for v in c["pressures"]),"Planar waveform refinement hold")
    radial_rows=[{"cells":p["cells"],"cfl":p["source"]["cfl"],"steps":p["steps"],
                  "radius_reference":p["radiusComparison"],"last_radius_m":p["history"][-1]["radiusM"],
                  "max_absolute_pressure_pa_by_probe":[max(h["absolutePressurePa"][j] for h in p["history"]) for j in range(len(p["probesM"]))],
                  "mass_closure":p["massClosureRelative"],"momentum_closure":p["momentumClosureRelative"]} for p in radial]
    require(all(p["status"]=="EXPLORATORY_COLLAPSE_HOLD" for p in radial),"Collapse unqualified scope guard")
    result={"planar_RH_reference":refs,"planar_common_time_refinement":[compare(a,b) for a,b in zip(planar,planar[1:])],
            "radial_exploratory":radial_rows,"radial_common_time_refinement":[compare(a,b) for a,b in zip(radial,radial[1:])],
            "scope":"Independent RH state/arrival control, not physical venturi pressure validation. Spherical collapse remains exploratory; do not treat signed local pressure as integrated wall force."}
    (root/"ca-g02-independent-control-comparison.json").write_text(json.dumps(result,indent=2)+"\n")

if __name__=="__main__":main()
