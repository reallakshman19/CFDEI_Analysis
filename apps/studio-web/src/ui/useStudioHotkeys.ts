import type { GizmoMode, StandardViewPreset } from "@g3d/viewport-gpu";
import { useEffect } from "react";

export interface StudioHotkeyActions {
  onUndo: () => void;
  onRedo: () => void;
  onFitView: () => void;
  onSnapView: (preset: StandardViewPreset) => void;
  onSetGizmo: (mode: GizmoMode) => void;
  onDeleteSelected: () => void;
  onEscape: () => void;
}

const VIEW_KEY_MAP: Record<string, StandardViewPreset> = {
  "1": "front",
  "2": "right",
  "3": "top",
  "4": "back",
  "5": "left",
  "6": "bottom",
  "7": "iso",
};

export function useStudioHotkeys(actions: StudioHotkeyActions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) actions.onRedo();
        else actions.onUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        actions.onRedo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (k === "f") { e.preventDefault(); actions.onFitView(); }
      else if (k === "g") { e.preventDefault(); actions.onSetGizmo("translate"); }
      else if (k === "r") { e.preventDefault(); actions.onSetGizmo("rotate"); }
      else if (k === "s") { e.preventDefault(); actions.onSetGizmo("scale"); }
      else if (k === "escape") { actions.onEscape(); }
      else if (k === "delete" || k === "backspace") { e.preventDefault(); actions.onDeleteSelected(); }
      else if (VIEW_KEY_MAP[k]) { e.preventDefault(); actions.onSnapView(VIEW_KEY_MAP[k]); }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [actions]);
}
