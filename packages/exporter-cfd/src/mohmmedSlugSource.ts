/** Mohmmed et al. (2018), CC BY 4.0, original public supplementary workbooks
 * independently read at mmc3 sheet 2 D15, mmc4 sheet 2 D13, mmc2 sheet 1 F21.
 * No raw data included; source values used only in explicit bounded diagnostic. */
export const MOHMMED_SLUG_SOURCE = {
 doi:"10.1016/j.dib.2017.11.026",
 source:"Mohmmed, Nasif, Al-Kayiem (2018), original supplementary mmc2/3/4; 81D station",
 diameterM:.074,lengthM:8,superficialLiquidMs:.86,superficialGasMs:2.094,
 nominalTemperatureK:297.15,nominalPressurePa:101300,
 cameraFramesPerSecond:1000,measurementDurationS:null,
 observations:[{stationM:5.994,approxFrequencyHz:.671841,meanSlugLengthOverD:6.459}],
 translationSpeedMsUnspecifiedStation:3.94,
 upstreamStation:"54D workbook vs 58D article; excluded",
 reportedFluidProperties:"Not reported individually; calculated/nominal water-air properties in numerical case, not measurements",
};
export const MOHMMED_PROBE_STATIONS=[.74,2.96,5.846,5.994,6.142,7.4];
export function mohmmedChordLayout(d:number,stations:number[]){
 const n=32,points=stations.flatMap(x=>Array.from({length:n},(_,k)=>[x,d*((k+.5)/n-.5),0]));
 return {kind:"VERTICAL_CHORD_SURROGATE_NOT_SOURCE_CAMERA",pointsPerStation:n,points,stationsM:stations,
  comparisonSampleHz:500,commonObservationStartS:10,minimumObservationSeconds:30,thresholds:[.8,.85,.9],
  referenceStationM:5.994,note:"Virtual alpha chord, not camera segmentation. 500 Hz interpolants are not independent samples. Primary .85 threshold, all sensitivities reported."};
}
export function mohmmedChordFunction(layout:ReturnType<typeof mohmmedChordLayout>):string{
 return "virtualChord { type probes; libs (sampling); fields (alpha.water); interpolationScheme cellPoint; fixedLocations true; includeOutOfBounds true; writeControl timeStep; writeInterval 1; probeLocations ("+layout.points.map(p=>"("+p.join(" ")+")").join(" ")+"); }";
}
