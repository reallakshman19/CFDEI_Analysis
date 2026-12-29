/** OpenFOAM v2512 names snappy triSurface regions <surface>_<region>.
 * Background external tunnel keeps inlet/outlet; internal surface removes the background. */
export function openFoamPatchNames(internal:boolean,surfaceName="pipeInterior") {
 return internal ? {inlet:`${surfaceName}_inlet`,outlet:`${surfaceName}_outlet`,wall:`${surfaceName}_pipeWall`} : {inlet:"inlet",outlet:"outlet",wall:surfaceName};
}
