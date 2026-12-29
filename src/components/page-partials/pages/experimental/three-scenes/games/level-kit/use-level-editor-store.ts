import type { PoseId } from "../../character-controller/character-animation/pose-corrections";
import { create } from "zustand";
import { isHero, type heroRig, type LevelHero } from "./level.types";
import { createDefaultLevel } from "./default-level";
import { enemyStartingHealth } from "./enemies/level-combat";
import { loadDraftLevel, saveDraftLevel } from "./level-storage";
import { openVault } from "./level-vault";
import { cloneObject, isPlayerStart, migrateLevel, spawnFromLevel } from "./level-objects";
import {
  levelEnvironment,
  resetEnvironmentPreset,
  switchEnvironmentPreset,
  type EnvironmentPresetId,
  type LevelEnvironment,
} from "./level-environment";
import {
  expandToGroups,
  groupsOf,
  nextGroupName,
  pruneGroups,
  regroupCopies,
  transformGroup,
} from "./level-groups";
import type {
  EditorTransformMode,
  EditorTransformSpace,
  LevelDocument,
  LevelGroup,
  LevelObject,
  Vec3,
} from "./level.types";

export type HubMode = "edit" | "play";

export type SnapSettings = {
  translateOn: boolean;
  translate: number;
  rotateOn: boolean;
  rotateDeg: number;
  scaleOn: boolean;
  scale: number;
  /** Unreal Surface Snapping: dragging a selected object slides it over surfaces */
  surfaceOn: boolean;
};

export type ObjectTransform = Pick<LevelObject, "position" | "rotation" | "scale">;

/** Gizmo drag result for a selected group: its new pivot. */
export type GroupPivotUpdate = { id: string; pivot: ObjectTransform };

const HISTORY_LIMIT = 120;
const COALESCE_MS = 900;

