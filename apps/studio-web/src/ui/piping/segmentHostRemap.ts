import type { PipingNodeSpec } from "@g3d/core-contracts";

/** Update any node attachments bound to `oldSegId` at `targetNodeId` so split/jog edits preserve incidence. */
export function remapNodeSegmentHost(
  node: PipingNodeSpec,
  targetNodeId: string,
  oldSegId: string,
  newSegId: string
): PipingNodeSpec {
  if (node.id !== targetNodeId || oldSegId === newSegId) return node;
  const remap = <T extends { hostSegmentId?: string }>(att: T | undefined): T | undefined =>
    att?.hostSegmentId === oldSegId ? { ...att, hostSegmentId: newSegId } : att;
  return {
    ...node,
    acousticSource: remap(node.acousticSource),
    sbc: remap(node.sbc),
    deadLeg: remap(node.deadLeg),
    thermowell: remap(node.thermowell),
    supports: node.supports?.map((s) => remap(s)!),
  };
}

export function remapSplitNetworkHosts(
  nodes: ReadonlyArray<PipingNodeSpec>,
  endNodeId: string,
  oldSegId: string,
  newSegId: string
): PipingNodeSpec[] {
  return nodes.map((n) => remapNodeSegmentHost(n, endNodeId, oldSegId, newSegId));
}

