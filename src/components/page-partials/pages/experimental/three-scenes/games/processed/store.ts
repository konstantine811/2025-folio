import { create } from "zustand";
import { Vector3 } from "three";

export type InteractableId = "terminal" | "cards" | "radio" | "sector-door" | "bed";
export type Overlay = "cards" | "radio" | "message" | null;
export type CameraMode = "third-person" | "first-person";
/**
 * intro → countdown (23:59:50 → 00:00) → chaos (doors open, the Processed are out)
 * → dead | escaped. Restart jumps straight back to the countdown.
 */
export type Phase = "intro" | "countdown" | "chaos" | "dead" | "escaped";

export const COUNTDOWN_S = 10;
export const MAX_HITS = 3;
export const RADIO_S = 14;
export const MAG_SIZE = 8;
export const START_RESERVE = 24;
export const RELOAD_S = 1.6;
const INVULNERABLE_MS = 1500;

type ProcessedState = {
  phase: Phase;
  /** performance.now() when the current phase began. */
  phaseStartedAt: number;
  /** Bumped on restart; keys the physics world so everything respawns. */
  run: number;
  hits: number;
  /** Pistol (a Makarov-like PM): rounds in the magazine / in the pocket. */
  mag: number;
  reserve: number;
  /** performance.now() until which a reload is in progress (0 = not reloading). */
  reloadingUntil: number;
  kills: number;
  /** Seconds after midnight when the player got out. */
  escapeTime: number;
  lastHitAt: number;
  /** performance.now() until which the radio is blaring. */
  radioUntil: number;
  nearby: InteractableId | null;
  overlay: Overlay;
  message: string;
  /** Hidden "Людяність": which cards Andrii actually read. */
  readCards: string[];
  ps1: boolean;
  cameraMode: CameraMode;
  setNearby: (id: InteractableId | null) => void;
  open: (overlay: Exclude<Overlay, null>, message?: string) => void;
  close: () => void;
  markRead: (id: string) => void;
  togglePs1: () => void;
  toggleCameraMode: () => void;
  startCountdown: () => void;
  startChaos: () => void;
  activateRadio: () => void;
  hit: () => void;
  escape: () => void;
  /** Spend a round; false if the magazine is empty or a reload is running. */
  fire: () => boolean;
  /** Start a reload; false if not possible. Rounds move in when it finishes. */
  reload: () => boolean;
  finishReload: () => void;
  addKill: () => void;
  restart: () => void;
};

export const useProcessedStore = create<ProcessedState>()((set, get) => ({
  phase: "intro",
  phaseStartedAt: 0,
  run: 0,
  hits: 0,
  mag: MAG_SIZE,
  reserve: START_RESERVE,
  reloadingUntil: 0,
  kills: 0,
  escapeTime: 0,
  lastHitAt: -Infinity,
  radioUntil: 0,
  nearby: null,
  overlay: null,
  message: "",
  readCards: [],
  ps1: true,
  cameraMode: "third-person",
  setNearby: (nearby) => set({ nearby }),
  open: (overlay, message = "") => set({ overlay, message }),
  close: () => set({ overlay: null }),
  markRead: (id) =>
    set((s) => (s.readCards.includes(id) ? s : { readCards: [...s.readCards, id] })),
  togglePs1: () => set((s) => ({ ps1: !s.ps1 })),
  toggleCameraMode: () =>
    set((s) => ({ cameraMode: s.cameraMode === "third-person" ? "first-person" : "third-person" })),
  startCountdown: () => set({ phase: "countdown", phaseStartedAt: performance.now() }),
  startChaos: () => set({ phase: "chaos", phaseStartedAt: performance.now() }),
  activateRadio: () => set({ radioUntil: performance.now() + RADIO_S * 1000 }),
  hit: () => {
    const { phase, hits, lastHitAt } = get();
    const now = performance.now();
    if (phase !== "chaos" || now - lastHitAt < INVULNERABLE_MS) return;
    const next = hits + 1;
    set(next >= MAX_HITS
      ? { hits: next, lastHitAt: now, phase: "dead", phaseStartedAt: now, overlay: null }
      : { hits: next, lastHitAt: now });
  },
  escape: () => {
    const { phase, phaseStartedAt } = get();
    if (phase !== "chaos") return;
    const now = performance.now();
    set({ phase: "escaped", escapeTime: (now - phaseStartedAt) / 1000, phaseStartedAt: now, overlay: null });
  },
  fire: () => {
    const { mag, reloadingUntil } = get();
    if (mag <= 0 || reloadingUntil > 0) return false;
    set({ mag: mag - 1 });
    return true;
  },
  reload: () => {
    const { mag, reserve, reloadingUntil } = get();
    if (reloadingUntil > 0 || mag >= MAG_SIZE || reserve <= 0) return false;
    set({ reloadingUntil: performance.now() + RELOAD_S * 1000 });
    return true;
  },
  finishReload: () => {
    const { mag, reserve } = get();
    const moved = Math.min(MAG_SIZE - mag, reserve);
    set({ mag: mag + moved, reserve: reserve - moved, reloadingUntil: 0 });
  },
  addKill: () => set((s) => ({ kills: s.kills + 1 })),
  restart: () =>
    set((s) => ({
      phase: "countdown", phaseStartedAt: performance.now(), run: s.run + 1,
      hits: 0, lastHitAt: -Infinity, radioUntil: 0, overlay: null, nearby: null,
      mag: MAG_SIZE, reserve: START_RESERVE, reloadingUntil: 0, kills: 0,
    })),
}));

/** Back to the cold open (used when the page unmounts). */
export function resetProcessedGame() {
  useProcessedStore.setState((s) => ({
    phase: "intro", phaseStartedAt: 0, run: s.run + 1, hits: 0, escapeTime: 0,
    mag: MAG_SIZE, reserve: START_RESERVE, reloadingUntil: 0, kills: 0,
    lastHitAt: -Infinity, radioUntil: 0, overlay: null, nearby: null, readCards: [],
  }));
}

export const isRadioOn = () => performance.now() < useProcessedStore.getState().radioUntil;

/** Player ground position, written every frame by the interaction probe (no re-renders). */
export const playerRuntime = { position: new Vector3(2, 0, 2), speed: 0 };

/** Weapon feedback read by the rig and effects every frame. */
export const weaponRuntime = { kick: 0, muzzle: new Vector3(), aim: new Vector3(0, 0, 1) };

/** Where the radio stands; the Processed gather here while it plays. */
export const RADIO_POINT: [number, number] = [3.7, 1.5];
