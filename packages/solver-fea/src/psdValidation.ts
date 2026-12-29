import type {ModalPsdFatigueSpec,CylinderShellSpec,AivJunctionPsdInput} from "@g3d/core-contracts";
const finite=(v:number)=>Number.isFinite(v),positive=(v:number)=>finite(v)&&v>0;
export function validateCylinderShell(spec:CylinderShellSpec):void{
 if(!positive(spec.outerDiameterMm)||!positive(spec.wallThicknessMm)||spec.wallThicknessMm>=spec.outerDiameterMm/2||!positive(spec.unsupportedLengthM)||!positive(spec.youngsModulusPa)||!positive(spec.densityKgM3)||!finite(spec.poissonsRatio)||spec.poissonsRatio<=-1||spec.poissonsRatio>=.5)throw Error("Invalid physical cylinder, elastic properties or span.");
 if(spec.wallThicknessMm>=spec.outerDiameterMm/10)throw Error("Thin-shell frequency approximation not qualified for D/t <= 10.");
}
export function validateModalPsd(spec:ModalPsdFatigueSpec):void{
 if(!spec.modes.length||!spec.inputPsd.length||!finite(spec.freqMinHz)||!finite(spec.freqMaxHz)||spec.freqMinHz<0||spec.freqMaxHz<=spec.freqMinHz||!positive(spec.wallThicknessMm)||!finite(spec.exposureHours)||spec.exposureHours<0||!finite(spec.scf??1)||(spec.scf??1)<1||!positive(spec.numFreqSteps))throw Error("PSD requires valid band, thickness, exposure, SCF >=1 and modes/anchors.");
 if(spec.modes.some(m=>!positive(m.frequencyHz)||!positive(m.modalMassKg)||!finite(m.dampingRatio)||m.dampingRatio<=0||m.dampingRatio>=1||!finite(m.modalStressPa)||!finite(m.modalParticipation)))throw Error("Invalid modal frequency, mass, damping or signed participation.");
 const a=[...spec.inputPsd].sort((x,y)=>x.frequencyHz-y.frequencyHz);
 if(a.some((p,i)=>!finite(p.frequencyHz)||p.frequencyHz<0||!finite(p.psdValue)||p.psdValue<0||(i>0&&p.frequencyHz===a[i-1].frequencyHz)))throw Error("PSD anchors must be finite, nonnegative and unique.");
 if(a.length>1&&(a[0].frequencyHz>spec.freqMinHz||a.at(-1)!.frequencyHz<spec.freqMaxHz))throw Error("PSD anchors do not span the requested band; no extrapolation.");
}
export function validateAivPsd(input:AivJunctionPsdInput):void{
 if(!finite(input.soundPowerPwlDb)||!positive(input.gasDensityKgM3)||!positive(input.speedOfSoundMs)||!finite(input.dampingRatio)||input.dampingRatio<=0||input.dampingRatio>=1||!finite(input.scf)||input.scf<1||!finite(input.exposureHours)||input.exposureHours<0)throw Error("Invalid acoustic power, gas properties, damping, SCF or exposure.");
}
