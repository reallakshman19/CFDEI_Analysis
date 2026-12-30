"""Conservative source-station record for actual 3D stratified VOF generation.
Numerical completion is distinct from physical qualification. No threshold-only slug pass.
"""
import json
import math
import pathlib
import re
import sys

def series(root, name, field):
    files = sorted(root.glob(f"postProcessing/{name}/*/{field}.dat"))
    if len(files) != 1:
        raise ValueError(f"{name}: expected a single uninterrupted solver history, found {files}")
    result = []
    for line in files[0].read_text().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        t, v = map(float, line.split())
        if not math.isfinite(t) or not math.isfinite(v) or (result and t <= result[-1][0]):
            raise ValueError(f"{name}: nonfinite or nonmonotonic trajectory")
        result.append((t, v))
    if len(result) < 3:
        raise ValueError(f"{name}: insufficient samples")
    return result

def fronts(s, t0, threshold=.7, reset=.5):
    """One positive crossing per excursion; suppress an excursion already active at T0."""
    crossed = []
    armed = False
    prev = s[0]
    for t, v in s[1:]:
        if t < t0:
            prev = t, v
            continue
        if v <= reset:
            armed = True
        if armed and v >= threshold and prev[1] < threshold and prev[0] >= t0:
            crossed.append(prev[0] + (t-prev[0]) * (threshold-prev[1])/(v-prev[1]))
            armed = False
        prev = t, v
    return crossed

def pair(upstream, downstream, dx, um, uncertainty):
    """Conservative one-to-one monotonic pairing. Faster-than-mixture after dt uncertainty.
    If multiple downstream candidates fit, event is ambiguous(not a verified slug).
    """
    valid = []
    used = set()
    prior = -1
    for i,t in enumerate(upstream):
        options = [(k,d-t) for k,d in enumerate(downstream) if k not in used and k>prior
                   and d-t>uncertainty and dx/(d-t+uncertainty)>um]
        if len(options)==1:
            k,lag=options[0]
            # Also reject downstream front if more than one upstream front could match.
            count=sum(1 for u in upstream if downstream[k]-u>uncertainty
                      and dx/(downstream[k]-u+uncertainty)>um)
            if count==1:
                valid.append({"sourceTimeS":t,"downstreamTimeS":downstream[k],"speedMs":dx/lag,
                              "conservativeSpeedLowerMs":dx/(lag+uncertainty)})
                used.add(k);prior=k
    return valid

def avg(s,t0):
    window=[(t,v) for t,v in s if t>=t0]
    if len(window)<2:raise ValueError("No complete post-startup window")
    return sum((b[0]-a[0])*(b[1]+a[1])/2 for a,b in zip(window,window[1:]))/(window[-1][0]-window[0][0])

