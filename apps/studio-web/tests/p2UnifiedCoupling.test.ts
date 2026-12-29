import {
  applyAcousticForcesToPipeStress,
  applyDeltaOp,
  applySurgeThrustsToPipeStress,
  buildPipeStressFromEiNetwork,
  buildTeeSubmodelFromEiNode,
  createDefaultDocument,
  replayDeltas,
  validateDocument,
} from "@g3d/core-contracts";
import { evaluatePipingNetwork } from "@g3d/ei-aviff";
import {
  solveBranchedAcousticNetworkTs,
  solveBranchedSurgeNetworkTs,
  solveNonlinearPipeStressTs,
} from "@g3d/solver-fea";
import { extractActiveCadMeshFromGroup, MultiPhysicsOverlayLayer } from "@g3d/viewport-gpu";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildEiDemoNetwork } from "../src/ui/eiDemoNetworks";

describe("Milestone P2 — Unified Project Model, Closed-Loop Physics Coupling & 3D Overlays", () => {
  it("persists and replays setEngineering deltas inside Generic3dDocument with schema validation", () => {
    const baseDoc = createDefaultDocument("Plant Line-201");
    const eiNet = buildEiDemoNetwork("flare_blowdown_aiv");
    const eiRep = evaluatePipingNetwork(eiNet);
    const { teeSubmodel, couplingLinks } = buildTeeSubmodelFromEiNode(eiNet, eiRep, "n_tee1");

    const nextDoc = applyDeltaOp(baseDoc, {
      type: "setEngineering",
      patch: { pipingNetwork: eiNet, teeSubmodel, couplingLinks },
    });

    expect(validateDocument(nextDoc).ok).toBe(true);
    expect(nextDoc.engineering?.pipingNetwork?.id).toBe("ei_demo_flare_aiv");
    expect(nextDoc.engineering?.teeSubmodel?.sourcePipingNodeId).toBe("n_tee1");
    expect(nextDoc.engineering?.couplingLinks?.length).toBe(1);

    // Replay from empty base produces identical engineering workspace
    const replayed = replayDeltas(baseDoc, [
      {
        docId: baseDoc.id,
        seq: 1,
        timestampIso: "2026-12-28T06:00:00.000Z",
        op: { type: "setEngineering", patch: { pipingNetwork: eiNet, teeSubmodel, couplingLinks } },
      },
    ]);
    expect(replayed.engineering?.teeSubmodel?.mesh.headerOdMm).toBe(508);
    expect(replayed.engineering?.teeSubmodel?.acoustic?.p1Pa).toBe(80e5);
  });

  it("closes EI -> 3D Tee AIV, EI -> B31.3 Stress, V1.1 Acoustic -> B31.3 OCC, and V1.2 Surge -> B31.3 OCC loops", () => {
    const eiNet = buildEiDemoNetwork("flare_blowdown_aiv");
    const eiRep = evaluatePipingNetwork(eiNet);

    // 1. EI -> V2.2 3D Tee AIV Sub-Model
    const teeHandoff = buildTeeSubmodelFromEiNode(eiNet, eiRep, "n_tee1");
    expect(teeHandoff.teeSubmodel.mesh.headerOdMm).toBe(508);
    expect(teeHandoff.teeSubmodel.mesh.branchOdMm).toBeCloseTo(168.3, 1);
    expect(teeHandoff.teeSubmodel.acoustic?.p1Pa).toBe(80e5);
    expect(teeHandoff.teeSubmodel.acoustic?.upstreamAttenuationDb).toBeGreaterThan(0);
    const source=eiNet.nodes.find(n=>n.acousticSource)!.acousticSource!;
    expect(teeHandoff.teeSubmodel.acoustic?.tempK).toBe(source.tempK);
    expect(teeHandoff.teeSubmodel.acoustic?.molecularWeight).toBe(source.molecularWeight);
    expect(teeHandoff.teeSubmodel.acoustic?.gamma).toBe(source.gamma);
    expect(teeHandoff.teeSubmodel.acoustic?.flFactor).toBe(source.flFactor);
    const wide={...eiNet,nodes:eiNet.nodes.map(n=>n.id==="n_tee1"?{...n,branchOdMm:500,sbc:{branchOdMm:500,branchWallMm:8,overhangLengthM:.5,cantileverMassKg:10,bracedTwoPlanes:false,socketWelded:false}}:n)};
    expect(()=>buildTeeSubmodelFromEiNode(wide,eiRep,"n_tee1")).toThrow(/geometry will not be resized/);


    // Upgrading tee weld to full_encirclement_saddle auto-populates reinforcing pad thickness!
    const paddedNet = {
      ...eiNet,
      nodes: eiNet.nodes.map((n) => (n.id === "n_tee1" ? { ...n, weldType: "full_encirclement_saddle" as const } : n)),
    };
    expect(()=>buildTeeSubmodelFromEiNode(paddedNet, evaluatePipingNetwork(paddedNet), "n_tee1")).toThrow(/saddle pad/);

    // 2. EI -> V1.3 Nonlinear Pipe Stress
    const stressHandoff = buildPipeStressFromEiNetwork(eiNet, 95, teeHandoff.couplingLinks);
    expect(stressHandoff.pipeStressSpec.nodesM.length).toBe(eiNet.nodes.length);
    expect(stressHandoff.pipeStressSpec.elements.length).toBe(eiNet.segments.length);
    expect(stressHandoff.pipeStressSpec.sourceBasis?.reviewed).toBe(false);
    expect(stressHandoff.pipeStressSpec.elements.map(e=>e.id)).toEqual(eiNet.segments.map(e=>e.id));
    expect(stressHandoff.pipeStressSpec.supports.every(s=>s.kind==="anchor")).toBe(true);
    expect(()=>solveNonlinearPipeStressTs(stressHandoff.pipeStressSpec)).toThrow(/transfer HELD/);

    // 3. V1.1 Acoustic Network Shaking Forces -> V1.3 B31.3 OCC Loads
    const acSpec = {
      fluidDensityKgM3: 24, speedOfSoundMs: 410, linePressurePa: 40e5,
      nodes: [
        { id: "N0", positionM: [0, 0.5, 0] as [number, number, number], bcKind: "internal" as const },
        { id: "N1", positionM: [6.5, 0.5, 0] as [number, number, number], bcKind: "internal" as const },
        { id: "N2", positionM: [13.5, 0.5, 0] as [number, number, number], bcKind: "open" as const },
      ],
      pipes: [
        { id: "P1", startNode: 0, endNode: 1, innerDiameterMm: 202.7 },
        { id: "P2", startNode: 1, endNode: 2, innerDiameterMm: 202.7 },
      ],
      sources: [{ nodeIndex: 0, qReM3s: 0.02, qImM3s: 0 }],
      freqMinHz: 5, freqMaxHz: 60, numFreqSteps: 80,
    };
    const acRes = solveBranchedAcousticNetworkTs(acSpec);
    const original=JSON.stringify(stressHandoff.pipeStressSpec);
    expect(()=>applyAcousticForcesToPipeStress(stressHandoff.pipeStressSpec, acSpec, acRes, stressHandoff.couplingLinks)).toThrow(/HELD/);
    expect(JSON.stringify(stressHandoff.pipeStressSpec)).toBe(original);

    // 4. V1.2 Surge MOC Bend Thrusts -> V1.3 B31.3 OCC Loads
    const sgSpec = {
      fluidDensityKgM3: 1000, fluidBulkModulusPa: 2.15e9, pipeYoungsModulusPa: 200e9,
      vaporPressurePa: 2339, initialRefPressurePa: 4e5, simulationTimeS: 1.0, minReachesShortestPipe: 4, enableDvcm: true,
      nodes: [
        { id: "Res", positionM: [0, 0, 0] as [number, number, number], kind: "reservoir" as const, reservoirPressurePa: 4e5 },
        { id: "Val", positionM: [120, 0, 0] as [number, number, number], kind: "valve" as const, valve: { downstreamPressurePa: 0, closeStartS: 0, closeDurationS: 0.05 } },
      ],
      pipes: [{ id: "L1", startNode: 0, endNode: 1, innerDiameterMm: 200, wallThicknessMm: 8, lengthOverrideM: 120, darcyFriction: 0.015, initialFlowM3s: 0.08 }],
    };
    const sgRes = solveBranchedSurgeNetworkTs(sgSpec);
    expect(()=>applySurgeThrustsToPipeStress(stressHandoff.pipeStressSpec, sgSpec, sgRes, stressHandoff.couplingLinks)).toThrow(/HELD/);
    expect(JSON.stringify(stressHandoff.pipeStressSpec)).toBe(original);
  });

  it("extracts active 3D CAD mesh for OpenFOAM and renders deformed B31.3 pipe & VTK slice overlays in Three.js", () => {
    const cadGroup = new THREE.Group();
    const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.2), new THREE.MeshBasicMaterial());
    boxMesh.name = "cad_valve_body";
    boxMesh.position.set(1.0, 0.5, 0.0);
    cadGroup.add(boxMesh);

    const extracted = extractActiveCadMeshFromGroup(cadGroup, "cad_valve_body");
    expect(extracted).not.toBeNull();
    expect(extracted!.indices.length).toBe(36); // 12 triangles = 36 indices
    // Verify world translation (+1.0 on X) was baked into extracted coordinates
    let minX = Infinity;
    for (let i = 0; i < extracted!.positions.length; i += 3) minX = Math.min(minX, extracted!.positions[i]);
    expect(minX).toBeCloseTo(0.8, 3);

    const eiNet = buildEiDemoNetwork("flare_blowdown_aiv");
    const { pipeStressSpec } = buildPipeStressFromEiNetwork(eiNet, 120);
    const reviewed={...pipeStressSpec,sourceBasis:{...pipeStressSpec.sourceBasis!,reviewed:true},supports:[{kind:"anchor" as const,nodeIndex:0}],elements:pipeStressSpec.elements.map(e=>({...e,fittingKind:"straight" as const}))};
    const stressRes=solveNonlinearPipeStressTs(reviewed);

    const overlay = new MultiPhysicsOverlayLayer();
    overlay.setPipeStressResult(reviewed, stressRes, 25);
    expect(overlay.hasPipeStress).toBe(true);
    expect(overlay.computeBounds().isEmpty()).toBe(false);

    overlay.setOpenFoamVtkSlice({
      pointCount: 4, triangleCount: 2,
      positionsF32: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
      indicesU32: new Uint32Array([0, 1, 2, 0, 2, 3]),
      speedMsF32: new Float32Array([10, 15, 12, 8]),
      pressureF32: new Float32Array([50, -10, -20, 40]),
      boundsMin: [0, 0, 0], boundsMax: [1, 1, 0], maxSpeedMs: 15, minPressure: -20, maxPressure: 50,
    }, "velocity");
    expect(overlay.hasCfdSlice).toBe(true);
    overlay.dispose();
  });
});
