/** Explicit absolute SI thermodynamic receipt. Raw WMS measurements are independent
 * comparisons, never boundary conditions. No implied EOS service in browser. */
export interface EquilibriumFlashSource {
 caseId:string;runId:string;sourceRef:string;paperRef:string;attribution:string;
 eos:string;eosRef:string;fluid:string;upstreamPhase:"LIQUID";
 upstreamPressureAbsPa:number;upstreamTemperatureK:number;upstreamSaturationTemperatureK:number;
 feedPressureAbsPa:number;feedMeasuredTemperatureK:number;feedSaturationTemperatureK:number;
 upstreamEnthalpyJkg:number;satLiquidH_Jkg:number;satVapourH_Jkg:number;
 satLiquidDensityKgM3:number;satVapourDensityKgM3:number;
 massFlowKgS:number;lengthM:number;diameterM:number;
 measured:{stationM:number;meanVoid:number;sampleCount:number;sampleRateHz:number;rawSha256:string}[];
 sourceEstimatedQuality:number;sourceEstimatedQualityBasis:"ISENTHALPIC_ESTIMATE_NOT_MEASURED";
}
export interface EquilibriumFlashSettings {
 cells:number;dtS:number;durationS:number;propertiesReviewed:boolean;
}
export interface EquilibriumFlashResult {
 method:"PRESSURE_CONTROLLED_1D_FV_EQUILIBRIUM_ENTHALPY";
 status:"HOLD_3D_VALVE_FLASHING_AND_LOADS";
 source:EquilibriumFlashSource;settings:EquilibriumFlashSettings;
 maxRelativeCellMassResidual:number;maxRelativeCellEnthalpyResidual:number;
 globalMassResidualKg:number;globalEnthalpyResidualJ:number;
 relativeGlobalMassResidual:number;relativeGlobalEnthalpyResidual:number;
 inputEnergyJ:number;outputEnergyJ:number;inputMassKg:number;outputMassKg:number;
 finalInventoryKg:number;initialInventoryKg:number;finalInventoryJ:number;initialInventoryJ:number;
 equilibriumMassQuality:number;equilibriumVoid:number;finalMassQualityMin:number;finalMassQualityMax:number;
 syntheticStartupHistory:{timeS:number;stationVoid:number[]}[];
 stations:{stationM:number;measuredMeanVoid:number;calculatedVoid:number;absoluteErrorPctPoints:number;relativeErrorPct:number}[];
 steadyDeviationPctPoints:number;steadyReached:boolean;limitations:string[];
}
