import type { PipingNetworkSpec } from "@g3d/core-contracts";
import { ASME_PIPE_SCHEDULES } from "@g3d/ei-aviff";
import {
  countRenderableTriangles,
  PipingDrawTool,
  PipingOverlayLayer,
  resolvePipingFocusPoint,
} from "@g3d/viewport-gpu";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  applyCanvasNodeMove,
  applyCanvasPipingDraw,
  applyCanvasQuickAction,
} from "../src/ui/piping/pipingCanvasActions";
import {
  formatPipingEntityLabel,
  formatSegmentDisplay,
  matchScheduleNps,
} from "../src/ui/piping/pipingDisplayUtils";

const SAMPLE_NET: PipingNetworkSpec = {
  id: "ux_net",
  name: "UX Modeller Net",
  nodes: [
    { id: "n1", label: "S-08", positionM: [0, 0.8, 0], kind: "anchor" },
    { id: "n2", label: "route:4a44b0aa-397b-4858-9f58", positionM: [4, 0.8, 0], kind: "elbow" },
    { id: "n3", label: "S-12", positionM: [4, 0.8, 3], kind: "free" },
  ],
  segments: [
    {
      id: "seg1",
      label: "route:dbaa1d83-fa91-4858-abc",
      startNodeId: "n1",
      endNodeId: "n2",
      npsLabel: '0.75"',
      schedule: "40",
      outerDiameterMm: 114.3,
      wallThicknessMm: 6.02,
      fluidPhase: "gas",
      fluidDensityKgM3: 22,
      fluidVelocityMs: 25,
      speedOfSoundMs: 420,
      operatingPressurePa: 25e5,
      supportClass: "medium",
    },
  ],
};

describe("3D Canvas Modeller UX & Interactive Piping Routing", () => {
  it("counts real renderable triangles inside PipingOverlayLayer instead of reporting 0 tris", () => {
    const layer = new PipingOverlayLayer();
    layer.setNetwork(SAMPLE_NET, null, "n1");
    const stats = countRenderableTriangles(layer.root);
    expect(stats.triangleCount).toBeGreaterThan(100);
    expect(stats.meshCount).toBeGreaterThan(2);
    layer.dispose();
  });

  it("previews cardinal axis runs, snaps magnetically to existing nodes, and commits draw & move operations", () => {
    const tool = new PipingDrawTool();
    tool.setOptions({ fromNodeId: "n3", outerDiameterMm: 114.3, gridSnapM: 0.5, planeMode: "horizontal", axisLock: "auto" });

    // Ray aimed near n1 [0, 0.8, 0] -> magnetic snap tie
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
    const camPos = new THREE.Vector3(0, 10, 8);
    const snapInfo = tool.updateHover(ray, camPos, SAMPLE_NET, true);
    expect(snapInfo?.snapNodeId).toBe("n1");
    expect(snapInfo?.axisLabel).toBe("TIE");
    const tieCommit = tool.buildCommitPayload(SAMPLE_NET);
    expect(tieCommit?.snapNodeId).toBe("n1");

    const schedules = ASME_PIPE_SCHEDULES;
    const tied = applyCanvasPipingDraw(SAMPLE_NET, tieCommit!, schedules);
    expect(tied?.nextNet.segments.length).toBe(2);

    // Ray aimed out along +Z from n3 [4, 0.8, 6.4] -> axis-locked +Z quantized to 0.5m
    const rayExt = new THREE.Raycaster(new THREE.Vector3(4.1, 10, 6.4), new THREE.Vector3(0, -1, 0));
    const extInfo = tool.updateHover(rayExt, camPos, SAMPLE_NET, true);
    expect(extInfo?.snapNodeId).toBeNull();
    expect(extInfo?.axisLabel).toBe("+Z");
    expect(extInfo?.deltaM[2]).toBeCloseTo(3.5, 2);

    const extCommit = tool.buildCommitPayload(SAMPLE_NET);
    const extruded = applyCanvasPipingDraw(SAMPLE_NET, extCommit!, schedules);
    expect(extruded?.nextNet.nodes.length).toBe(4);
    expect(extruded?.nextNet.segments.length).toBe(2);

    // 3D Node drag & quick kind toggle + focus center resolution
    const moved = applyCanvasNodeMove(SAMPLE_NET, "n2", [5.25, 1.2, 0]);
    expect(moved.nodes.find((n) => n.id === "n2")?.positionM).toEqual([5.25, 1.2, 0]);
    const anc = applyCanvasQuickAction(moved, { kind: "node", id: "n3" }, { type: "toggleKind", kind: "anchor" });
    expect(anc?.nextNet.nodes.find((n) => n.id === "n3")?.kind).toBe("anchor");
    expect(resolvePipingFocusPoint(SAMPLE_NET, "segment", "seg1")).toEqual([2, 0.8, 0]);
    tool.dispose();
  });

  it("protects exact source-bound nodes from direct edit and loss of source identity",()=>{
    const bound={...SAMPLE_NET,nodes:[{...SAMPLE_NET.nodes[0],sourceAnchorIds:["s1"]},...SAMPLE_NET.nodes.slice(1)]};
    expect(applyCanvasNodeMove(bound,"n1",[3,4,5])).toBe(bound);
    expect(applyCanvasQuickAction(bound,{kind:"node",id:"n1"},{type:"deleteSelected"})).toBeNull();
    expect(applyCanvasPipingDraw(bound,{fromNodeId:"n1",startM:[0,.8,0],endM:[1,.8,0],deltaM:[1,0,0],snapNodeId:null},ASME_PIPE_SCHEDULES)).toBeNull();
  });
  it("formats raw UUID route labels cleanly and matches ASME NPS strictly by OD", () => {
    const schedules = ASME_PIPE_SCHEDULES;
    expect(matchScheduleNps('0.75"', 114.3, schedules)).toBe("4");
    expect(matchScheduleNps('8"', 219.1, schedules)).toBe("8");
    expect(formatPipingEntityLabel("route:4a44b0aa-397b-4858-9f58", "Node")).toBe("Node-4A44B0");
    expect(formatSegmentDisplay(SAMPLE_NET.segments[0], SAMPLE_NET)).toBe('0.75" S-08 → N-4A44B0');
  });
});
