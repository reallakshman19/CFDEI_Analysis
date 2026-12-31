import type {Vec3} from "./math3d";
/** One source time, fluid-on-structure signed SI force, explicit common frame.
 * The reference is an independently integrated patch force/moment, not a fitted target. */
export interface SurfaceTractionSource {
 sourceId:string; sourceMeshId:string; targetMeshId:string; frameId:string; patchId:string;
 evidenceRef:string; timeS:number; loadBasis:"PRESSURE_ONLY"|"TOTAL_TRACTION";
 pressureBasis:string; fullPatchReviewed:boolean; expectedFaceCount:number;
 maxOffsetM:number; momentOriginM:Vec3;
 sourceVertices:{id:string;positionM:Vec3}[];
 sourceFaces:{id:string;vertices:[string,string,string,string];forceN:Vec3;centroidM:Vec3}[];
 targetNodes:{id:string;sourceVertexId:string;positionM:Vec3}[];
 targetFaces:{sourceFaceId:string;nodes:[string,string,string,string]}[];
 referenceForceN:Vec3;referenceMomentNm:Vec3;
}
export interface SurfaceTractionReceipt {
 method:"CONFORMING_FACE_CENTROID_WORK_CONJUGATE";
 status:"HOLD_STRUCTURAL_SOLVE_AND_FATIGUE";
 source:SurfaceTractionSource;
 nodalLoads:{id:string;positionM:Vec3;forceN:Vec3;coupleNm:Vec3}[];
 sourceForceN:Vec3;sourceMomentNm:Vec3;targetForceN:Vec3;targetMomentNm:Vec3;
 referenceForceErrorPct:number;referenceMomentErrorPct:number;
 forceResidualRelative:number;momentResidualRelative:number;virtualWorkResidualRelative:number;
 maxActualOffsetM:number;
 limitations:string[];
}

/** Explicit structural shell settings, no inferred supports or wall properties. */
export interface SurfaceTractionShellSettings {
 reviewConfirmed:boolean; modelEvidenceRef:string; thicknessM:number; youngsModulusPa:number; poissonsRatio:number; densityKgM3:number;
 fixedNodeIds:string[];
 /** Optional structural-only subdivision of original paired Q4 faces; no new loads. */
 refinementLevels?:0|1|2;
}
export interface SurfaceTractionShellResult {
 method:"LINEAR_MITC4_MAPPED_TRACTION_STATIC";
 status:"HOLD_WELD_STRESS_AND_FATIGUE";
 runtime:"ISOLATED_RUST_WASM";
 sourceId:string;targetMeshId:string;settings:SurfaceTractionShellSettings;
 nodeIds:string[];nodeCoordsM:number[];quads:number[];
 displacementM:number[];nodalSurfaceVmPa:number[];
 maxDisplacementM:number;maxSurfaceVmPa:number;
 convergence:{level:number;nodes:number;maxDisplacementM:number;maxSurfaceVmPa:number;wasmMemoryBytes:number}[];
}