type LevelEditorState = {
  mode: HubMode;
  level: LevelDocument;
  preview?: LevelDocument;
  selectedIds: string[];
  /** Locked objects picked in the Outliner or clicked in the viewport. Shown, but never edited. */
  markedIds: string[];
  /** Objects under the cursor in the Outliner, outlined in the viewport. */
  pointedIds: string[];
  transformMode: EditorTransformMode;
  space: EditorTransformSpace;
  snap: SnapSettings;
  /** Scale gizmo moves only the dragged side; the opposite face stays put. */
  scaleOneSided: boolean;
  /** Unreal "G" — hide grid, gizmos and editor-only markers. */
  gameView: boolean;
  /** Fly speed multiplier, changed with mouse wheel while RMB is held. */
  flySpeed: number;
  studioPose: PoseId;
  testPose?: PoseId;
  /** offset of the last Alt+drag copy — Ctrl+D repeats it (arrays of walls, pillars…) */
  duplicateOffset: Vec3 | null;
  clipboard: LevelObject[];
  /** groups of the copied objects, so a pasted whole group stays a group */
  clipboardGroups: LevelGroup[];
  past: LevelDocument[];
  future: LevelDocument[];
  lastCommitKey: string | null;
  lastCommitAt: number;

  setMode: (mode: HubMode, testPose?: PoseId) => void;
  setCharacter: (character: LevelHero) => void;
  setLevel: (level: LevelDocument) => void;
  setLevelName: (name: string) => void;
  setEnemyHealth: (value: number) => void;
  /** Throws when another tab opened a different level, rejects when the browser refuses the write. */
  savePoses: (poses: NonNullable<LevelDocument["poses"]>) => Promise<void>;

  /**
   * Viewport/Outliner selection. A group member selects its whole group;
   * clicking inside an already selected group drills down to that object.
   * `exact` skips the group expansion (Outliner member rows).
   */
  select: (id: string | null, additive?: boolean, exact?: boolean) => void;
  /** Outliner rows: exactly these objects, locked ones included. `toggle` adds or removes them. */
  pickRows: (ids: string[], toggle?: boolean) => void;
  /** A click met this locked object: show which one it is. */
  mark: (id: string, additive?: boolean) => void;
  pointAt: (ids: string[]) => void;
  /** Box selection result (groups expand to all members). */
  selectMany: (ids: string[], additive?: boolean) => void;
  setDuplicateOffset: (offset: Vec3 | null) => void;
  selectAll: () => void;
  setTransformMode: (mode: EditorTransformMode) => void;
  cycleTransformMode: () => void;
  toggleSpace: () => void;
  setSnap: (patch: Partial<SnapSettings>) => void;
  toggleGameView: () => void;
  toggleScaleOneSided: () => void;
  setFlySpeed: (speed: number) => void;

  addObject: (object: LevelObject) => void;
  patchObject: (id: string, patch: Partial<LevelObject>, coalesceKey?: string) => void;
  patchSelected: (patch: Partial<LevelObject> | ((o: LevelObject) => Partial<LevelObject>), coalesceKey?: string) => void;
  applyTransforms: (transforms: Record<string, ObjectTransform>, group?: GroupPivotUpdate) => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  /** Alt+drag: copy the selection in place and select the copies. Returns original → copy ids. */
  duplicateInPlace: () => { objects: Record<string, string>; groups: Record<string, string> };
  copySelected: () => void;
  pasteClipboard: () => void;
  hideSelected: () => void;
  /** A picked object stays picked: locking moves it to `markedIds`, unlocking back to the selection. */
  setLocked: (ids: string[], locked: boolean) => void;
  setHidden: (ids: string[], hidden: boolean) => void;
  unhideAll: () => void;

  /** Ctrl+G — group the selection around `pivot` (bounds bottom-center). */
  groupSelected: (pivot: Vec3) => void;
  /** Shift+G — dissolve the groups touched by the selection. */
  ungroupSelected: () => void;
  patchGroup: (id: string, patch: Partial<Pick<LevelGroup, "name">>, coalesceKey?: string) => void;
  /** Details panel: set the group pivot; members follow. */
  setGroupTransform: (id: string, pivot: ObjectTransform, coalesceKey?: string) => void;

  /** World Settings edit; remembered for the active time of day. */
  patchEnvironment: (patch: Partial<LevelEnvironment>, coalesceKey?: string) => void;
  /** Switch time of day, keeping each one's own tweaks. */
  applyEnvironmentPreset: (id: EnvironmentPresetId) => void;
  /** Factory settings for the active time of day. */
  resetEnvironmentPreset: () => void;

  undo: () => void;
  redo: () => void;
  persistDraft: () => void;
  resetToDefault: () => void;
};

export const activeLevel = (state: LevelEditorState) => state.preview ?? state.level;


/** Locked objects never enter the selection, on their own or with their group. */
function selectable(level: LevelDocument, ids: string[]) {
  const locked = new Set(level.objects.filter((o) => o.locked).map((o) => o.id));
  return locked.size ? ids.filter((id) => !locked.has(id)) : ids;
}

/** Everything picked, locked or not, in the order of the level's two lists. */
export const pickedIds = (state: Pick<LevelEditorState, "selectedIds" | "markedIds">) => [...state.selectedIds, ...state.markedIds];

/** Editable objects are selected, locked ones only marked. */
function split(level: LevelDocument, ids: string[]) {
  const locked = new Map(level.objects.map((o) => [o.id, !!o.locked]));
  return {
    selectedIds: ids.filter((id) => locked.get(id) === false),
    markedIds: ids.filter((id) => locked.get(id)),
  };
}

function withSpawn(level: LevelDocument): LevelDocument {
  const pruned = pruneGroups(level);
  return { ...pruned, spawn: spawnFromLevel(pruned) };
}

export type PlayCharacter = ReturnType<typeof heroRig>;
export const selectedHero = (state: LevelEditorState) => state.level.hero ?? "hub";
const CHARACTER_KEY = "level-kit:character";

function storedCharacter(): LevelHero {
  try {
    const value = localStorage.getItem(CHARACTER_KEY);
    if (isHero(value)) return value;
  } catch { /* Browser storage is optional. */ }
  return "hub";
}

function editableLevel(level: LevelDocument, fallback: LevelHero) {
  return migrateLevel({
    ...level,
    ...(level.id === "arah" ? { id: crypto.randomUUID(), scenery: "arah" as const } : {}),
    hero: isHero(level.hero) ? level.hero : fallback,
  });
}

