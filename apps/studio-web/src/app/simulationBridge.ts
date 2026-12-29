import {
  createCancelToken,
  createReqId,
  signalCancelToken,
  type FeaResultPayload,
  type FeaStudySpec,
  type Generic3dDocument,
  type SolidKernelPort,
  type Vec3,
  type VolumeMeshPayload,
  type WorkerCancelToken,
  type WorkerProgress,
} from "@g3d/core-contracts";
import type { SimulationActions, SimulationRunOutput } from "../ui/SimulateInspector";
import { loadMesherOnDemand } from "./lazyMesher";
import { loadSolverOnDemand } from "./lazySolver";

function triggerBrowserDownload(filename: string, data: BlobPart, mimeType: string): void {
  const blob = new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Validate the selected body and current display topology before mapping.
 * Legacy numeric source tags remain explicit, never used for a witnessed pick. */
async function collectReferencedFaceTags(kernel: SolidKernelPort, doc: Generic3dDocument, study: FeaStudySpec, targetNodeId: string): Promise<Record<number, string>> {
  if(study.targetNodeIds.length>1)throw new Error("This study bridge supports one selected CAD body only.");
  const refs=[...study.constraints.flatMap(c=>c.targets),...study.loads.flatMap(l=>l.kind==="gravity"?[]:l.targets),
    ...(study.thermalSettings?.boundaries??[]).flatMap(t=>t.targets),...(study.meshSettings.localRefinements??[]).map(z=>z.target)];
  const faceTagMap:Record<number,string>={};
  const witnessed=refs.some(t=>t.signature?.includes("|pt:"));
  const faceIds=witnessed?new Set((await kernel.evaluateNode(doc,targetNodeId)).mesh.faceGroupIds??[]):null;
  for(const t of refs){
    if(t.kind!=="face" || t.nodeId!==targetNodeId)throw new Error("Analysis target is not a face of the selected CAD body.");
    if(t.signature?.includes("|pt:")){
      if(!faceIds?.has(t.entityId))throw new Error("Selected face is stale after CAD edit. Rebind the analysis target.");
      faceTagMap[t.entityId]=t.signature;
    } else if(!faceTagMap[t.entityId])faceTagMap[t.entityId]=`face_${t.entityId}`;
  }
  return faceTagMap;
}
export function createSimulationBridge(kernel: SolidKernelPort): SimulationActions {
  let activeCancelToken: WorkerCancelToken | null = null;

  return {
    async generateMeshOnly(
      doc: Generic3dDocument,
      study: FeaStudySpec,
      onProgress: (ev: WorkerProgress) => void
    ): Promise<VolumeMeshPayload> {
      const targetNodeId = study.targetNodeIds[0] ?? doc.rootNodeIds[doc.rootNodeIds.length - 1];
      if (!targetNodeId) throw new Error("Add at least one solid body before meshing.");

      const reqId = createReqId("mesh");
      activeCancelToken = createCancelToken(reqId);
      try {
        onProgress({ reqId, kind: "progress", progress: 8, stage: "brep", detail: "Exporting lossless .brep from OCCT" });
        if (!kernel.exportBRep) throw new Error("Active solid kernel does not support lossless B-Rep export.");
        const brepBytes = await kernel.exportBRep(doc, targetNodeId, "brep");
        const mesher = await loadMesherOnDemand();
        return await mesher.generateVolumeMesh(
          brepBytes, study.meshSettings, await collectReferencedFaceTags(kernel, doc, study, targetNodeId),
          (ev) => onProgress({ ...ev, progress: Math.round(15 + ev.progress * 0.85) }),
          activeCancelToken
        );
      } finally {
        activeCancelToken = null;
      }
    },

    async runStudy(
      doc: Generic3dDocument,
      study: FeaStudySpec,
      onProgress: (ev: WorkerProgress) => void,
      cachedMesh?: VolumeMeshPayload | null
    ): Promise<SimulationRunOutput> {
      const targetNodeId = study.targetNodeIds[0] ?? doc.rootNodeIds[doc.rootNodeIds.length - 1];
      if (!targetNodeId) throw new Error("Add at least one solid body before running a simulation.");

      const reqId = createReqId("sim");
      activeCancelToken = createCancelToken(reqId);

      try {
        let mesh = cachedMesh ?? null;
        if (mesh) {
          onProgress({ reqId, kind: "progress", progress: 50, stage: "mesh", detail: `Reusing ${mesh.qualityStats.elementCount.toLocaleString()} cached elements` });
        } else {
          onProgress({ reqId, kind: "progress", progress: 5, stage: "brep", detail: "Exporting lossless .brep from OCCT" });
          if (!kernel.exportBRep) throw new Error("Active solid kernel does not support lossless B-Rep export.");
          const brepBytes = await kernel.exportBRep(doc, targetNodeId, "brep");

          const mesher = await loadMesherOnDemand();
          mesh = await mesher.generateVolumeMesh(
            brepBytes, study.meshSettings, await collectReferencedFaceTags(kernel, doc, study, targetNodeId),
            (ev) => onProgress({ ...ev, progress: Math.round(10 + ev.progress * 0.4) }),
            activeCancelToken
          );
        }

        const solver = await loadSolverOnDemand();

        if (study.analysisType === "modal") {
          if (!solver.solveModal) throw new Error("Active solver does not support modal analysis.");
          const modalResult = await solver.solveModal(
            doc, study, mesh,
            (ev) => onProgress({ ...ev, progress: Math.round(50 + ev.progress * 0.5) }),
            activeCancelToken
          );
          return { mesh, modalResult };
        }

        if (study.analysisType === "thermal_steady") {
          if (!solver.solveThermal) throw new Error("Active solver does not support thermal analysis.");
          const thermalResult = await solver.solveThermal(
            doc, study, mesh,
            (ev) => onProgress({ ...ev, progress: Math.round(50 + ev.progress * 0.5) }),
            activeCancelToken
          );
          return { mesh, thermalResult };
        }

        if (study.analysisType === "coupled_thermal_static") {
          if (!solver.solveThermal) throw new Error("Active solver does not support coupled thermal solve.");
          const thermalResult = await solver.solveThermal(
            doc, study, mesh,
            (ev) => onProgress({ ...ev, progress: Math.round(50 + ev.progress * 0.25) }),
            activeCancelToken
          );
          const staticResult = await solver.solveStudy(
            doc, study, mesh,
            (ev) => onProgress({ ...ev, progress: Math.round(75 + ev.progress * 0.25) }),
            activeCancelToken,
            thermalResult.nodalTempF64
          );
          return { mesh, thermalResult, staticResult };
        }

        const staticResult = await solver.solveStudy(
          doc, study, mesh,
          (ev) => onProgress({ ...ev, progress: Math.round(50 + ev.progress * 0.5) }),
          activeCancelToken
        );
        return { mesh, staticResult };
      } finally {
        activeCancelToken = null;
      }
    },

    async solveHarmonic(doc,study,mesh,settings){
      const solver=await loadSolverOnDemand();if(!solver.solveHarmonic)throw Error("Solid FE harmonic solver unavailable.");
      const targetNodeIds=study.targetNodeIds.length?study.targetNodeIds:doc.rootNodeIds.slice(-1);if(targetNodeIds.length!==1)throw Error("Harmonic FE requires one current mesh target."); return solver.solveHarmonic(doc,{...study,targetNodeIds},mesh,settings);
    },
    async sliceVolumeMesh(mesh: VolumeMeshPayload, result: FeaResultPayload, scalarArray: Float32Array, planeNormal: Vec3, planeOffset: number) {
      const solver = await loadSolverOnDemand();
      if (!solver.sliceVolumeMesh) throw new Error("Volumetric slicing unavailable on current solver.");
      return solver.sliceVolumeMesh(mesh, result, scalarArray, planeNormal, planeOffset);
    },

    async linearizeStress(mesh: VolumeMeshPayload, result: FeaResultPayload, pointA: Vec3, pointB: Vec3, numSamples = 41) {
      const solver = await loadSolverOnDemand();
      if (!solver.linearizeStress) throw new Error("ASME stress linearization unavailable on current solver.");
      return solver.linearizeStress(mesh, result, pointA, pointB, numSamples);
    },

    cancelActiveJob() {
      if (activeCancelToken) signalCancelToken(activeCancelToken);
    },

    async exportStep(doc: Generic3dDocument, nodeId: string) {
      if (!kernel.exportBRep) throw new Error("STEP export unavailable on current kernel.");
      const bytes = await kernel.exportBRep(doc, nodeId, "step");
      const safe = new Uint8Array(bytes.byteLength);
      safe.set(bytes);
      triggerBrowserDownload(`${doc.name.replace(/\s+/g, "_")}.step`, safe, "application/step");
    },

    async exportCalculixInp(doc: Generic3dDocument, study: FeaStudySpec, mesh: VolumeMeshPayload) {
      const { exportCalculixInp } = await import("@g3d/exporter-fea");
      triggerBrowserDownload(`${study.id}.inp`, exportCalculixInp(doc, study, mesh), "text/plain;charset=utf-8");
    },

    async exportParaViewVtu(mesh: VolumeMeshPayload, result?: FeaResultPayload) {
      const { exportParaViewVtu } = await import("@g3d/exporter-fea");
      triggerBrowserDownload("fea_results.vtu", exportParaViewVtu(mesh, result), "application/xml;charset=utf-8");
    },
  };
}
