import type { DeltaOp } from "@g3d/core-contracts";
import { useSceneStore } from "./sceneStore";

export interface HistoryCommand {
  id: string;
  label: string;
  forwardOps: DeltaOp[];
  inverseOps: DeltaOp[];
}

export type DeltaEmitListener = (docId: string, ops: DeltaOp[]) => void;

export interface HistoryApplyTarget {
  getDocumentId: () => string;
  applyDeltas: (ops: ReadonlyArray<DeltaOp>) => void;
}

const defaultApplyTarget: HistoryApplyTarget = {
  getDocumentId: () => useSceneStore.getState().document.id,
  applyDeltas: (ops) => useSceneStore.getState().applyDeltas(ops, true),
};

export class HistoryManager {
  private readonly maxDepth: number;
  private readonly target: HistoryApplyTarget;
  private undoStack: HistoryCommand[] = [];
  private redoStack: HistoryCommand[] = [];
  private readonly listeners = new Set<DeltaEmitListener>();

  constructor(maxDepth = 200, target: HistoryApplyTarget = defaultApplyTarget) {
    this.maxDepth = Math.max(1, maxDepth);
    this.target = target;
  }

  execute(command: HistoryCommand): void {
    if (command.forwardOps.length === 0) return;
    this.target.applyDeltas(command.forwardOps);
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.emitDeltas(command.forwardOps);
  }

  undo(): HistoryCommand | null {
    const command = this.undoStack.pop();
    if (!command) return null;
    this.target.applyDeltas(command.inverseOps);
    this.redoStack.push(command);
    this.emitDeltas(command.inverseOps);
    return command;
  }

  redo(): HistoryCommand | null {
    const command = this.redoStack.pop();
    if (!command) return null;
    this.target.applyDeltas(command.forwardOps);
    this.undoStack.push(command);
    this.emitDeltas(command.forwardOps);
    return command;
  }

  createBatchCommand(label: string, commands: ReadonlyArray<HistoryCommand>): HistoryCommand {
    const forwardOps: DeltaOp[] = [];
    const inverseOps: DeltaOp[] = [];
    for (const cmd of commands) {
      forwardOps.push(...cmd.forwardOps);
    }
    for (let i = commands.length - 1; i >= 0; i -= 1) {
      inverseOps.push(...commands[i].inverseOps);
    }
    return {
      id: `batch_${Date.now().toString(36)}`,
      label,
      forwardOps,
      inverseOps,
    };
  }

  undoLabel() { return this.undoStack.at(-1)?.label ?? "No changes"; }
  redoLabel() { return this.redoStack.at(-1)?.label ?? "No changes"; }
  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  getCounts(): { undo: number; redo: number } {
    return { undo: this.undoStack.length, redo: this.redoStack.length };
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  subscribeDeltas(listener: DeltaEmitListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitDeltas(ops: DeltaOp[]): void {
    if (ops.length === 0) return;
    const docId = this.target.getDocumentId();
    for (const listener of this.listeners) {
      listener(docId, ops);
    }
  }
}

export const historyManager = new HistoryManager();