const initialLevel = editableLevel(loadDraftLevel() ?? createDefaultLevel(), storedCharacter());

const keepDraft = (level: LevelDocument) => void saveDraftLevel(level)
  .catch(error => console.error("The level draft was not saved:", error));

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
      ...(extra.selectedIds && { markedIds: [] }),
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
    markedIds: [],
    pointedIds: [],
    transformMode: "translate",
    space: "world",
    snap: {
      translateOn: true,
      translate: 0.5,
      rotateOn: true,
      rotateDeg: 15,
      scaleOn: true,
      scale: 0.25,
      surfaceOn: true,
    },
    gameView: false,
    scaleOneSided: true,
    flySpeed: 1,
    studioPose: "rifle.aimIdle",
    duplicateOffset: null,
    clipboard: [],
    clipboardGroups: [],
    past: [],
    future: [],
    lastCommitKey: null,
    lastCommitAt: 0,

    setMode: (mode, testPose) => {
      if (mode === "play") get().persistDraft();
      set({ mode, testPose, preview: undefined });
    },
    setCharacter: (character) => {
      try {
        localStorage.setItem(CHARACTER_KEY, character);
      } catch {
        // private mode: keep the choice for this session only
      }
      if (character !== selectedHero(get())) commit(level => ({ ...level, hero: character }));
    },
    setLevel: (level) =>
      commit(() => editableLevel(level, selectedHero(get())), { selectedIds: [] }),
    savePoses: (poses) => {
      const stored = loadDraftLevel();
      if (stored && stored.id !== get().level.id && !saveTimer) throw new Error("level-changed");
      commit(level => ({ ...level, poses }));
      return saveDraftLevel(get().level);
    },
    setLevelName: (name) =>
      commit((level) => ({ ...level, name }), {}, "level-name"),
    setEnemyHealth: (value) => {
      const enemyHealth = enemyStartingHealth(value);
      if (enemyHealth === enemyStartingHealth(get().level.enemyHealth)) return;
      commit((level) => ({ ...level, enemyHealth }), {}, "enemy-health");
    },

    select: (id, additive = false, exact = false) =>
      set((state) => {
        if (id === null) return additive ? state : { selectedIds: [], markedIds: [], duplicateOffset: null };
        const object = state.level.objects.find((o) => o.id === id);
        const groupId = object?.groupId;
        // drill down: everything selected is inside this object's group
        const insideGroup =
          !!groupId &&
          state.selectedIds.length > 0 &&
          state.selectedIds.every((sid) => state.level.objects.find((o) => o.id === sid)?.groupId === groupId);
        const ids = selectable(state.level, exact || insideGroup ? [id] : expandToGroups(state.level, [id]));
        if (!ids.length) return state;
        if (!additive) return { selectedIds: ids, markedIds: [], duplicateOffset: null };
        const allIn = ids.every((i) => state.selectedIds.includes(i));
        return allIn
          ? { selectedIds: state.selectedIds.filter((s) => !ids.includes(s)) }
          : { selectedIds: [...new Set([...state.selectedIds, ...ids])] };
      }),
    pickRows: (ids, toggle = false) =>
      set((state) => {
        if (!toggle) return { ...split(state.level, ids), duplicateOffset: null };
        const picked = pickedIds(state);
        const allIn = ids.every((id) => picked.includes(id));
        return split(state.level, allIn ? picked.filter((id) => !ids.includes(id)) : [...new Set([...picked, ...ids])]);
      }),
    mark: (id, additive = false) =>
      set(({ markedIds }) => ({
        markedIds: !additive ? [id] : markedIds.includes(id) ? markedIds.filter((m) => m !== id) : [...markedIds, id],
      })),
    pointAt: (pointedIds) => set({ pointedIds }),
    selectMany: (ids, additive = false) =>
      set((state) => {
        const expanded = selectable(state.level, expandToGroups(state.level, ids));
        return {
          selectedIds: additive ? [...new Set([...state.selectedIds, ...expanded])] : expanded,
          ...(!additive && { markedIds: [] }),
          duplicateOffset: null,
        };
      }),
    setDuplicateOffset: (duplicateOffset) => set({ duplicateOffset }),
    selectAll: () =>
      set((state) => ({
        selectedIds: state.level.objects.filter((o) => !o.hidden && !o.locked).map((o) => o.id),
        markedIds: [],
        duplicateOffset: null,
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
    toggleScaleOneSided: () => set((state) => ({ scaleOneSided: !state.scaleOneSided })),
    setFlySpeed: (flySpeed) => set({ flySpeed: Math.min(8, Math.max(0.125, flySpeed)) }),

    addObject: (object) =>
      commit(
        (level) => ({ ...level, objects: [...level.objects, object] }),
        { selectedIds: [object.id] },
      ),

    patchEnvironment: (patch, coalesceKey) =>
      commit(
        (level) => {
          const env = levelEnvironment(level.environment);
          return {
            ...level,
            environment: {
              ...env,
              ...patch,
              particles: { ...env.particles, ...patch.particles },
              // stays on its time of day: the tweaks are remembered per preset
              preset: env.preset,
            },
          };
        },
        {},
        coalesceKey ? `env:${coalesceKey}` : null,
      ),

    applyEnvironmentPreset: (id) =>
      commit((level) => {
        const env = levelEnvironment(level.environment);
        if (env.preset === id) return level;
        return { ...level, environment: switchEnvironmentPreset(env, id) };
      }),

    resetEnvironmentPreset: () =>
      commit((level) => ({ ...level, environment: resetEnvironmentPreset(levelEnvironment(level.environment)) })),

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
          objects: level.objects.map(o => ids.includes(o.id) ? { ...o, ...(typeof patch === "function" ? patch(o) : patch) } : o),
        }),
        {},
        coalesceKey ?? null,
      );
    },

    applyTransforms: (transforms, group) =>
      commit((level) => ({
        ...level,
        groups: group
          ? groupsOf(level).map((g) => (g.id === group.id ? { ...g, ...group.pivot } : g))
          : level.groups,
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
      // after an Alt+drag copy, Ctrl+D repeats the same offset (Unreal-style arrays)
      const offset: Vec3 = get().duplicateOffset ?? [step, 0, step];
      const level = get().level;
      const { copies, groups } = regroupCopies(level, sources, sources.map((o) => cloneObject(o, offset)), offset);
      commit(
        (l) => ({ ...l, groups: [...groupsOf(l), ...groups], objects: [...l.objects, ...copies] }),
        { selectedIds: copies.map((c) => c.id) },
      );
    },

    duplicateInPlace: () => {
      const sources = selectedObjects().filter((o) => !isPlayerStart(o));
      if (!sources.length) return { objects: {}, groups: {} };
      const { copies, groups, mapping: groupMapping } = regroupCopies(
        get().level,
        sources,
        sources.map((o) => cloneObject(o)),
      );
      const mapping: Record<string, string> = {};
      sources.forEach((o, i) => (mapping[o.id] = copies[i].id));
      commit(
        (level) => ({ ...level, groups: [...groupsOf(level), ...groups], objects: [...level.objects, ...copies] }),
        { selectedIds: copies.map((c) => c.id) },
      );
      return { objects: mapping, groups: groupMapping };
    },

    copySelected: () => {
      const sources = selectedObjects().filter((o) => !isPlayerStart(o));
      if (!sources.length) return;
      const groupIds = new Set(sources.map((o) => o.groupId).filter(Boolean));
      set({
        clipboard: sources.map((o) => ({ ...o })),
        clipboardGroups: groupsOf(get().level).filter((g) => groupIds.has(g.id)),
      });
    },

    pasteClipboard: () => {
      const { clipboard, clipboardGroups, snap } = get();
      if (!clipboard.length) return;
      const step = snap.translateOn ? snap.translate : 0.5;
      const offset: Vec3 = [step, 0, step];
      const { copies, groups } = regroupCopies(
        get().level,
        clipboard,
        clipboard.map((o) => cloneObject(o, offset)),
        offset,
        clipboardGroups,
      );
      // next paste continues from these copies
      set({ clipboard: copies.map((o) => ({ ...o })), clipboardGroups: groups.length ? groups : clipboardGroups });
      commit(
        (level) => ({ ...level, groups: [...groupsOf(level), ...groups], objects: [...level.objects, ...copies] }),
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

    setLocked: (ids, locked) => {
      commit((level) => ({ ...level, objects: level.objects.map((o) => (ids.includes(o.id) ? { ...o, locked: locked || undefined } : o)) }));
      set((state) => split(state.level, pickedIds(state)));
    },

    setHidden: (ids, hidden) =>
      commit((level) => ({ ...level, objects: level.objects.map((o) => (ids.includes(o.id) ? { ...o, hidden } : o)) })),

    groupSelected: (pivot) => {
      const ids = selectedObjects()
        .filter((o) => !isPlayerStart(o))
        .map((o) => o.id);
      if (ids.length < 2) return;
      const level = get().level;
      const group: LevelGroup = {
        id: crypto.randomUUID(),
        name: nextGroupName(level),
        position: pivot,
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      };
      // members of other groups move into the new one (the old ones are pruned if emptied)
      commit(
        (l) => ({
          ...l,
          groups: [...groupsOf(l), group],
          objects: l.objects.map((o) => (ids.includes(o.id) ? { ...o, groupId: group.id } : o)),
        }),
        { selectedIds: ids },
      );
    },

    ungroupSelected: () => {
      const groupIds = new Set(selectedObjects().map((o) => o.groupId).filter(Boolean));
      if (!groupIds.size) return;
      commit((l) => ({
        ...l,
        groups: groupsOf(l).filter((g) => !groupIds.has(g.id)),
        objects: l.objects.map((o) => {
          if (!o.groupId || !groupIds.has(o.groupId)) return o;
          const rest = { ...o };
          delete rest.groupId;
          return rest;
        }),
      }));
    },

    patchGroup: (id, patch, coalesceKey) =>
      commit(
        (level) => ({ ...level, groups: groupsOf(level).map((g) => (g.id === id ? { ...g, ...patch } : g)) }),
        {},
        coalesceKey ?? null,
      ),

    setGroupTransform: (id, pivot, coalesceKey) =>
      commit((level) => transformGroup(level, id, pivot), {}, coalesceKey ?? null),

    unhideAll: () =>
      commit((level) => ({
        ...level,
        objects: level.objects.map((o) => (o.hidden ? { ...o, hidden: false } : o)),
      })),

    undo: () => {
      const { past, level, future } = get();
      const previous = past[past.length - 1];
      if (!previous) return;
      set({
        level: previous,
        past: past.slice(0, -1),
        future: [level, ...future].slice(0, HISTORY_LIMIT),
        ...split(previous, pickedIds(get())),
        lastCommitKey: null,
      });
    },

    redo: () => {
      const { past, level, future } = get();
      const next = future[0];
      if (!next) return;
      set({
        level: next,
        past: [...past, level].slice(-HISTORY_LIMIT),
        future: future.slice(1),
        ...split(next, pickedIds(get())),
        lastCommitKey: null,
      });
    },

    persistDraft: () => keepDraft(get().level),

    resetToDefault: () =>
      commit(() => ({ ...createDefaultLevel(), hero: selectedHero(get()) }), { selectedIds: [] }),
  };
});

/* Autosave the draft (debounced) on every level change. */
// Storage events are already persisted. Never echo them back to the other tab.
let receiving = false;
export function receiveStudioLevel(level: LevelDocument) {
  receiving = true;
  const changed = useLevelEditorStore.getState().level.id !== level.id;
  try { useLevelEditorStore.setState(changed ? { level, selectedIds: [], markedIds: [], past: [], future: [] } : { level }); }
  finally { receiving = false; }
}

/** The editor must not show or change a level before the saved draft is here. */
export const draftReady = openVault().then(() => {
  const draft = loadDraftLevel();
  if (draft) receiveStudioLevel(editableLevel(draft, storedCharacter()));
});

let saveTimer: ReturnType<typeof setTimeout> | null = null;
useLevelEditorStore.subscribe((state, prev) => {
  if (state.level === prev.level || receiving) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    keepDraft(useLevelEditorStore.getState().level);
  }, 400);
});
