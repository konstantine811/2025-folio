import { create } from "zustand";

type Vec3 = { x: number; y: number; z: number };

interface PlayerPositionState {
  position: Vec3 | null;
  setPosition: (v: Vec3) => void;
}

export const usePlayerPositionStore = create<PlayerPositionState>((set) => ({
  position: null,
  setPosition: (v) => set({ position: v }),
}));

/** Where the player is trying to walk this physics step: a unit XZ direction,
 *  or zero when idle. Written in place, without a store update, so followers
 *  can tell a pilot pressing into them from one who stands still. */
export const playerIntent = { x: 0, z: 0 };
