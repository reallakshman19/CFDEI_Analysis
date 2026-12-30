import {it,expect} from "vitest";
import {parseMultiphaseBenchmarkReceipt} from "../src/ui/multiphaseBenchmarkReceipt";
it("independently reconstructs imported venturi area ratio and retains physical hold",()=>{
 const c={cases:[{case:"bubbly",status:"HOLD_SHORT_WINDOW_AND_MODEL_EQUIVALENCE",records:[{xOverL:.2,computedAreaMeanVoid:.125,measuredAreaIntegralOverNominal:.1,computedIntegralOverSourceNominal:.125,areaErrorPct:0,errorPct:25}]}]};
 const r=parseMultiphaseBenchmarkReceipt(JSON.stringify(c));expect(r[0].rows[0].errorPct).toBeCloseTo(25);expect(r[0].status).toContain("HOLD");
 c.cases[0].records[0].errorPct=0;expect(()=>parseMultiphaseBenchmarkReceipt(JSON.stringify(c))).toThrow();
});
it("no fast fronts remains no measured frequency, uncompleted source rejected",()=>{
 const s={status:"ACTUAL_NO_DISCRIMINATED_FAST_FRONTS_PHYSICAL_HOLD",numericalCompletion:true,stationResults:[{stationM:2.86,weightedMeanHoldup:.4,qualifiedFastFrontEvents:0,fastFrontFrequencyHz:0,publishedApproxHz:.4}]};
 const r=parseMultiphaseBenchmarkReceipt(JSON.stringify(s));expect(r[0].rows[0].note).toBe("No matched fast fronts");expect(r[0].rows[0].reference).toBeUndefined();
 expect(()=>parseMultiphaseBenchmarkReceipt(JSON.stringify({...s,numericalCompletion:false}))).toThrow();
});

it("keeps incomplete matrix cases visible instead of implying full coverage",()=>{const r=parseMultiphaseBenchmarkReceipt(JSON.stringify({runs:{fine:{numericalCompletion:false}}}));expect(r).toHaveLength(1);expect(r[0].status).toContain("HOLD");expect(r[0].rows).toHaveLength(0);});

it("reports missing venturi and absent matrix rows as held without fabricating data",()=>{const v=parseMultiphaseBenchmarkReceipt(JSON.stringify({cases:[{case:"fine",status:"HOLD_INCOMPLETE_ACTUAL_SOLVER",trajectoryCompletion:false,records:[],reason:"actual End absent"}]}));expect(v[0].rows).toEqual([]);expect(v[0].note).toContain("actual End absent");const s=parseMultiphaseBenchmarkReceipt(JSON.stringify({runs:{coarse:{numericalCompletion:false}},missingOrIncomplete:[{tag:"fine"}]}));expect(s.map(x=>x.name)).toEqual(["coarse","fine"]);});
