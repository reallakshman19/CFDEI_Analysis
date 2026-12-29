import type {
  EngineeringMaterialProps,
  FeaAuditWarning,
  FeaStudySpec,
  Generic3dDocument,
  VolumeMeshPayload,
} from "@g3d/core-contracts";

export const DIRECT_SOLVER_DOF_CUTOFF = 1800;
export const BROWSER_PEAK_RAM_BUDGET_BYTES = 1.6 * 1024 * 1024 * 1024;

export function estimateStudyMemory(mesh: VolumeMeshPayload): {
  dofCount: number;
  recommendedSolver: "direct_ldlt" | "pcg_amg";
  estimatedPeakBytes: number;
} {
  const nodeCount = Math.floor(mesh.nodeCoordsF64.length / 3);
  const isQuad = mesh.elementType === "quad4";
  const dofCount = nodeCount * (isQuad ? 6 : 3);
  const recommendedSolver = dofCount <= DIRECT_SOLVER_DOF_CUTOFF ? "direct_ldlt" : "pcg_amg";
  const nnzEstimate = dofCount * (mesh.elementType === "tet10" ? 81 : isQuad ? 72 : 45);
  const choleskyFill = isQuad ? 6 : Math.min(28, Math.max(4, Math.pow(dofCount / 1000, 0.38) * 5.5));
  const sparseBytes = nnzEstimate * choleskyFill * 8 + dofCount * 16 * 8;
  const directBytes = recommendedSolver === "direct_ldlt" ? dofCount * dofCount * 8 : sparseBytes;
  return { dofCount, recommendedSolver, estimatedPeakBytes: Math.max(sparseBytes, directBytes) };
}

export function resolveStudyMaterial(
  doc: Generic3dDocument,
  study: FeaStudySpec
): { materialName: string; props: EngineeringMaterialProps } {
  if(!study.targetNodeIds.length)throw new Error("Specify target solids and engineering material before solving.");
  const materialIds=new Set<string>();
  for(const nodeId of study.targetNodeIds){const node=doc.nodes[nodeId];if(!node||!("materialId" in node)||!doc.materials[node.materialId]?.engineering)throw new Error(`Target ${nodeId} has no assigned engineering material.`);materialIds.add(node.materialId);}
  if(materialIds.size!==1)throw new Error("Mixed-material targets are not supported by this single-material solver; split the study.");
  const material=doc.materials[[...materialIds][0]];
  return {materialName:material.name,props:material.engineering!};
}

export function auditStudyPreFlight(
  study: FeaStudySpec,
  mesh: VolumeMeshPayload,
  materialName: string,
  props: EngineeringMaterialProps
): FeaAuditWarning[] {
  const warnings: FeaAuditWarning[] = [];
  if (mesh.qualityStats.invertedElementCount > 0) {
    warnings.push({
      severity: "error",
      code: "INVERTED_ELEMENTS",
      message: `${mesh.qualityStats.invertedElementCount} inverted or zero-volume ${mesh.elementType === "quad4" ? "quads" : "tetrahedra"} detected. Remesh before trusting results.`,
    });
  } else if (mesh.qualityStats.minScaledJacobian < 0.1) {
    warnings.push({
      severity: "warning",
      code: "LOW_ELEMENT_QUALITY",
      message: `Minimum scaled Jacobian is ${mesh.qualityStats.minScaledJacobian.toFixed(3)} (< 0.10). Local peak stresses may be inaccurate.`,
    });
  }
  if(mesh.elementType==="tet4")warnings.push({severity:"warning",code:"TET4_BENDING_SENSITIVITY",message:"Linear Tet4 can be excessively stiff in slender bending. Compare mesh refinement and Tet10 before accepting bending displacement/stress."});
  if (study.constraints.length === 0) {
    warnings.push({
      severity: "error",
      code: "UNCONSTRAINED_RIGID_BODY",
      message: "No supports or constraints assigned. The model has unconstrained rigid-body modes.",
    });
  }
  if (study.loads.length === 0) {
    warnings.push({
      severity: "warning",
      code: "NO_LOADS",
      message: "No external loads or gravity assigned; displacements and stresses will be zero.",
    });
  }
  if (props.poissonsRatio <= -0.99 || props.poissonsRatio >= 0.495) {
    warnings.push({
      severity: "error",
      code: "INVALID_POISSON",
      message: `Poisson's ratio (${props.poissonsRatio}) is outside valid compressible elastic range (-1, 0.495).`,
    });
  }
  if (props.isAnisotropicFdm) {
    const factor = props.zAxisStrengthFactor ?? 0.65;
    warnings.push({
      severity: "warning",
      code: "FDM_ANISOTROPY",
      message: `Material "${materialName}" is marked as FDM 3D-printed. Safety factor applies a ${(factor * 100).toFixed(0)}% conservative interlayer knockdown.`,
    });
  }
  const mem = estimateStudyMemory(mesh);
  if (mem.estimatedPeakBytes > BROWSER_PEAK_RAM_BUDGET_BYTES) {
    warnings.push({
      severity: "error",
      code: "MEMORY_BUDGET_EXCEEDED",
      message: `Estimated peak memory (${(mem.estimatedPeakBytes / 1e9).toFixed(2)} GB for ${mem.dofCount.toLocaleString()} DOFs) exceeds browser safety cap.`,
    });
  }
  return warnings;
}
