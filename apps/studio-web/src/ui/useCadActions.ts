import {
  DEFAULT_MATERIAL_ID,
  IDENTITY_TRANSFORM,
  type BooleanKind,
  type Generic3dDocument,
  type SolidNode,
} from "@g3d/core-contracts";
import { historyManager } from "../state";
import { importCadBytes } from "./cadImporter";
import type { SketchCommitPayload } from "./SketchEditorModal";
import { makeDefaultModifier, makeDefaultPrimitiveOp } from "./studioHelpers";
import type { ModifierCreateKind, PrimitiveCreateKind } from "./StudioRibbon";

export function createPrimitiveCommand(doc: Generic3dDocument, kind: PrimitiveCreateKind): string {
  const idx = Object.keys(doc.nodes).length;
  const id = `${kind}_${Date.now().toString(36)}`;
  const node: SolidNode = {
    id, type: "primitive", name: `${kind[0].toUpperCase() + kind.slice(1)} ${idx + 1}`, visible: true,
    transform: { ...IDENTITY_TRANSFORM, position: [idx * 0.75, 0.25, 0] },
    materialId: DEFAULT_MATERIAL_ID, op: makeDefaultPrimitiveOp(kind), modifiers: [],
  };
  historyManager.execute({ id: `cmd_${id}`, label: `Create ${kind}`, forwardOps: [{ type: "setNode", node, appendToRoot: true }], inverseOps: [{ type: "deleteNode", nodeId: id }] });
  return id;
}

export function createSketchCommand(p: SketchCommitPayload): string {
  const id = `sk_${p.mode}_${Date.now().toString(36)}`;
  const node: SolidNode = {
    id, type: "primitive", name: p.name, visible: true, transform: IDENTITY_TRANSFORM, materialId: DEFAULT_MATERIAL_ID,
    op: p.mode === "extrude"
      ? { kind: "extrude", workplaneId: p.workplaneId, outerLoop2d: p.points, depth: p.depthM }
      : { kind: "revolve", workplaneId: p.workplaneId, profile2d: p.points, angleDeg: p.revolveAngleDeg, segments: 48 },
    modifiers: [],
  };
  historyManager.execute({ id: `cmd_${id}`, label: `Sketch ${p.mode}`, forwardOps: [{ type: "setNode", node, appendToRoot: true }], inverseOps: [{ type: "deleteNode", nodeId: id }] });
  return id;
}

export function createBooleanCommand(doc: Generic3dDocument, op: BooleanKind, operandIds: string[]): string | null {
  if (operandIds.length < 2) return null;
  const id = `bool_${op}_${Date.now().toString(36)}`;
  const node: SolidNode = {
    id, type: "boolean", name: `${op[0].toUpperCase() + op.slice(1)} ${Object.keys(doc.nodes).length + 1}`,
    visible: true, transform: IDENTITY_TRANSFORM, materialId: DEFAULT_MATERIAL_ID,
    booleanOp: op, operandIds: [...operandIds], modifiers: [],
  };
  historyManager.execute({ id: `cmd_${id}`, label: `Boolean ${op}`, forwardOps: [{ type: "setNode", node, appendToRoot: true }], inverseOps: [{ type: "deleteNode", nodeId: id }] });
  return id;
}

export function addModifierCommand(doc: Generic3dDocument, targetId: string | undefined, kind: ModifierCreateKind): void {
  const prev = targetId ? doc.nodes[targetId] : undefined;
  if (!prev || (prev.type !== "primitive" && prev.type !== "boolean")) return;
  historyManager.execute({
    id: `mod_${Date.now().toString(36)}`, label: `Add ${kind}`,
    forwardOps: [{ type: "setNode", node: { ...prev, modifiers: [...prev.modifiers, makeDefaultModifier(kind)] } }],
    inverseOps: [{ type: "setNode", node: prev }],
  });
}

export function updateNodeCommand(doc: Generic3dDocument, nextNode: SolidNode, label: string): void {
  const prev = doc.nodes[nextNode.id];
  if (!prev) return;
  historyManager.execute({ id: `upd_${Date.now().toString(36)}`, label, forwardOps: [{ type: "setNode", node: nextNode }], inverseOps: [{ type: "setNode", node: prev }] });
}

export function deleteNodeCommand(doc: Generic3dDocument, nodeId: string): void {
  const prev = doc.nodes[nodeId];
  if (!prev) return;
  historyManager.execute({ id: `del_${Date.now().toString(36)}`, label: `Delete ${prev.name}`, forwardOps: [{ type: "deleteNode", nodeId }], inverseOps: [{ type: "setNode", node: prev, appendToRoot: true }] });
}

export async function importCadFileCommand(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const art = importCadBytes(file.name, bytes);
  historyManager.execute({ id: `imp_${art.node.id}`, label: `Import ${file.name}`, forwardOps: [{ type: "setNode", node: art.node, appendToRoot: true }], inverseOps: [{ type: "deleteNode", nodeId: art.node.id }] });
  return art;
}
