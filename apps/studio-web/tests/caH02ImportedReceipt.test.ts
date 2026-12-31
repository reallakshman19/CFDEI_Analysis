import {it,expect} from "vitest";
import {parseMultiphaseBenchmarkReceipt} from "../src/ui/multiphaseBenchmarkReceipt";
it("independently checks compact slug count/time and never grants physical qualification",()=>{
 const duration=30.05;
 const row=(n:number)=>({speedQualifiedEvents:n,frequencyHz:n/duration,signedFrequencyDeltaPct:100*(n/duration/.671841-1),meanTransitLengthProxyOverD:n?6.4:null});
 const value={status:"ACTUAL_MOHMMED_81D_DIAGNOSTIC_PHYSICAL_HOLD",numericalCompletion:true,model:{sourceCase:"MOHMMED_81D_MIDDLE",lengthM:8,diameterM:.074,superficialGasMs:2.094,superficialLiquidMs:.86,durationS:40.1},source:{doi:"10.1016/j.dib.2017.11.026",observations:[{stationM:5.994,approxFrequencyHz:.671841}]},observationSeconds:duration,thresholdSensitivity:{"0.8":row(21),"0.85":row(20),"0.9":row(0)}};
 const [v]=parseMultiphaseBenchmarkReceipt(JSON.stringify(value));
 expect(v.status).toContain("HOLD_PHYSICAL");expect(v.rows[1].computed).toBe(20/duration);
 expect(v.rows[2].note).toContain("no matched length proxy");expect(v.referenceLegend).toContain("diagnostic");
 expect(()=>parseMultiphaseBenchmarkReceipt(JSON.stringify({...value,observationSeconds:8}))).toThrow();
 expect(()=>parseMultiphaseBenchmarkReceipt(JSON.stringify({...value,model:{...value.model,diameterM:.078}}))).toThrow();
 expect(()=>parseMultiphaseBenchmarkReceipt(JSON.stringify({...value,thresholdSensitivity:{...value.thresholdSensitivity,"0.8":{...row(21),frequencyHz:99}}}))).toThrow();
 const [hold]=parseMultiphaseBenchmarkReceipt(JSON.stringify({status:"HOLD_INCOMPLETE_OR_INVALID_ACTUAL_H02",numericalCompletion:false,reason:"Timeout"}));
 expect(hold.rows).toEqual([]);expect(hold.status).toContain("HOLD");
});
