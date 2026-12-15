import { useEffect } from "react";
import { dropSelectionToFloor, editorRuntime, focusSelection, groupSelection } from "../editor-runtime";
import { downloadLevelJson } from "../level-storage";
import { useLevelEditorStore } from "../use-level-editor-store";

/**
 * Unreal Editor shortcuts. Uses `event.code` so they work on any keyboard
 * layout (Ukrainian included).
 */
export function useLevelEditorHotkeys() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const s = useLevelEditorStore.getState();
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;

      if (s.mode === "play") {
        if (e.code === "Escape" || e.code === "F6" || (e.code === "KeyP" && e.altKey)) {
          e.preventDefault();
          if (document.pointerLockElement) document.exitPointerLock();
          s.setMode("edit");
        }
        return;
      }

      // RMB held → mouse look; don't treat keys as tool hotkeys
      if (editorRuntime.rmbHeld) return;

      if ((e.code === "KeyP" && e.altKey) || e.code === "F5") {
        e.preventDefault();
        s.setMode("play");
        return;
      }

      if (mod) {
        switch (e.code) {
          case "KeyZ":
            e.preventDefault();
            if (e.shiftKey) s.redo();
            else s.undo();
            return;
          case "KeyY":
            e.preventDefault();
            s.redo();
            return;
          case "KeyD":
            e.preventDefault();
            s.duplicateSelected();
            return;
          case "KeyC":
            e.preventDefault();
            s.copySelected();
            return;
          case "KeyV":
            e.preventDefault();
            s.pasteClipboard();
            return;
          case "KeyA":
            e.preventDefault();
            s.selectAll();
            return;
          case "KeyS":
            e.preventDefault();
            s.persistDraft();
            downloadLevelJson(s.level);
            return;
          case "KeyH":
            e.preventDefault();
            s.unhideAll();
            return;
          case "KeyG":
            // Ctrl+G group, Ctrl+Shift+G ungroup
            e.preventDefault();
            if (e.shiftKey) s.ungroupSelected();
            else groupSelection();
            return;
          case "Backquote":
            e.preventDefault();
            s.toggleSpace();
            return;
        }
        return;
      }

      switch (e.code) {
        // W/A/S/D/Q/E fly the camera, so gizmo modes live on 1/2/3 (+ R for scale)
        case "Digit1":
          s.setTransformMode("translate");
          break;
        case "Digit2":
          s.setTransformMode("rotate");
          break;
        case "Digit3":
        case "KeyR":
          s.setTransformMode("scale");
          break;
        case "Space":
          e.preventDefault();
          s.cycleTransformMode();
          break;
        case "Backquote":
          s.toggleSpace();
          break;
        case "KeyF":
          focusSelection();
          break;
        case "End":
          e.preventDefault();
          dropSelectionToFloor();
          break;
        case "KeyG":
          // Shift+G — ungroup (Unreal); G — game view
          if (e.shiftKey) s.ungroupSelected();
          else s.toggleGameView();
          break;
        case "KeyH":
          s.hideSelected();
          break;
        case "Escape":
          s.select(null);
          break;
        case "Delete":
        case "Backspace":
          e.preventDefault();
          s.deleteSelected();
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
