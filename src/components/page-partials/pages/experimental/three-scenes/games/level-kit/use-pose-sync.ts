import { useEffect } from "react";
import { DRAFT_KEY, loadDraftLevel } from "./level-storage";
import { onVaultChange } from "./level-vault";
import { migrateLevel } from "./level-objects";
import { isHero } from "./level.types";
import { receiveStudioLevel, useLevelEditorStore } from "./use-level-editor-store";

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
      else if (state.level.hero !== draft.hero || JSON.stringify(state.level.poses) !== JSON.stringify(draft.poses)) {
        receiveStudioLevel({ ...state.level, hero: isHero(draft.hero) ? draft.hero : state.level.hero, poses: migrateLevel(draft).poses });
      }
    };
    // Give a brand-new, untouched level an id the other tab can recognize.
    if (!loadDraftLevel()) useLevelEditorStore.getState().persistDraft();
    const unlisten = onVaultChange(key => { if (key === DRAFT_KEY) sync(); });
    const unsubscribe = useLevelEditorStore.subscribe(state => {
      if (pending && state.mode === "edit") sync();
    });
    return () => { unsubscribe(); unlisten(); };
  }, [standalone, dirty]);
}
