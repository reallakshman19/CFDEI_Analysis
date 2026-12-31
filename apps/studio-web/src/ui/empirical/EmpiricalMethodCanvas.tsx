import type { EmpiricalFieldMap, EmpiricalFieldProvenance, EmpiricalWorkspaceTabId } from "@g3d/core-contracts";
import { ComponentSectionEditor } from "./ComponentSectionEditor";
import { WORKSPACE_CATALOG } from "./empiricalWorkspaceCatalog";
import { JointDetailEditor } from "./JointDetailEditor";
import { RoutePlanElevEditor } from "./RoutePlanElevEditor";

export interface EmpiricalMethodCanvasProps {
  method: Exclude<EmpiricalWorkspaceTabId, "benchmarks">;
  inputs: EmpiricalFieldMap;
  provenance: Record<string, EmpiricalFieldProvenance>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBeginGesture: (snapshot: EmpiricalFieldMap) => void;
  onDragChange: (patch: EmpiricalFieldMap) => void;
  onCommitGesture: (snapshotBefore: EmpiricalFieldMap, next: EmpiricalFieldMap) => void;
  onCommitField: (key: string, value: number | string | boolean) => void;
}

export function EmpiricalMethodCanvas(props: EmpiricalMethodCanvasProps) {
  const family = WORKSPACE_CATALOG[props.method].family;
  if (family === "appendage_section") return <ComponentSectionEditor {...props} />;
  if (family === "joint_detail") return <JointDetailEditor {...props} />;
  return <RoutePlanElevEditor {...props} />;
}
