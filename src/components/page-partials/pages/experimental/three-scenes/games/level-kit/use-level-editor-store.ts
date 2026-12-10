import { create } from "zustand";
import { createDefaultLevel } from "./default-level";
import { loadDraftLevel, saveDraftLevel } from "./level-storage";
import { cloneObject, isPlayerStart, migrateLevel, spawnFromLevel } from "./level-objects";
import type {
  EditorTransformMode,
  EditorTransformSpace,
  LevelDocument,
  LevelObject,
} from "./level.types";

export type HubMode = "edit" | "play";

export type SnapSettings = {
  translateOn: boolean;
  translate: number;
  rotateOn: boolean;
  rotateDeg: number;
  scaleOn: boolean;
  scale: number;
};

export type ObjectTransform = Pick<LevelObject, "position" | "rotation" | "scale">;

const HISTORY_LIMIT = 120;
const COALESCE_MS = 900;

type LevelEditorState = {
  mode: HubMode;
  level: LevelDocument;
  selectedIds: string[];
  transformMode: EditorTransformMode;
  space: EditorTransformSpace;
  snap: SnapSettings;
  /** Unreal "G" — hide grid, gizmos and editor-only markers. */
  gameView: boolean;
  /** Fly speed multiplier, changed with mouse wheel while RMB is held. */
  flySpeed: number;
  clipboard: LevelObject[];
  past: LevelDocument[];
  future: LevelDocument[];
  lastCommitKey: string | null;
  lastCommitAt: number;

  setMode: (mode: HubMode) => void;
  setLevel: (level: LevelDocument) => void;
  setLevelName: (name: string) => void;

  select: (id: string | null, additive?: boolean) => void;
  selectAll: () => void;
  setTransformMode: (mode: EditorTransformMode) => void;
  cycleTransformMode: () => void;
  toggleSpace: () => void;
  setSnap: (patch: Partial<SnapSettings>) => void;
  toggleGameView: () => void;
  setFlySpeed: (speed: number) => void;

  addObject: (object: LevelObject) => void;
  patchObject: (id: string, patch: Partial<LevelObject>, coalesceKey?: string) => void;
  patchSelected: (patch: Partial<LevelObject>, coalesceKey?: string) => void;
  applyTransforms: (transforms: Record<string, ObjectTransform>) => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  /** Alt+drag: copy the selection in place and select the copies. Returns original id → copy id. */
  duplicateInPlace: () => Record<string, string>;
  copySelected: () => void;
  pasteClipboard: () => void;
  hideSelected: () => void;
  unhideAll: () => void;

  undo: () => void;
  redo: () => void;
  persistDraft: () => void;
  resetToDefault: () => void;
};

const initialLevel = migrateLevel(loadDraftLevel() ?? createDefaultLevel());

function withSpawn(level: LevelDocument): LevelDocument {
  return { ...level, spawn: spawnFromLevel(level) };
}