def analyse(root):
    ref=json.loads((root/"slugGenerationReference.json").read_text())
    g=ref["geometry"];T=g["durationS"];jl=g["superficialLiquidMs"];jg=g["superficialGasMs"];um=jl+jg
    status=(root/"qualification-status.txt").read_text().strip()
    if status!="FLOW_EXECUTED" or "Mesh OK" not in (root/"log.checkMesh").read_text():
        raise ValueError(f"No completed actual 3D solver run with checked mesh: {status}")
    log=(root/"log.interFoam").read_text()
    if not re.search(r"(?m)^End\s*$",log):raise ValueError("Solver End marker absent")
    stations=ref["stationsM"];times=[series(root,f"station{i}","volFieldValue") for i in range(len(stations))]
    if any(abs(s[-1][0]-T)>1e-7 for s in times):raise ValueError("Not all histories span declared physical duration")
    if any(min(v for _,v in s)<-1e-5 or max(v for _,v in s)>1+1e-5 for s in times):
        raise ValueError("Unbounded measured VOF station fraction")
    dt=max(max(b[0]-a[0] for a,b in zip(s,s[1:])) for s in times)
    if dt>g["maxDtS"]*(1+1e-5):raise ValueError("Sampling gap exceeds maximum model timestep")
    # Reject initial transient until at least one mixture flow-through time or 2s.
    t0=max(2.,g["lengthM"]/um)
    if T<=t0:raise ValueError("Simulation duration shorter than declared observation startup")
    obs={r["stationM"]:r["approxFrequencyHz"] for r in ref["source"]["observations"]}
    recv=[];duration=T-t0
    pstats={threshold:[fronts(s,t0,threshold,reset=.5) for s in times] for threshold in (.7,.8,.9)}
    for i,x in enumerate(stations):
        s=times[i];visible=[v for t,v in s if t>=t0];cross=pstats[.7][i]
        # Downstream verification at the next source station preserves an independent travel metric.
        station={"stationM":x,"samples":len(s),"weightedMeanHoldup":avg(s,t0),"peakHoldup":max(visible),
                 "thresholdCrossings":{str(k):len(pstats[k][i]) for k in pstats},
                 "candidateFrequencyHz":len(cross)/duration,"probeWidthM":ref["probeWidthM"],
                 "qualifiedFastFrontEvents":None,"fastFrontFrequencyHz":None}
        if i+1<len(stations):
            # Last possible source crossing may not reach next station before the solver end.
            # Exclude the source tail of the window, conservatively using mixture transit time.
            dx=stations[i+1]-x;end=T-dx/um
            counts={}
            for threshold,fs in pstats.items():
                p=pair([t for t in fs[i] if t<=end],fs[i+1],dx,um,2*dt)
                counts[str(threshold)]={"events":p,"frequencyHz":len(p)/max(end-t0,1e-9)}
            station["qualifiedFastFrontEvents"]=len(counts["0.7"]["events"])
            station["fastFrontFrequencyHz"]=counts["0.7"]["frequencyHz"]
            station["velocityDiscrimination"]=counts
        if x in obs and ref.get("sourceMatchedPrimitiveInputs",False):
            station["publishedApproxHz"]=obs[x]
            station["diagnosticDeltaPct"]=(100*(station["fastFrontFrequencyHz"]/obs[x]-1)
                if station["fastFrontFrequencyHz"] is not None else None)
            station["comparisonStatus"]="HOLD_SHORT_RUN_SIMPLIFIED_INLET_SLAB_MEASUREMENT"
        recv.append(station)
    flux={name:series(root,name+"Flux","surfaceFieldValue") for name in ("inletAir","inletWater","outlet")}
    flow_area=ref["inletAreaM2"]*2
    inlet={"expectedLiquidM3s":jl*flow_area,"expectedGasM3s":jg*flow_area,
           "actualLiquidM3s":-avg(flux["inletWater"],t0),"actualGasM3s":-avg(flux["inletAir"],t0)}
    inlet["liquidErrorPct"]=100*abs(inlet["actualLiquidM3s"]/inlet["expectedLiquidM3s"]-1)
    inlet["gasErrorPct"]=100*abs(inlet["actualGasM3s"]/inlet["expectedGasM3s"]-1)
    # Geometric polygon flux discrepancy is a mesh diagnostic, not conservation.
    total_in=inlet["actualLiquidM3s"]+inlet["actualGasM3s"]
    out=avg(flux["outlet"],t0)
    generation=any(r["qualifiedFastFrontEvents"] for r in recv)
    return {"status":"ACTUAL_FAST_FRONTS_OBSERVED_PHYSICAL_HOLD" if generation else
                     "ACTUAL_NO_DISCRIMINATED_FAST_FRONTS_PHYSICAL_HOLD",
            "source":ref["source"],"model":g,"numericalCompletion":True,
            "observationStartS":t0,"observationEndS":T,"maxSamplingGapS":dt,
            "stationResults":recv,"inletFlow":inlet,"meanOutletM3s":out,
            "totalVolumetricFluxResidualPct":100*abs(out-total_in)/total_in,
            "physicalQualification":"HOLD_NO_FULL_PIPE_300S_OR_EQUIVALENT_INLET_AND_RAW_PROBE_SIGNALS",
            "forceQualification":"HOLD_TAY_THORPE_SIGNED_TIME_SERIES_NOT_AVAILABLE_SEPARATE_BEND",
            "scope":ref["limitations"],"detection":"Three threshold sensitivities, one-to-one matched fronts, conservative speed lower bound; no fabricated generation."}

if __name__=="__main__":
    root=pathlib.Path(sys.argv[1])
    if "--self-test" in sys.argv:
        # Threshold tests distinguish an initially filled station, a slow wave and a fast front.
        actual=fronts([(0,1),(1,1),(2,.4),(3,.9),(4,.9),(5,.4),(6,.9)],1)
        assert len(actual)==2 and all(math.isclose(a,b) for a,b in zip(actual,[2.6,5.6]))
        assert pair([1],[1.3],.7,5.251,.002)==[]
        assert len(pair([1],[1.1],.7,5.251,.002))==1
        assert pair([1],[1.1,1.12],.7,5.251,.002)==[]
        print("Classifier self-test passed")
    else:
        try:
            result=analyse(root)
        except Exception as e:
            result={"status":"HOLD_SOLVER_OR_DATA","numericalCompletion":False,"reason":repr(e)}
            log=root/"log.interFoam"; receipt=root/"qualification-status.txt"
            if receipt.exists():result["executionStatus"]=receipt.read_text().strip()
            if log.exists():
                times=re.findall(r"(?m)^Time = ([-+\d.eE]+)\s*$",log.read_text())
                if times:result["lastLoggedTimeS"]=float(times[-1])
        (root/"slug-comparison.json").write_text(json.dumps(result,indent=2)+"\n")
        print(json.dumps(result,indent=2))
        if not result["numericalCompletion"]:sys.exit(1)
