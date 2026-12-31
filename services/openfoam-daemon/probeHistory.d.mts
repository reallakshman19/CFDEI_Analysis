import type {OpenFoamProbePoint,Vec3} from "@g3d/core-contracts";
export function readPressure(text:string,expected?:readonly Vec3[]):OpenFoamProbePoint[];
export function requestedLocations(dict:string):Vec3[]|undefined;
export function unseenPressure(previous:OpenFoamProbePoint[],next:OpenFoamProbePoint[]):OpenFoamProbePoint[];
export function pressureUnit(field:string):"m²/s²"|"Pa"|"unverified";
export function pressureUpdate(previous:OpenFoamProbePoint[],raw:string,expected:readonly Vec3[]|undefined,finished:boolean):OpenFoamProbePoint[];