export const useLevelEditorStore = create<LevelEditorState>((set, get) => {
  /** Every undoable change goes through here. */
  const commit = (
    mutate: (level: LevelDocument) => LevelDocument,
    extra: Partial<LevelEditorState> = {},
    coalesceKey: string | null = null,
  ) => {
    const state = get();
    const next = withSpawn(mutate(state.level));
    const now = performance.now();
    const coalesce =
      coalesceKey !== null &&
      state.lastCommitKey === coalesceKey &&
      now - state.lastCommitAt < COALESCE_MS;
    set({
      ...extra,
      level: next,
      past: coalesce ? state.past : [...state.past, state.level].slice(-HISTORY_LIMIT),
      future: [],
      lastCommitKey: coalesceKey,
      lastCommitAt: now,
    });
  };

  const selectedObjects = () => {
    const { level, selectedIds } = get();
    return level.objects.filter((o) => selectedIds.includes(o.id));
  };

  return {
    mode: "edit",
    level: initialLevel,
    selectedIds: [],
    transformMode: "translate",
    space: "world",
    snap: {
      translateOn: true,
      translate: 0.5,
      rotateOn: true,
      rotateDeg: 15,
      scaleOn: true,
      scale: 0.25,
    },
    gameView: false,
    flySpeed: 1,
    clipboard: [],
    past: [],
    future: [],
    lastCommitKey: null,
    lastCommitAt: 0,

    setMode: (mode) => {
      get().persistDraft();
      set({ mode });
    },
    setLevel: (level) =>
      commit(() => migrateLevel(level), { selectedIds: [] }),
    setLevelName: (name) =>
      commit((level) => ({ ...level, name }), {}, "level-name"),

    select: (id, additive = false) =>
      set((state) => {
        if (id === null) return additive ? state : { selectedIds: [] };
        if (!additive) return { selectedIds: [id] };
        return state.selectedIds.includes(id)
          ? { selectedIds: state.selectedIds.filter((s) => s !== id) }
          : { selectedIds: [...state.selectedIds, id] };
      }),
    selectAll: () =>
      set((state) => ({
        selectedIds: state.level.objects.filter((o) => !o.hidden).map((o) => o.id),
      })),
    setTransformMode: (transformMode) => set({ transformMode }),
    cycleTransformMode: () =>
      set((state) => ({
        transformMode:
          state.transformMode === "translate"
            ? "rotate"
            : state.transformMode === "rotate"
              ? "scale"
              : "translate",
      })),
    toggleSpace: () =>
      set((state) => ({ space: state.space === "world" ? "local" : "world" })),
    setSnap: (patch) => set((state) => ({ snap: { ...state.snap, ...patch } })),
    toggleGameView: () => set((state) => ({ gameView: !state.gameView })),
    setFlySpeed: (flySpeed) => set({ flySpeed: Math.min(8, Math.max(0.125, flySpeed)) }),

    addObject: (object) =>
      commit(
        (level) => ({ ...level, objects: [...level.objects, object] }),
        { selectedIds: [object.id] },
      ),

    patchObject: (id, patch, coalesceKey) =>
      commit(
        (level) => ({
          ...level,
          objects: level.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)),
        }),
        {},
        coalesceKey ?? null,
      ),

    patchSelected: (patch, coalesceKey) => {
      const ids = get().selectedIds;
      if (!ids.length) return;
      commit(
        (level) => ({
          ...level,
          objects: level.objects.map((o) => (ids.includes(o.id) ? { ...o, ...patch } : o)),
        }),
        {},
        coalesceKey ?? null,
      );
    },

    applyTransforms: (transforms) =>
      commit((level) => ({
        ...level,
        objects: level.objects.map((o) =>
          transforms[o.id] ? { ...o, ...transforms[o.id] } : o,
        ),
      })),

    deleteSelected: () => {
      const ids = selectedObjects()
        .filter((o) => !isPlayerStart(o))
        .map((o) => o.id);
      if (!ids.length) return;
      commit(
        (level) => ({ ...level, objects: level.objects.filter((o) => !ids.includes(o.id)) }),
        { selectedIds: [] },
      );
    },

    duplicateSelected: () => {
      const sources = selectedObjects().filter((o) => !isPlayerStart(o));
      if (!sources.length) return;
      const step = get().snap.translateOn ? get().snap.translate : 0.5;
      const copies = sources.map((o) => cloneObject(o, [step, 0, step]));
      commit(
        (level) => ({ ...level, objects: [...level.objects, ...copies] }),
        { selectedIds: copies.map((c) => c.id) },
      );
    },

    duplicateInPlace: () => {
      const sources = selectedObjects().filter((o) => !isPlayerStart(o));
      if (!sources.length) return {};
      const copies = sources.map((o) => cloneObject(o));
      const mapping: Record<string, string> = {};
      sources.forEach((o, i) => (mapping[o.id] = copies[i].id));
      commit(
        (level) => ({ ...level, objects: [...level.objects, ...copies] }),
        { selectedIds: copies.map((c) => c.id) },
      );
      return mapping;
    },

    copySelected: () => {
      const sources = selectedObjects().filter((o) => !isPlayerStart(o));
      if (sources.length) set({ clipboard: sources.map((o) => ({ ...o })) });
    },

    pasteClipboard: () => {
      const { clipboard, snap } = get();
      if (!clipboard.length) return;
      const step = snap.translateOn ? snap.translate : 0.5;
      const copies = clipboard.map((o) => cloneObject(o, [step, 0, step]));
      set({ clipboard: copies.map((o) => ({ ...o })) });
      commit(
        (level) => ({ ...level, objects: [...level.objects, ...copies] }),
        { selectedIds: copies.map((c) => c.id) },
      );
    },

    hideSelected: () => {
      const ids = get().selectedIds;
      if (!ids.length) return;
      commit(
        (level) => ({
          ...level,
          objects: level.objects.map((o) => (ids.includes(o.id) ? { ...o, hidden: true } : o)),
        }),
        { selectedIds: [] },
      );
    },

    unhideAll: () =>
      commit((level) => ({
        ...level,
        objects: level.objects.map((o) => (o.hidden ? { ...o, hidden: false } : o)),
      })),

    undo: () => {
      const { past, level, future, selectedIds } = get();
      const previous = past[past.length - 1];
      if (!previous) return;
      set({
        level: previous,
        past: past.slice(0, -1),
        future: [level, ...future].slice(0, HISTORY_LIMIT),
        selectedIds: selectedIds.filter((id) => previous.objects.some((o) => o.id === id)),
        lastCommitKey: null,
      });
    },

    redo: () => {
      const { past, level, future, selectedIds } = get();
      const next = future[0];
      if (!next) return;
      set({
        level: next,
        past: [...past, level].slice(-HISTORY_LIMIT),
        future: future.slice(1),
        selectedIds: selectedIds.filter((id) => next.objects.some((o) => o.id === id)),
        lastCommitKey: null,
      });
    },

    persistDraft: () => saveDraftLevel(get().level),

    resetToDefault: () =>
      commit(() => createDefaultLevel(), { selectedIds: [] }),
  };
});

/* Autosave the draft (debounced) on every level change. */
let saveTimer: ReturnType<typeof setTimeout> | null = null;
useLevelEditorStore.subscribe((state, prev) => {
  if (state.level === prev.level) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveDraftLevel(useLevelEditorStore.getState().level), 400);
});
