import { useEffect } from "react";
import { DRAFT_KEY, loadDraftLevel } from "./level-storage";
import { migrateLevel } from "./level-objects";
import { CHARACTER_KEY, receiveStudioLevel, useLevelEditorStore } from "./use-level-editor-store";

/** In one tab both editors already share Zustand. In a second tab exchange
 * only the current level's changes. Never recreate the world during Play. */
export function usePoseSync(standalone = false, dirty = false) {
  useEffect(() => {
    let pending = false;
    const sync = () => {
      const state = useLevelEditorStore.getState();
      if (state.mode !== "edit") { pending = true; return; }
      pending = false;
      const draft = loadDraftLevel();
      if (!draft || draft.version !== 1 || !Array.isArray(draft.objects)) return;
      if (draft.id !== state.level.id && (!standalone || dirty)) return;
      if (standalone) receiveStudioLevel(migrateLevel(draft));
      else if (JSON.stringify(state.level.poses) !== JSON.stringify(draft.poses)) {
        receiveStudioLevel({ ...state.level, poses: migrateLevel(draft).poses });
      }
    };
    // Give a brand-new, untouched level an id the other tab can recognize.
    if (!loadDraftLevel()) {
      try { useLevelEditorStore.getState().persistDraft(); } catch { /* Save reports storage errors. */ }
    }
    const changed = (event: StorageEvent) => {
      if (event.key === DRAFT_KEY) sync();
      if (event.key === CHARACTER_KEY && !dirty && useLevelEditorStore.getState().mode === "edit") {
        if (event.newValue === "hub" || event.newValue === "obrii") useLevelEditorStore.setState({ character: event.newValue });
      }
    };
    const unsubscribe = useLevelEditorStore.subscribe(state => {
      if (pending && state.mode === "edit") sync();
    });
    window.addEventListener("storage", changed);
    return () => { unsubscribe(); window.removeEventListener("storage", changed); };
  }, [standalone, dirty]);
}
